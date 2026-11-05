# 健美操 AI 动作识别

浏览器本地推理 + 服务端只存不推理的健美操训练模块。

**定位：试验性训练参考。** 这里的分数不进入国家学生体质健康标准，
不计入 `ScoreRecord`，不作为课程考核依据。原因见第一节。

---

## 一、为什么不能和国标分混在一起

现有国标评分是「测一个值 → 查表 → 得分」：50 米 7.2 秒、肺活量 4800ml，
每项独立、权重固定、合计 100 分（`data/standard/*.json` + `src/lib/scoring/engine.mjs`）。
健美操是「整段动作序列与标准动作的相似度」，既没有查表依据，也没有国家标准分档。

所以：

- 健美操分**只写进新表** `AerobicSession`，与 `ScoreRecord` / `BatchResult` 完全隔离。
- 往国标 JSON 里加一项会打破权重和 100，并让全部历史成绩重算——不做。
- 浏览器端算出的分数可被篡改，因此字段 `source` 固定写 `CLIENT`，
  页面上必须显示 `EXPERIMENTAL_NOTICE`。要变成正式考核，缺的不是日志，
  而是带签名的采集链路 + 教师复核，本期不做。

### 与原 AIPE 系统的关系

原系统在 `E:/python/AIPE/AIPEdev`，本次**没有复用它的代码**，但复用了它的**分数口径**：

| 项 | 原 AIPE | 本模块 |
| --- | --- | --- |
| 关键点 | YOLOv8-pose，COCO-17 | MediaPipe Pose Landmarker，33 点 |
| 推理位置 | 服务端 Python | **浏览器** |
| 标准动作 | 标准视频抽帧存 MySQL | 教师浏览器录制 |
| 8 关节角 | 有，下肢权重更高 | 沿用同一套关节与权重 |
| 时序对齐 | 无 | DTW |
| 总分 | **强制夹到 70–85** | 不做任何夹取 |

两处必须丢弃的实现（属伪造分数，与「不得伪造评分」直接冲突）：

- `AIPEdev/frontend/src/components/LiveScoring.tsx:45-49`
- `AIPEdev/backend/api/score.py:22-27`

两处都把最终分强行 `clamp(70, 85)`，即无论动作好坏都不会低于 70、不会高于 85。

**为什么不把 COCO-17 映射到 33 点**：COCO-17 的 17 个点（鼻、双眼、双耳、
双肩、双肘、双腕、双髋、双膝、双踝）在 MediaPipe 33 点里全部存在，
且本模块用到的 8 个关节（左右膝/髋/肩/肘）三点定义完全一致，映射本身没有信息损失。
但原系统的模板是**服务端用另一个模型**抽出来的，骨骼定义、归一化方式、平滑策略都不同，
硬拼会引入无法解释的系统偏差。既然模板可以由教师用同一个浏览器模型重新录，
两边同源才是干净的做法。

---

## 二、架构

服务器（2 核 / 6GB / 无 GPU）**不做任何姿态推理**，只做四件事：发静态资源、存模板、存结果、查结果。

```
教师浏览器                          服务器                     学生浏览器
──────────                          ──────                     ──────────
摄像头 → PoseLandmarker(33点)                                 摄像头 → PoseLandmarker(33点)
   ↓ 抽帧 10Hz                                                    ↓ 抽帧 10Hz
量化 Int16Array(166B/帧)                                       归一化 → 8 关节角 → 6Hz 重采样
   ↓ POST multipart                                              ↓ DTW 对齐模板
AerobicRoutine.frameData ────────→ bytea ────────────────────→ 五维评分 + 反馈
                                        ↓
                                   AerobicSession ←──────── 提交结构化结果（不含视频/关键点）
```

一次训练的数据流：

1. 进入 `/me/aerobics/[routineId]`，服务端只返回模板元信息（几 KB）。
2. 点「开始」，客户端 `fetch` 模板帧（几百 KB 二进制，走浏览器缓存）。
3. 解码 → 算特征序列（8 关节角 @ 6Hz）缓存起来，只算一次。
4. 倒计时 → 摄像头开 → 每帧检测，原始点存 `framesRef`，实时提示按时间比例对位。
5. 结束（手动或超时长 +2s 自动）→ 按时间戳重采样 → DTW → 五维评分。
6. `submitAerobicSession`（Server Action）落库，**不上传视频、不上传关键点**。

---

## 三、改动文件清单

### 核心算法（纯 TS，无 DOM 依赖，可被 Node 脚本直接跑）

| 文件 | 作用 |
| --- | --- |
| `src/lib/pose/types.ts` | 全部类型定义。零依赖，避免循环引用 |
| `src/lib/pose/config.ts` | 环境变量与常量。**服务端只能 import 这个**（不碰 DOM） |
| `src/lib/pose/landmarks.ts` | 33 点索引、名称、骨骼连线 |
| `src/lib/pose/normalize.ts` | 宽高比校正、髋中点平移、躯干长度缩放、EMA 平滑 |
| `src/lib/pose/angles.ts` | 8 关节角、权重、躯干倾角 |
| `src/lib/pose/features.ts` | 单帧 → 特征向量，有效帧判定 |
| `src/lib/pose/resample.ts` | 按时间戳重采样（非按帧）、线性插值、断档置空 |
| `src/lib/pose/dtw.ts` | DTW + 自适应带宽 + 关节偏差统计 |
| `src/lib/pose/pipeline.ts` | 原始帧序列 → 特征序列 |
| `src/lib/pose/scoring-config.ts` | 权重、惩罚系数、阈值、版本号 |
| `src/lib/pose/score.ts` | 五维评分 |
| `src/lib/pose/feedback.ts` | 规则引擎，每条反馈带实测数值 |
| `src/lib/pose/template.ts` | 模板量化编解码（166 字节/帧）、段落划分 |
| `src/lib/pose/live.ts` | 实时提示：按时间比例对位、单帧对比 |
| `src/lib/pose/validate.ts` | zod 校验（服务端） |

### 运行时与绘制（浏览器）

| 文件 | 作用 |
| --- | --- |
| `src/lib/pose/runtime.ts` | Landmarker 单例、GPU→CPU 回退、错误分类、时间戳递增 |
| `src/lib/pose/draw.ts` | 骨骼绘制 |
| `src/lib/pose/canvas-fit.ts` | `object-contain` 布局下的画布对齐（含 DPR） |

### 组件

| 文件 | 作用 |
| --- | --- |
| `components/aerobics/model-gate.tsx` | 模型加载 4 步进度 / 错误 / 重试 |
| `components/aerobics/pose-stage.tsx` | 摄像头 + 推理循环 + 骨骼叠加 + HUD |
| `components/aerobics/reference-player.tsx` | 用模板关键点回放标准动作 |
| `components/aerobics/routine-recorder.tsx` | 教师录制：倒计时 / 抽帧 / 分段标记 |
| `components/aerobics/routine-preview.tsx` | 教师端按需拉帧回放 |
| `components/aerobics/routine-actions.tsx` | 停用（软删） |
| `components/aerobics/live-feedback.tsx` | 实时提示 |
| `components/aerobics/training-room.tsx` | 训练状态机：idle→loading→countdown→arming→running→scoring→done |
| `components/aerobics/session-report.tsx` | 总分 / 雷达 / 逐段 / 关节偏差 / 历史趋势 |

### 路由与接口

| 文件 | 作用 |
| --- | --- |
| `api/aerobics/routines/route.ts` | `GET` 列表、`POST` 创建（multipart，8MB 上限） |
| `api/aerobics/routines/[id]/route.ts` | `GET` 元信息、`DELETE` 软删 |
| `api/aerobics/routines/[id]/frames/route.ts` | `GET` 帧数据（`application/octet-stream`） |
| `me/aerobics/page.tsx` | 学生：套路列表 + 最近记录 + 趋势 |
| `me/aerobics/[routineId]/page.tsx` | 学生：训练页 |
| `me/aerobics/[routineId]/actions.ts` | `submitAerobicSession` Server Action |
| `teacher/aerobics/page.tsx` | 教师：模板管理 + 本班训练记录 |
| `teacher/aerobics/record/page.tsx` | 教师：录制模板 |
| `teacher/aerobics/[routineId]/page.tsx` | 教师：模板详情 + 该套路记录 |

### 修改

| 文件 | 改动 |
| --- | --- |
| `prisma/schema.prisma` | 新增 `AerobicRoutine`、`AerobicSession`、枚举 |
| `prisma/migrations/20261104130000_aerobics/` | 手写 DDL |
| `src/lib/audit.ts` | 补 `AEROBICS_RECORD` / `AEROBICS_ARCHIVE` 中文名 |
| `src/lib/nav.ts` | 教师/学生导航加「健美操训练」 |
| `src/components/icons.tsx` | 新增 `aerobics` 图标 |
| `src/middleware.ts` | matcher 排除 `pose`（静态资源不能被登录守卫拦） |
| `next.config.ts` | `/pose/:path*` 一年 immutable 缓存 |
| `Dockerfile` / `docker-compose.prod.yml` | 5 个 `NEXT_PUBLIC_POSE_*` build args |
| `.env.example` / `.env.production.example` | 同上 |
| `package.json` | `@mediapipe/tasks-vision@1.1.1`、`pose:assets`、`test:pose` |
| `scripts/fetch-pose-assets.mjs` | 下载/复制资源，并**预压缩** `.wasm`/`.js` 为 `.gz` |
| `scripts/deploy.sh` | 打包排除 `public/pose`；新增同步姿态资源步骤；健康检查加 pose 探测 |
| `.gitignore` | `public/pose/`（48MB 二进制，含预压缩副本） |
| `src/components/aerobics/pose-stage.tsx` | 新增 `onCameraReady` / `onModelReady` 回调（见「录制页的状态机」） |
| `src/components/aerobics/routine-recorder.tsx` | 修复录制页按钮永不推进的 bug；倒计时期间也跑推理 |

### 录制页的状态机

`RoutineRecorder` 用一个 `stage` 状态机推进：

```
idle ──打开摄像头──▶ ready ──开始录制──▶ countdown ──3-2-1──▶ arming ──首帧──▶ recording
                                                                                │
                     preview ◀──────────结束录制（编码 + 分段）────────────────┘
                        │
                     保存模板 ──▶ 跳转详情页
                        └──重录──▶ ready
```

**曾经的 bug**：点「打开摄像头」只调了 `setCameraOn(true)`，
`stage` 一直停在 `idle`，于是右侧面板永远渲染 `stage === "idle"` 那张卡片，
按钮永远是「打开摄像头」——表现就是「没有按钮逻辑」。
训练页 (`training-room.tsx`) 用 `cameraOn` 切按钮，所以那边没这个问题。

**修法**：`PoseStage` 增加两个回调，把「真的开成了」和「想开」区分开：

| 回调 | 触发时机 | 为什么不能用别的代替 |
| --- | --- | --- |
| `onCameraReady` | `getUserMedia` 成功且 `video.play()` 完成 | `cameraOn` 只代表用户点了按钮，权限被拒时它也是 `true` |
| `onModelReady` | `PoseLandmarker` 创建完成 | 没就绪就开录会采不到帧，2 秒后误判「录制时间太短」 |

配套的三处细节：

1. **倒计时期间也跑推理**（`running` 包含 `countdown`）。
   否则教师数完 3 秒才发现自己只拍到半个身子。
2. **权限被拒可重试**：`cameraOn` 已经是 `true` 时再点不会触发 effect，
   所以用 `cameraKey` 强制重挂 `PoseStage`，按钮文案变成「重新打开摄像头」。
3. **倒计时中按「取消」不报错**：`stopRecording` 先判 `recordingRef.current`，
   没真正开录就只回退到 `ready`，不弹「录制时间太短」。

端到端验证脚本：`npm run pose:verify-record`（合成摄像头走完六步）。

### 画面布局：铺满视口 + 画中画

录制页和训练页**默认铺满视口**（`useImmersive`，`fixed inset-0`），
盖住 AppShell 的导航与头部。两个层级分开：

| 模式 | 实现 | 是否需要用户手势 |
| --- | --- | --- |
| `immersive` | CSS 固定定位 | 否，进页面就生效 |
| `native` | Fullscreen API | 是，只能挂在按钮上 |

两者互不依赖：原生全屏被浏览器拒绝时，铺满模式仍在，画面不会缩回小卡片。
没有原生全屏时按 ESC 退出铺满。

**对外只有一个按钮**（`toggleFullscreen`）：进则两种全屏一起进，退则一起退，
文案只看 `immersive || native`。最初做成两个按钮（「全屏」管原生、「退出全屏」管沉浸），
结果是用户分不清区别，还会出现「退出了原生、画面还是铺满」这种自相矛盾的状态。

#### 顶栏不能横跨整个容器

录制页的回放阶段是「视频 + 右侧表单」的横向布局。顶栏最初挂在最外层容器上
（`absolute inset-x-0`），右半截直接压在表单的「确认并保存」标题行上，
时长/帧数/体积那行文字被两个按钮盖住。

现在顶栏在**每个分支内部**各自渲染一次，作用域是视频列，碰不到表单。
顶栏本身也收成一个按钮，右上角不再拥挤。

#### 画中画（PIP）

| 页面 | 主画面 | 右上角小窗 | 交互 |
| --- | --- | --- | --- |
| 教师录制 | 摄像头 + 蒙皮骨架 | **实时骨架**（无视频背景） | 无 |
| 学生训练 | 学生自己（默认） | **教师的标准动作** | 点小窗互换 |

小窗位置 `right-3 top-16`：顶栏按钮底边约在 40px，让出 24px 才不会挤在一起。
比例用 **4:3** 而不是 16:9——常见摄像头与手机竖放都是 4:3 上下，
塞进 16:9 的框里左右各留一条黑边，全身人形被压成中间一小条，小窗就白开了。

学生端两个图层**都常驻**，只交换 CSS 位置：

```
showReferenceMain = false → 摄像头 inset-0 z-10；标准动作 right-3 top-16 w-[26%] z-20
showReferenceMain = true  → 标准动作 inset-0 z-10；摄像头 right-3 top-16 w-[26%] z-20
```

为什么不卸载再挂载：`PoseStage` 一旦卸载就会 `stop track`，
切回来要重新申请摄像头权限、重新等模型就绪，中间会黑屏一两秒。
绝对定位交换大小，视频流和推理循环全程不断。

#### 骨架画法：从火柴人到蒙皮

`drawSkeleton` 新增 `style: "stick" | "skin"`：

| | stick | skin |
| --- | --- | --- |
| 四肢 | 细线 + 关节圆点 | 按躯干长度等比缩放的**粗胶囊** |
| 躯干 | 无 | 肩髋四点围成的实心四边形（同色粗描边磨圆角） |
| 头部 | 一个点 | 椭圆，半径取两耳距离，退回肩宽推算 |
| 观感 | 像 X 光片，学生反馈「有点吓人」 | 人形剪影 |

蒙皮先画一遍放大 1.22 倍的深色做投影，再画正常尺寸的蓝色，
任何背景上都不会糊成一团。肩、髋额外补圆帽，否则抬手时四肢和躯干交界会露出缺口。

**一个坑**：蒙皮的所有尺寸都按像素算，所以 `width/height` 必须是像素量级。
`SkeletonView` 最初传的是 `aspect` 和 `1`（单位坐标系），躯干长度只有 0.2，
被退化判断 `torso > 4` 直接挡掉，画出来一片空白。
现在改用「虚拟像素」（`aspect * 1000 × 1000`），阈值也改成与画布尺寸挂钩的
`torso > unit * 0.01`，两个量级都能正常工作。

#### 分段改成录完之后编辑

原来录制时按空格标记分段，教师既要保持动作标准又要数拍子按按钮，实际很难用。
现在：

1. 录制过程中只显示计时与帧数，不要求任何操作
2. 录完进入回放页，底部是一条时间轴
3. 点时间轴任意位置跳转，点「＋ 在 0:06.4 处分段」在该处切一刀
4. 分界点以标签形式列出，点一下即删除
5. 不分段也能保存，系统按时间均分 4 段（页面会标注「按时间均分」）

分段由 `buildSegments(cuts, durationMs, 4)` 实时重算，保存时传给接口。

**语义要说清**：没有分界点时按时间均分 4 段（标注「未分段，按时间均分」）；
一旦有了分界点，段数就完全由分界点决定（N 个分界点 = N+1 段）。
所以「4 段 → 加一刀 → 2 段」是对的，不是变少了——那 4 段只是默认占位。

#### 采样率：声明值和实测值必须一致

模板里**每帧不带时间戳**，回放靠 `帧序号 × 1000 / sampleFps` 定位。
所以 `sampleFps` 一旦和真实采样频率不符，学生端看到的参照动画就会变速。

最初这里有两个问题叠在一起：

1. **采样节拍与推理周期共振**。门限写的是严格的 `rel - last >= 100ms`，
   而推理本身只有 10 帧/秒左右，帧间隔在 95–105ms 之间抖。
   落在 99ms 的帧被整帧丢掉，结果只剩一半帧——实测 4.6 秒只采到 28 帧（5.9Hz）。
   改成 `>= 间隔 × 0.65`：推理 10Hz 时几乎每帧都留，推理 30Hz 时仍按目标频率降采样。
2. **声明值写死成 `POSE_RECORD_FPS`（10）**。修好节拍后实测 9.1Hz，
   但换个设备可能是 6Hz，声明 10 就会让动画跑快 1.7 倍然后卡在半路。
   现在从首末帧时间戳反算（`clampSampleFps`，保留一位小数、夹在 [1, 30]），
   声明多少就真是多少，面板上也会显示「X 帧/秒」。

修复前后同一次录制：

| | 帧数 | 声明 fps | 实际 fps |
| --- | --- | --- | --- |
| 修复前 | 28 | 10 | 6.08 |
| 修复后 | 42 | 8.9 | 9.10 |

#### 模板要预取，不能等「开始训练」

`loadTemplate` 原来只在点「开始训练」时调用，于是学生进页面时右上角小窗是空的，
只剩一行「开始训练后加载标准动作」——而这恰恰是学生最想先看一遍的东西。
现在进页面就静默预取（`loadTemplate(true)`，不切 `phase`，按钮不会突然变成「正在加载」），
模板只有几十 KB，早拿早好。`autoplay={phase === "idle"}` 也才真正生效。

### 新增的部署配置

| 文件 | 作用 |
| --- | --- |
| `deploy/nginx-pose.conf` | `/pose/` 的 nginx location：gzip_static + immutable + wasm MIME |

### 验证脚本

| 脚本 | 作用 | 依赖 |
| --- | --- | --- |
| `scripts/test-pose.ts` | 合成骨架跑算法单测（31 项，不需要摄像头/网络） | 无 |
| `scripts/test-pose-video.ts` | 真实视频跑识别链路：加载、检出率、耗时、关节 ROM | Chrome + 线上资源 |
| `scripts/test-score-video.ts` | 双视频跑完整评分：模板 vs 学生，输出五维分与反馈 | Chrome + 线上资源 |
| `scripts/seed-aerobic-routine.ts` | 从示范视频生成模板并写入线上库 | Chrome + `AUTH_SECRET` |
| `scripts/verify-aerobics-page.ts` | 真浏览器打开线上训练页，确认模型资源真的被加载 | Chrome + `AUTH_SECRET` |
| `scripts/verify-record-page.ts` | 录制页按钮状态机冒烟（只读文本） | Chrome + `AUTH_SECRET` |
| `scripts/make-fake-cam.ts` | 把真实视频转成 Chrome 假摄像头能吃的 Y4M | Chrome |
| `scripts/verify-record-visual.ts` | 录制页**渲染**验证：画布墨迹、骨架色、控件重叠，可顺手存一次模板 | Chrome + `AUTH_SECRET` + Y4M |
| `scripts/verify-training-visual.ts` | 训练页**画中画互换**验证：读两个画布的几何位置，确认真的换过来了 | Chrome + `AUTH_SECRET` + Y4M |
| `scripts/lib/dom-probe.ts` | 上面两个脚本共用的页面探测代码 | — |

需要 `AUTH_SECRET` 的（从服务器 `.env.production` 取）用于现签会话 token，
**不接触任何人的密码**，与 `scripts/mktoken.cjs` 同一套做法。

#### 为什么需要假摄像头

`--use-fake-device-for-media-stream` 给的是**转动的彩色扇形，画面里没有人**。
MediaPipe 检出 0/33 点，画布上自然什么都没有。

这个坑真的踩过：录制页截图一片黑，一度以为是渲染坏了，
实际是「没有人可画」。只读文本的冒烟脚本对此毫无感知——按钮全对、状态机全对、画面全黑。

`--use-file-for-fake-video-capture` 可以把任意 Y4M 当摄像头画面，
于是整条链路（推理 → 骨架 → 蒙皮 → 录制 → 回放 → 评分）都能用真人视频真验：

```bash
# 1. 生成素材（本机 ffmpeg 是 Playwright 精简版，没有 mp4 解封装，
#    所以借 Chrome 解码后在页面里拼 Y4M 再下载回来）
npx tsx scripts/make-fake-cam.ts --src 示范视频.mp4 --out scripts/.fake-cam.y4m --seconds 8

# 2. 用它当摄像头跑验证
npx tsx scripts/verify-record-visual.ts --site http://localhost:3000 \
  --uid <User.id> --cam scripts/.fake-cam.y4m --save 1
```

两个必须注意的点：

1. **Y4M 路径不能含非 ASCII 字符**。放在 `E:/Project/体测/` 下时 Chrome 读不到文件，
   摄像头直接打不开；拷到 `C:/Users/.../Temp/fakecam/` 就正常。
2. **Y4M 是无压缩的**，640×600 × 15fps × 8s 就有 69MB。生成脚本里已加进 `.gitignore`，
   `deploy.sh` 打包时也显式排除。

#### 探测什么才算「验过了」

不看文案，看像素和几何：

| 指标 | 取法 | 判据 |
| --- | --- | --- |
| 墨迹 | canvas 非透明像素抽样占比 | 0% = 什么都没画 |
| 骨架色 | 偏蓝像素占比（`b > r + 25`） | > 0 = 骨架真的画上去了，不是只填了背景 |
| 主画面 | `boundingRect ≥ 视口 85%` | 恰好一个画布满足；互换后应变成另一个 |
| 控件重叠 | 两两求交，且中心点 `elementFromPoint` 命中自己 | 排除被遮住的元素，避免误报 |

---

## 四、模型与资源

### 获取

```bash
npm install
npm run pose:assets
```

脚本（`scripts/fetch-pose-assets.mjs`）做两件事：

1. 从 `node_modules/@mediapipe/tasks-vision/wasm` 复制 4 个 wasm 到 `public/pose/v1.1.1/wasm/`
2. 从 `https://storage.googleapis.com/mediapipe-models` 下载两个模型到 `public/pose/v1.1.1/models/`

幂等：文件已存在且大小一致就跳过。**只在开发机跑一次**，产物随构建进镜像。

### 体积

| 文件 | 大小 |
| --- | --- |
| `pose_landmarker_lite.task` | 5.5 MB |
| `pose_landmarker_full.task` | 9.0 MB |
| `vision_wasm_internal.wasm`（SIMD） | 12.9 MB |
| `vision_wasm_nosimd_internal.wasm`（回退） | 12.0 MB |
| 两个 js 胶水层 | 各 0.3 MB |
| **目录合计** | **40 MB**（含预压缩副本 48 MB） |

实际首屏只加载 **lite + 其中一个 wasm + js ≈ 18 MB**，且第二次进训练页走浏览器缓存。
这也是为什么必须加 immutable 缓存头——否则每次进训练页都要重下 12MB 的 wasm。

### gzip 能省一半（实测）

wasm 是未压缩的字节码，gzip 收益很大。本机实测（`gzip -6`）：

| 文件 | 原始 | gzip 后 | 压缩率 | 是否预压缩 |
| --- | --- | --- | --- | --- |
| `vision_wasm_internal.wasm`（SIMD） | 12.9 MB | 3.8 MB | **71%** | 是 |
| `vision_wasm_nosimd_internal.wasm` | 12.0 MB | 3.7 MB | **69%** | 是 |
| `vision_wasm_internal.js` | 0.3 MB | 0.1 MB | 67% | 是 |
| `pose_landmarker_lite.task` | 5.5 MB | 4.7 MB | 14% | **否** |

**首屏实际传输：5.5（.task 原样）+ 3.8（wasm.gz）+ 0.1（js.gz）= 9.4 MB，
从 18.8 MB 省 50%。**

`.task` 不预压缩：它是 zip 容器只能压 14%，为省 0.8 MB 多存一份 4.7 MB 的副本不划算。

### 为什么必须预压缩，不能靠 nginx 现场压

`npm run pose:assets` 会为 `.wasm` 和 `.js` 生成同目录的 `.gz`（幂等，源文件更新后重跑会重新生成），
nginx 用 `gzip_static on` 直接发。

**服务器只有 2 核。** 12.9 MB 的 wasm 现场 gzip 一次要 1–2 秒 CPU，
一个班 40 人同时进训练页会把 CPU 打满，首屏反而更慢——省了流量却堵了服务。
预压缩后这个开销是零。

预压缩副本合计 7.6 MB，目录从 40 MB 变成 48 MB，对磁盘和带宽都无所谓。

> 注意 `Content-Type` 必须仍是 `application/wasm`。gzip 是传输层编码，
> 浏览器解压后才做 MIME 检查，两者不冲突——但 MIME 设错（如 `octet-stream`）
> 会让 `WebAssembly.instantiateStreaming` 直接报错。

### 国内网络

Google 的模型地址在国内不稳定。脚本支持镜像：

```bash
POSE_MODEL_MIRROR=https://your-mirror.example.com/mediapipe-models npm run pose:assets
```

把两个 `.task` 放到自建对象存储，把镜像根地址指过去即可（目录结构与官方一致：
`pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`）。

**模型不入库**：`public/pose/` 已加进 `.gitignore`。注意 `docker build` 会 `COPY public/`，
所以**部署前必须在构建机上跑过一次 `npm run pose:assets`**，否则镜像里没有模型，
训练页会 404。

---

## 五、部署

### 本地

```bash
npm install
npm run pose:assets          # 只跑一次
npx prisma migrate dev       # 建表
npm run dev                  # http://localhost:3000
```

摄像头需要安全上下文：`localhost` 可以，局域网 IP 走 http **不行**，
必须 HTTPS（或用 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 临时放行）。

### 生产

**用现成的一键脚本，它会顺带处理姿态资源：**

```bash
bash scripts/deploy.sh
```

脚本会做 7 步：类型检查 → 打包（**排除 `public/pose`**）→ 同步姿态资源到
`/opt/fitness-class/pose-assets` → 解包 → 迁移 → 重建重启 → 健康检查
（含 `/pose/.../pose_landmarker_lite.task` 的 200 探测）。

姿态资源刻意**不进镜像、也不进 `public/`**：

- 部署脚本第 4 步会 `rm -rf public`，放里面每次都要重传 40MB
- 进镜像意味着改资源就得重建镜像
- nginx 直接从 `pose-assets` 发，能加 gzip 和长缓存，还能独立升级

所以 nginx 的 `location /pose/` 必须指向 `/opt/fitness-class/pose-assets/`，
配置见下一节。**这是唯一需要手工做一次的事**，之后每次部署都自动同步。

顺序上先配 nginx 还是先部署都行：nginx 指向一个还不存在的目录只是返回 404，
部署完资源就有了。但**两件事都做完**才算通。

手动部署的话：

`NEXT_PUBLIC_*` 是**构建期内联**进浏览器包的，运行时改环境变量无效，
必须通过 build arg 传：

```bash
export C="docker compose -f docker-compose.prod.yml --env-file .env.production"
$C build app                # 读 docker-compose.prod.yml 的 build.args
$C run --rm migrate         # 执行 20261104130000_aerobics
$C up -d app
```

`docker-compose.prod.yml` 里对应：

```yaml
build:
  args:
    NEXT_PUBLIC_POSE_ASSET_BASE_URL: ${NEXT_PUBLIC_POSE_ASSET_BASE_URL:-}
    NEXT_PUBLIC_POSE_ASSET_VERSION: ${NEXT_PUBLIC_POSE_ASSET_VERSION:-1.1.1}
    NEXT_PUBLIC_POSE_MODEL: ${NEXT_PUBLIC_POSE_MODEL:-lite}
    NEXT_PUBLIC_POSE_DELEGATE: ${NEXT_PUBLIC_POSE_DELEGATE:-GPU}
    NEXT_PUBLIC_POSE_INFER_FPS: ${NEXT_PUBLIC_POSE_INFER_FPS:-15}
```

### 环境变量

> **本项目当前全部留空/默认值**：资源与站点同源，由 nginx 直接从磁盘发
> （见下面「要不要上 CDN」）。这样改配置不需要重建镜像。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_POSE_ASSET_BASE_URL` | 空（同源） | 资源根地址。填 CDN 时形如 `https://cdn.example.com`，不要带 `/pose` |
| `NEXT_PUBLIC_POSE_ASSET_VERSION` | `1.1.1` | 路径里的版本段，也是升级时的缓存击穿手段 |
| `NEXT_PUBLIC_POSE_MODEL` | `lite` | `lite` / `full` |
| `NEXT_PUBLIC_POSE_DELEGATE` | `GPU` | `GPU` 失败会自动回退 `CPU` 一次 |
| `NEXT_PUBLIC_POSE_INFER_FPS` | `15` | 推理频率上限，5–30 |

### 缓存头

两处都配了，各管一个场景：

| 场景 | 由谁发 `Cache-Control` |
| --- | --- |
| 本地开发（`npm run dev`） | `next.config.ts` 的 `/pose/:path*` 规则 |
| 生产（nginx 直发 `pose-assets`） | nginx 的 `add_header` |

生产环境请求**不经过 Next**，所以 `next.config.ts` 那条规则在生产不起作用——
但也不能删，本地开发时要用。

> **坑**：`next.config.ts` 的 `headers()` 只在真正跑 standalone（`node server.js`，
> 即容器里的启动方式）时生效。用 `next start` 起 standalone 产物时 Next 会警告不兼容，
> 且这条头**不生效**（实测仍是 `public, max-age=0`）。
> 别拿 `next start` 的结果判断缓存是否配好。

### 要不要上 CDN / 对象存储

**先看带宽，再决定买不买。** 判断方法：

> 首屏 gzip 后 9.4 MB。带宽 ÷ 8 = 理论 MB/s，`9.4 ÷ 这个数` 就是首次加载秒数。
> 例：5 Mbps → 0.6 MB/s → 16 秒；300 Mbps → 37.5 MB/s → **0.25 秒**。

**当前生产环境（2026-11）的实际情况**：ECS 弹性公网 IP 带宽 **300 Mbit/s**
（全动态 BGP、独享，**按流量计费**），首屏 0.25 秒。
当前使用规模是几十人到 100 人，这个带宽有 10 倍以上余量。

**因此本项目不需要 CDN，也不需要对象存储。** 直接把资源放服务器本地，
用上面的 nginx 配置 + 预压缩就够，不新增任何服务、不新增任何固定费用。

### 按流量计费的成本模型

带宽按流量计费时，**入流量免费，只收出流量**（约 ¥0.8/GB，全动态 BGP）。
系统盘、`apt` 升级、`docker pull`、数据库备份下载都不算出流量，
真正产生出流量的就是学生下载的静态资源。

按实际规模（100 人、每人每月 8 次训练、其中 30% 是「新设备首次加载」）：

```
100 × 8 × 30% = 240 次 × 9.4 MB ≈ 2.2 GB/月
2.2 GB × ¥0.8/GB ≈ ¥1.8/月
```

即使放大到 1000 人、每人 8 次、30% 冷加载，也只有约 22 GB/月 ≈ ¥18/月。

**这解释了 gzip 的价值**：不做压缩是 18.8 MB/次，预压缩后是 9.4 MB/次，
流量费直接砍掉 50%。这是这个模块里性价比最高的一步优化——比买任何 CDN 都划算。

> 关于免费额度：华为云的免费额度主要是**新用户礼包**（多数 12 个月有效期）
> 和个别产品的长期额度，EIP 流量没有公开的常驻月度免费额度。
> 是否还有余额，去「费用中心 → 优惠与折扣 / 资源包」看最准，活动会变。
> 即便完全没有免费额度，上面的量级也就是每月几块钱。

只有在下面两种情况才需要考虑 CDN / 对象存储：

1. 带宽低于 5 Mbps，且学生分布在全国各地（不只是校园网内）
2. 资源体积涨到几百 MB（比如以后预置整套官方模板视频）

真要买的话，注意这几点：

- **国内云厂商的 CDN 普遍有预付费门槛**（流量包 100 元起），
  而**对象存储都是按量付费**，充 10 元能用大半年。
  如果只是不想让资源占服务器带宽，上对象存储直连就够，不需要 CDN。
- 对象存储成本参考（华为云标准存储 ¥0.099/GB/月 + 出流量约 ¥0.5/GB）：
  本模块 40 MB 存储、约 2.2 GB/月流量，**合计约 ¥1.1/月**。
  比走 ECS 出流量（¥2.7/月）还便宜一点，但省下的钱不值得多维护一个服务。
- 有免费额度的选择：七牛云注册实名后给 10 GB 标准存储 + 每月 10 GB CDN 流量，
  本模块完全在额度内。

### 静态资源怎么发（本项目方案）

资源放 `/opt/fitness-class/pose-assets/`，由 **nginx 直接发**，不经过 Next、不进镜像。
配置已经写好在仓库里：**`deploy/nginx-pose.conf`**。

**只需做一次**，之后每次 `bash scripts/deploy.sh` 会自动同步资源：

```bash
# 1. 上传配置
scp deploy/nginx-pose.conf huawei:/opt/fitness-class/nginx-pose.conf

# 2. 在站点 server 块内加一行
#    文件：/etc/nginx/sites-available/tice.chaina1.com
#    include /opt/fitness-class/nginx-pose.conf;

# 3. 校验并重载
ssh huawei "nginx -t && systemctl reload nginx"
```

**验证**（三样都要看到）：

```bash
curl -sI https://tice.chaina1.com/pose/v1.1.1/wasm/vision_wasm_internal.wasm \
  -H "Accept-Encoding: gzip" \
  | grep -Ei "HTTP/|content-encoding|content-type|cache-control"
```

期望：`200` + `content-encoding: gzip` + `content-type: application/wasm` + `immutable`。

配置里四个不能动的点：

1. `alias` 结尾的 `/` 不能少，否则会拼成 `/opt/.../pose-assetsv1.1.1/`
2. **`include mime.types` 不能省**——只写 `types { application/wasm wasm; }`
   会把整个映射表覆盖掉，同目录的 `.js` 会变成 `octet-stream`，可能被浏览器拒绝执行
3. **要 `gzip on`**，wasm 实测能压 70%，首屏 18.8 MB → 9.4 MB
4. `gzip_types` 里必须有 `application/wasm`，nginx 默认不含

> `add_header` 的坑：location 里一旦出现 `add_header`，server 块里的
> `add_header`（HSTS、X-Frame-Options 等）在这个 location 内**全部失效**。
> 所以 `nginx-pose.conf` 里把静态资源真正需要的两个头显式写全了。

### 万一以后要上对象存储 / CDN

现在不需要。真到了带宽不够（资源涨到几百 MB，或学生分布全国且带宽 < 5 Mbps）再说。
届时把 `public/pose/v1.1.1/` 同步到对象存储，然后：

1. 开 CORS，允许站点域名 `GET`（MediaPipe 用 `fetch` 拉 wasm 和模型，
   是普通跨域请求，没有 CORS 头会直接失败）：

   ```
   Access-Control-Allow-Origin: https://tice.chaina1.com
   Access-Control-Allow-Methods: GET, HEAD
   ```

2. 设 `Cache-Control: public, max-age=31536000, immutable`，
   并确认 `.wasm` 的 `Content-Type` 是 `application/wasm`。
3. 开启 gzip / br 压缩（省 55% 流量，见第四节）。
4. `.env.production` 填 `NEXT_PUBLIC_POSE_ASSET_BASE_URL=https://cdn.example.com`
   （不带 `/pose`），重新 `$C build app`（内联，必须重建）。

> 对象存储的**默认域名**（`xxx.obs.cn-east-3.myhuaweicloud.com` 这类）对浏览器直接访问
> 有下载行为限制，必须绑一个自己的子域名再用。

版本升级时只改 `NEXT_PUBLIC_POSE_ASSET_VERSION` 并上传新目录，
旧版本目录留着，正在训练的学生不会因为升级而断流。

---

## 六、算法

### 1. 坐标归一化

MediaPipe 输出的是相对图像的归一化坐标（0–1），x 与 y 的单位长度不同。
直接算角度会被画幅比例拉伸，所以先做三步：

1. **宽高比校正**：`x *= W / H`，让 x/y 回到同一尺度（各向同性）。
2. **平移**：以髋中点为原点。
3. **缩放**：除以躯干长度（髋中点→肩中点）。

躯干长度接近 0（人躺平对着镜头）时该帧作废，不猜。

这样做的效果是：站在教室后排、个子高矮、离镜头远近都不影响角度与比例类特征。
`test:pose` 里有一条「同一动作换位置/远近后仍 ≈ 100 分」专门守这个性质。

### 2. 关节角

8 个关节，三点夹角，任一关键点可见性 < 0.5 就丢弃该关节（不补、不猜）：

| 关节 | 三点 | 权重 |
| --- | --- | --- |
| 左/右膝 | 髋 – 膝 – 踝 | 1.5 |
| 左/右髋 | 肩 – 髋 – 膝 | 1.3 |
| 左/右肩 | 髋 – 肩 – 肘 | 1.2 |
| 左/右肘 | 肩 – 肘 – 腕 | 1.0 |

权重沿用原 AIPE（下肢 > 上肢），教师已有的经验判断能直接对上。

### 3. 时序处理

- **EMA 平滑**：`alpha = 1 - e^(-dt/60ms)`，时间感知而非固定系数，
  帧率变化时平滑强度不变。丢帧超过阈值就重置，避免把旧状态拖进来。
- **重采样到 6Hz**：按**时间戳**插值，不是按帧号。
  15fps 和 25fps 的设备录出来的序列长度不同，按帧重采样会让同一套动作在不同设备上算出不同分数。
- **断档置空**：间隔 > 600ms（人走出画面、遮挡）不插值，直接标 null 并计入无效帧。

### 4. DTW 对齐

学生动作比标准快/慢、停顿位置不同，逐帧对比会全错位。用 DTW 做时间规整：

- 代价函数：8 关节加权角度差 / 180，共用关节少于 4 个记 1（最差）。
- 带宽：Sakoe-Chiba，`max(10, 15% × max(m, n))`，以 `j ≈ i·N/M` 为中心。
  不设带宽是 O(mn) 全矩阵，3 分钟 × 6Hz = 1080 帧就是 100 万格，浏览器会卡。
- 步进 (1,1)/(1,2)/(2,1)：允许跳过模板帧（学生做快了）或跳过学生帧（做慢了）。
- 终点不可达时退化为线性对齐，并把 `coverage` 记低——宁可分数难看，也不假装对齐了。

`coverage` = 被 DTW 路径覆盖到的模板帧比例，直接进「完整度」维度。

### 5. 五维评分

| 维度 | 权重 | 公式 |
| --- | --- | --- |
| 姿态准确度 | 0.35 | `100 - 1.2 × 加权平均绝对角差(°)` |
| 动作幅度 | 0.20 | `mean(min(1, ROM学生 / ROM模板))`，ROM = p90 − p10 |
| 左右协调性 | 0.15 | `100 - 2.0 × mean(max(0, 不对称学生 - 不对称模板))`，按肘/肩/髋/膝四个部位逐帧取 `|左-右|` |
| 动作完整度 | 0.15 | `coverage × min(1, 有效帧比例 / 0.8) × 100` |
| 节奏一致性 | 0.15 | `100 - 250 × 平均时间漂移` |

- 总分 = Σ 权重 × 维度分，权重合计恒为 1（有测试守）。
- 模板某关节 ROM < 10° 时该关节不参与幅度评分——几乎不动的关节，
  比值是噪声。
- 有效帧比例 < 0.3 时**直接返回「无法评分」**（`scored: false`），
  页面上说明原因，不给一个假分数。
- 全程**不做夹取美化**，唯一的边界处理是数学上不可能出现的越界（<0 或 >100）。

### 6. 反馈

每条反馈都由实测数值触发，并把数值一起显示：

| 触发条件 | 阈值 |
| --- | --- |
| 某关节平均偏差 | > 15° |
| 左右额外不对称 | > 12° |
| 幅度比 | < 0.7 |
| DTW 覆盖 | < 0.8 |
| 有效帧比例 | < 0.6 |

没达到阈值的项不出现，也不会出现「随便挑一句鼓励语」。
文案示例：`左膝平均偏差 24°，下蹲时抬起角度不足`——教师可以自己核对。

### 7. 实时提示

实时阶段**不用 DTW**（每秒算一次 DTW 会吃满主线程）。改为按时间比例定位：

```
模板位置 = 当前已用时间 / 模板总时长 × 模板帧数
```

然后对比该位置的模板帧与当前帧，取偏差最大的 3 个关节。
这个方法对节奏偏差不敏感，但足够回答「我现在这个姿势对不对」。
节奏与完整度只在结束后算。

---

## 七、数据库

两张新表，迁移文件 `prisma/migrations/20261104130000_aerobics/migration.sql`（手写 DDL，
已用 `prisma migrate diff --from-empty --to-schema-datamodel` 逐项比对，列/索引/外键完全一致）。

### `AerobicRoutine`（模板）

| 字段 | 说明 |
| --- | --- |
| `frameData` | `bytea`，每帧 166 字节（1 字节可见性位 + 33 × 5 字节 Int16） |
| `frameCount` / `sampleFps` / `durationMs` | 录制参数 |
| `meta` | `{ videoW, videoH, aspect, model, delegate, clampCount, device }` |
| `segments` | `[{ name, startMs, endMs, auto }]`，教师按空格标记的分段 |
| `templateVersion` | 重录一次加一，历史记录据此区分口径 |
| `status` | `ACTIVE` / `ARCHIVED` |

**为什么用 `Bytes` 而不是 `Json`**：3 分钟 10Hz = 1800 帧 × 33 点 = 近 18 万个数字。
塞进 `jsonb` 会被拆成独立节点，实际膨胀到 4–6MB；量化成 Int16 后固定 300KB。
x/y 乘 10000 取整（±30000 覆盖 [-3, 3]，归一化后不会超出），可见性乘 255。

### `AerobicSession`（一次训练）

| 字段 | 说明 |
| --- | --- |
| `totalScore` | `Float?`，null = 有效帧不足，本次不评分 |
| `dimensionScores` / `segmentScores` / `feedback` | `Json` |
| `validFrameRatio` / `avgInferFps` / `sampleFps` | 采集质量，用于判断分数可不可信 |
| `source` | 固定 `CLIENT`——提醒后来者这分数没经过服务端验证 |
| `scoringVersion` / `templateVersion` | 规则或模板变了，旧记录仍可解释 |
| `classId` | 冗余，教师按班查询不必 join 学生表 |
| `deviceInfo` | `{ ua, delegate, model, dpr }`，排查设备差异 |

**软删除而非硬删**：`AerobicSession.routineId` 是 `onDelete: Restrict`，
有训练记录时硬删会直接失败；更重要的是历史记录必须还能解释「当时跟的是哪套动作」。

---

## 八、已执行测试与结果

全部在本机执行（Windows 11 / Node 22 / 无摄像头）。

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit` | 0 错 |
| 算法测试 | `npm run test:pose` | **31 项通过，0 失败** |
| 国标回归 | `npm run verify` | **68 + 55 项通过**（国标数据自检 + 评分引擎对账，未受影响） |
| 生产构建 | `npm run build` | 成功，新路由全部生成 |
| 资源准备 | `npm run pose:assets` | 40 MB 资源 + 7.6 MB 预压缩副本（省 18 MB 传输） |
| 静态资源 | 起 standalone 后 curl | 见下 |
| 鉴权 | 起 standalone 后 curl | 见下 |

### 预压缩实测（`npm run pose:assets`）

```
预压缩 vision_wasm_internal.js        0.3 MB → 0.1 MB
预压缩 vision_wasm_internal.wasm     12.9 MB → 3.8 MB
预压缩 vision_wasm_nosimd_internal.js 0.3 MB → 0.1 MB
预压缩 vision_wasm_nosimd_internal.wasm 12.0 MB → 3.7 MB

目录合计 40.0 MB，其中预压缩副本 7.6 MB（省 18.0 MB）
```

`.task` 刻意不压（zip 容器，只省 14%）。

### 算法测试覆盖（`scripts/test-pose.ts`，合成骨架，不依赖摄像头）

1. 角度计算：直角、钝角、退化点
2. 归一化：宽高比校正（误差 > 8° 判失败）、平移缩放不变性、躯干退化返回 null
3. EMA 平滑：朝抖动方向移动、丢帧重置
4. 特征提取：有效帧判定、关节不足丢弃
5. 重采样：按时间戳、断档不插值
6. DTW：自对齐距离为 0、时序拉伸后仍对齐、覆盖比例、退化线性对齐
7. 模板编解码：空帧往返、归一化序列往返一致
8. 段落划分：无分界点均分、2 个分界点切 3 段、命名对应、越界忽略
9. 评分：权重和为 1、模板自评 ≈ 100、**换位置/远近后仍 ≈ 100**（尺度不变）、
   幅度偏小触发反馈、慢放时节奏分降而姿态分不降、有效帧不足拒绝评分、
   反馈项都带数值、逐段得分覆盖所有段落
10. 回归护栏：总分不出 0–100，但不做夹取美化

### 构建产物

```
/me/aerobics/[routineId]      12.1 kB   128 kB First Load JS
/teacher/aerobics/record       3.96 kB  120 kB
/teacher/aerobics              2.66 kB  109 kB
/api/aerobics/routines/*       159 B    103 kB
```

mediapipe 被单独切到 `chunks/8901.*.js`（152 kB），**没有进首屏**，
只有进训练页才加载。

### 探活（`node .next/standalone/server.js`）

| 请求 | 结果 |
| --- | --- |
| `/pose/v1.1.1/models/pose_landmarker_lite.task` | 200，`application/octet-stream`，5,777,746 B，`Cache-Control: public, max-age=31536000, immutable` |
| `/pose/v1.1.1/wasm/vision_wasm_nosimd_internal.wasm` | 200，`application/wasm`，12,627,509 B，同上缓存头 |
| `/api/aerobics/routines`（未登录） | 401 `{"ok":false,"error":"未登录或登录已失效"}` |
| `/me/aerobics`（未登录） | 307 → `/login` |
| `/login` | 200 |

`/pose/**` 已在 `middleware.ts` 的 matcher 里排除，否则未登录时模型请求会被重定向到登录页，
表现为「模型加载失败但没有任何提示」。

### 真实视频端到端测试

合成骨架只能证明公式对，证明不了三件真正要紧的事：
模型能不能在真实浏览器里加载、我们的角度在真实 MediaPipe 数据上是否合理、
评分能不能把「做得好」和「做得差」分开。这三件事用真实视频跑过才算数。

用到的素材（`E:/python/AIPE/AIPEdev/video/`）：

| 文件 | 时长 | 画面 | 说明 |
| --- | --- | --- | --- |
| `标准teas.mp4` | 15.5 s | 1440×2560 竖屏 | 标准示范，作模板 |
| `错误stu1.mp4` | 16.7 s | 720×1280 竖屏 | 动作有明显错误的学生 |
| `第一段.mp4` | 40.3 s | 768×720 | 完整一段，前 12 秒是站立准备 |
| `第二段.mp4` | 42.2 s | — | 另一段，时长与标准示范差 2.8 倍 |

#### 1. 加载与推理（`scripts/test-pose-video.ts`）

脚本起本地服务器 serve 视频，用系统 Chrome headless 打开测试页，
页面内从**线上真实 URL**（`https://tice.chaina1.com/pose/...`）加载 wasm 与模型。

```
=== 加载 ===
  wasm 解析   1 ms          （浏览器缓存命中）
  模型创建    1120–1486 ms  （delegate=GPU，未触发 CPU 回退）
  视频尺寸    768×720 / 1440×2560

=== 推理（第一段.mp4 整段 40.3s，6Hz 前后采样）===
  采样帧数    101
  检测到人    101/101
  能算出关节  101/101
  单帧耗时    平均 33.7 ms · p95 12.3 ms
  等效帧率    29.6 fps
```

单帧 33.7 ms 是**稳定后**的值。第一次跑出 111 ms 是首帧 shader 编译，
所以 `runtime.ts` 里的 `warmup()` 不是可选项。

#### 2. 关节活动范围对不对

同一段视频，整段 vs 只取前 12 秒，结论完全相反：

| 采样范围 | 左肘 | 左肩 | 左膝 | 平均幅度 |
| --- | --- | --- | --- | --- |
| 前 12 秒 | 170°–176°（6°） | 16°–22°（6°） | 171°–175°（4°） | **4°** |
| 整段 40.3 s | 23°–177°（154°） | 11°–106°（94°） | 165°–178°（13°） | **70°** |

前 12 秒是学生站着准备的画面，所以角度几乎不动——**这是视频的问题，不是算法的问题**。
整段扫完，肘 154°、肩 94° 完全符合一套健美操的实际幅度。

同时确认了角度定义与视觉直觉一致：

- 站立时肘 170°+ = 手臂伸直，肩 15° 左右 = 手臂自然下垂
- 举臂后肘 20° 左右 = 屈臂，肩 105° = 手臂抬起

标准示范的整段幅度：肘 170°/156°、肩 101°/94°、髋 21–24°、膝 8–12°。

#### 3. 评分能不能拉开差距（`scripts/test-score-video.ts`）

用**项目自己的** `normalizeLandmarks → resampleNormFrames → extractFeatures → scoreSession`
跑完整评分，与训练页 `pipeline.ts` 的调用顺序完全一致。

| 模板 | 学生 | 姿态 | 幅度 | 协调 | 完整 | 节奏 | 总分 | 等级 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 第一段 | 第一段（自比对） | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | **100.0** | 优秀 |
| 标准teas | 错误stu1 | 86.1 | 86.5 | 91.7 | 73.9 | 93.9 | **86.4** | 优秀 |
| 标准teas | 第二段 | 60.4 | 93.8 | 72.6 | 100.0 | 99.8 | **80.7** | 良好 |

自比对拿到干净的 100 分、八个关节偏差全 0.0°、四段全 100 分——
说明 DTW、幅度比、对称差、覆盖率这一整套在真实数据上自洽，没有系统性偏移。

错误学生的关节偏差方向也对得上：

```
右肘 23.6° · 左肘 23.0° · 右肩 16.8° · 左肩 15.6°
右膝 4.3° · 左膝 7.0° · 右髋 3.9° · 左髋 6.2°
```

上肢错得明显、下肢基本对——反馈文案自动生成了
「左肘弯曲过度，比标准平均大 23°」「左肩抬起幅度不够，比标准平均小 15.6°」，
可以直接拿去给学生看。

#### 4. 生产页面的模型加载（`scripts/verify-aerobics-page.ts`）

用签好的学生会话 cookie 打开线上 `/me/aerobics`，点进训练页，点「打开摄像头」：

```
识别相关请求（3 条）
  200 /pose/v1.1.1/wasm/vision_wasm_internal.js
  200 /pose/v1.1.1/wasm/vision_wasm_internal.wasm
  200 /pose/v1.1.1/models/pose_landmarker_lite.task

控制台：GL version: 3.0 (WebGL 2.0) · Graph successfully started running.
页面 HUD：GPU  0/33 点  开始训练
```

`0/33` 是因为用的 Chrome 合成摄像头（没有真人），不是识别失败。
三个资源全 200、GPU delegate 正常启动、HUD 出 `GPU` 徽标 —— **模型确实加载成功了**。

> 后来这条结论被补强了：合成摄像头里没人，画布自然是空的，
> 用它验「骨架画出来没有」永远验不出东西。改用 `make-fake-cam.ts` 把真人视频
> 喂成假摄像头后，同一套脚本能测到 `33/33 点`、主画布骨架色占比 1.5%。
> 详见「验证脚本 / 为什么需要假摄像头」。

### 这轮体验优化的验证（全屏 / 骨架小窗 / 录后分段 / 蒙皮 / 画中画）

四个诉求与对应的验证方式：

| 诉求 | 实现 | 怎么验的 |
| --- | --- | --- |
| 录制与训练都直接全屏 | `useImmersive(true)`，`fixed inset-0`，免手势 | 视口 1280×800 下主画布 CSS 尺寸 1280×800 |
| 右上角实时骨架小窗 | `SkeletonView`，8Hz 刷新，比例跟摄像头走 | 小窗画布 188×176，骨架色 2.2% |
| 分段改为录后编辑 | 回放时间轴 + 点「＋ 在 x 处分段」 | 文本出现「共 4 段（未分段，按时间均分）」 |
| 骨架蒙皮 | `drawSkeleton(style: "skin")` | 主画布骨架色 1.5%，人形与人体对齐 |
| 学生端点小窗互换 | 两图层常驻，交换 CSS 位置 | 主画面从画布#0 变成画布#1，再点回 #0 |

录制页六阶段（本地 + 线上各跑一遍）：

```
① 初始      画布 300×150（还没开摄像头），顶部控件无重叠
② 就绪      主画布 1280×800 骨架色 1.5%；小窗 188×176 骨架色 2.2%
③ 倒计时    同上
④ 录制中    同上，HUD 33/33 点
⑤ 回放      画布 900×800 骨架色 2.1%，顶部控件无重叠
⑥ 保存      → /teacher/aerobics/<id>
```

训练页八步（线上）：

```
✓ 摄像头就绪，「开始训练」可点
✓ 模板预取完成，两个画布都在出图
✓ 状态 A：恰好一个画布铺满视口　主画面=画布#0
✓ 状态 A：两个画布都在出图
✓ 状态 A：小窗有「点击放大」提示
✓ 点击后主画面换成另一个画布　主画面=画布#1（原 #0）
✓ 状态 B：学生小窗仍在出图（没被卸载）
✓ 再点一次能切回学生主画面
```

#### 顺带修掉的 5 个缺陷

都是在做视觉验证时才暴露出来的，纯读文本的冒烟脚本一个都发现不了：

1. **顶栏横跨容器压住表单**。回放阶段 shell 是「视频 + 表单」横向布局，
   顶栏 `absolute inset-x-0` 挂在 shell 上，右半截正好盖住「确认并保存」标题行，
   时长/帧数/体积那行字被两个按钮压没。改为每个分支内部各自渲染顶栏。
2. **两个全屏按钮**。「全屏」管原生、「退出全屏」管沉浸，用户分不清，
   还会出现「退出了原生、画面仍铺满」的自相矛盾状态。合并成 `toggleFullscreen`。
3. **`GPU / n/33 点` 角标与「← 返回」重叠**。`PoseStage` 的角标固定 `left-3 top-3`，
   而铺满布局的返回按钮也在左上。加 `hud` 开关，这两个页面关掉
   （底部本来就有更详细的推理统计条）。
4. **小窗比例写死 16:9**。4:3 摄像头塞进去左右留黑边，全身人形被压成中间一条。
   改成跟视频比例走（录制页）／固定 4:3（训练页 PIP）。
5. **参照动画撞上空帧会闪白**。模板里个别帧没检出人，`frames[idx]` 为 null 就直接
   `return`，画布清空后不再画。改为在附近 ±12 帧内找有效帧顶上。

> **验证脚本里不要用固定 sleep 等重绘**。画中画换位置会改变画布尺寸，
> 而改 `canvas.width` 会把画布清空，得等下一帧才重新画上。
> headless 下 rAF 节奏不稳，固定 sleep 1200ms 有时能读到空白帧，
> 看起来像「切回来就不出图了」。改成轮询到出图为止（实测 4ms），
> 并把「等了多少毫秒」「签名是否还在变」一起打出来，才能区分「慢」和「卡死」。

#### 采样率与预取（两个功能性问题）

- **声明 10Hz、实际 5.9Hz**：采样门限与推理周期共振，丢了一半帧，
  回放会先跑快 1.7 倍再卡住。修好后 42 帧 / 8.9Hz（实际 9.10Hz）。
- **模板只在「开始训练」时加载**：学生进页面时右上角小窗是空的，
  而这正是他最想先看的东西。改为进页面静默预取。

---

## 八之二、真实视频暴露的两个标定问题

这两条是**已知问题，尚未修改**，因为改它们会动到版本化的评分口径，需要先定策略。

### 问题 1：`anglePenalty = 1.2` 太松，明显做错也能拿「优秀」

`posture = 100 − 加权平均绝对偏差 × 1.2`。
错误学生的加权平均偏差是 11.6°，只扣 13.9 分，姿态分 86.1；
四项里只有完整度掉了（73.9），其余都在 90 上下，总分 86.4 → 落在 `excellent: 85` 之上。

按现在的系数，**平均偏差要 83° 才能把姿态分扣到 0**。这个斜率对 0–180° 的绝对角度差来说太缓。

可选的改法（都需要同时把 `SCORING_CONFIG.version` 从 `exp-v1` 改掉）：

| 方案 | anglePenalty | 错误学生姿态分 | 总分 | 效果 |
| --- | --- | --- | --- | --- |
| 现状 | 1.2 | 86.1 | 86.4 优秀 | 太松 |
| 折中 | 2.5 | 71.0 | 81.1 良好 | 单关节错 23° 扣约 29 分 |
| 严格 | 3.0 | 65.3 | 79.2 良好 | 平均 10° 偏差即扣 30 分 |

或者不动系数、只抬等级线（`excellent: 90, good: 78, pass: 65`），
但那样「86 分」这个绝对数还是虚高，只是换了标签。

### 问题 2：节奏分完全感知不到「整体快慢」

`rhythm = 100 − meanDrift × 250`，而 `meanDrift = mean(|i/M − j/N|)`，
是 DTW 路径偏离**归一化**对角线的程度（`dtw.ts:182`）。
学生把整套动作放慢到 2.78 倍，路径在归一化坐标里依然是完美对角线 → 节奏分 **99.8**。

第二段那组数据就是这样：时长比 2.78，节奏分 99.8，总分 80.7。

反馈文案倒是如实写了「用时是标准的 278%，跟不上音乐节拍」——
但那条文案来自 `feedback.ts:95` 的 `durationRatio > 1.2` 判断，
**和 `rhythm` 这个维度分毫无关系**。文案说了，分数没扣，两者矛盾。

**单元测试为什么没发现**：`scripts/test-pose.ts` 里那条
「慢放时节奏分下降但姿态分仍高」只断言了 `posture > 90` 和
`feedback` 里出现 `rhythm.slow`，**从来没有断言过 `dimensions.rhythm` 变小**。
测试名字承诺了它没有验证的事。这条要顺手补上断言。

健美操里「跟不上音乐」是大错，不该只在文案里体现。建议引入时长比因子：

```
tempoScore = 100 − min(100, |ln(durationRatio)| × K)     K ≈ 120
```

时长比 1.0 → 100 分；1.2 → 78 分；2.78 → 0 分。
再与现有 `rhythm` 取加权（例如 0.5 / 0.5），或直接把 `rhythm` 定义为两者乘积。

`durationRatio` 已经算出来了，只是没参与打分，接上去改动很小。

### 顺带：完整度对「做了完全不同的动作」过于宽容

第二段（42 秒、内容与 15 秒的标准示范不是一套）拿到完整度 **100.0**。
`coverage` 只问「DTW 路径覆盖了多少模板帧」，不问「覆盖到的那一帧是不是同一个动作」——
没有动作分类就必然如此。这条在「限制」里已经写了，这里补一个实测数字。

---


## 九、未验证项

**这些没有验证过，不能当作已通过。**

| 项 | 状态 | 怎么补 |
| --- | --- | --- |
| 真实摄像头授权与画面 | **未验证**（只用 Chrome 合成摄像头跑通过路） | 真机打开 `/me/aerobics/[id]`，看是否出画面 |
| 33 点输出与骨骼跟随 | **未验证**（合成摄像头下 `0/33`） | 真人站在画面里，应看见 33 个点、骨骼随动作动，HUD 显示 `N/33` |
| 训练页内的实际推理 FPS | **部分验证**：离线跑真实视频 33.7 ms/帧（≈29.6 fps），页面内未测 | HUD 直接显示；低于 10 fps 就把 `POSE_INFER_FPS` 降到 10 或换 lite |
| 模型首次加载耗时 | **已验证**：wasm 解析 1 ms（缓存命中）、模型创建 1.1–1.5 s、GPU 成功 | — |
| GPU delegate 回退到 CPU | **未验证**：只验证了 GPU 成功路径 | 找一台集显/远程桌面机器，HUD 显示 `CPU` 即说明回退生效，不是报错 |
| 移动端 Safari / 微信内置浏览器 | **未验证**（无设备） | 重点看：是否允许摄像头、WASM 是否正常、横竖屏切换后画布是否错位 |
| 数据库迁移实际执行 | **已验证**：3 个迁移已应用，`AerobicRoutine` / `AerobicSession` 表存在 | — |
| 训练记录落库与历史查询 | **未验证**：库里 `AerobicSession` 仍是 0 行 | 完成一次训练后看 `/me/aerobics` 是否有记录、趋势图是否出点 |
| 教师端录制页 | **未验证**：模板是用 `seed-aerobic-routine.ts` 离线导入的，没走录制 UI | 打开 `/teacher/aerobics/record` 真录一遍 |

### 模板现状

生产库原先是 **0 套模板**，学生端 `/me/aerobics` 只显示「老师还没有录入标准动作」，
**根本进不了训练页，也就不会加载模型**。这解释了「浏览器好像没加载模型」的现象。

现已用 `scripts/seed-aerobic-routine.ts` 从 `标准teas.mp4` 导入一套：

```
id        cmw1xyf2d0000ny01nu8j5aoe
名称      大众健美操一级（标准示范）
时长      15.4 s · 155 帧 · 10 Hz · 25.1 KB · 量化越界 0 点
```

15 秒只是片段，正式上课需要教师录完整套路（或用完整时长的示范视频重跑该脚本）。

### 人工自测清单


1. 教师端 `/teacher/aerobics/record` 录一段 20 秒模板 → 保存 → 列表里出现
2. `/teacher/aerobics/[id]` 能回放骨骼，分段标记正确
3. 学生端 `/me/aerobics` 能看到这套模板
4. 进训练页 → 加载进度走完 → 摄像头出画面 → 骨骼跟随
5. 倒计时后开始 → 实时提示随动作变化（不是随机刷）
6. 中途关摄像头 → 有明确错误提示，页面不卡死
7. 训练结束 → 报告页有总分、五维雷达、反馈、逐段表
8. 刷新 `/me/aerobics` → 记录在，趋势图有数据
9. 训练页点返回再进 → 摄像头灯灭（资源已释放），可再次开启
10. 教师端 `/teacher/aerobics` 看到该学生的记录
11. 教师点「停用」→ 学生端不再出现该套路，历史记录仍在
12. 现有体测功能（录入、导出、打印、AI 建议）不受影响

---

## 十、当前限制与后续

### 限制

- **分数可篡改**：算在浏览器，提交的是结果不是证据。`source=CLIENT` 只是标注，不是防护。
- **没有动作分类**：不区分「这是第几节动作」，只做整段与模板的相似度。
  教师把 4 节动作录成一套，学生做错节次仍可能得中等分。
- **DTW 是全局对齐**：某一段特别差会被其他段平均掉。逐段得分能缓解，但分段靠教师手动标记。
- **实时提示不看节奏**：按时间比例对位，学生整体慢半拍时提示仍可能说「姿势正确」。
- **无 Web Worker**：推理在主线程。实测 152KB 的 SDK 在 15fps 下未观察到掉帧，
  但低端安卓上可能不够，届时把推理循环挪进 Worker（`OffscreenCanvas` + `ImageBitmap`）。
- **单人**：`numPoses: 1`，画面里有第二个人会干扰。
- **光照/着装敏感**：逆光、深色宽松服装会掉点。掉点表现为「有效帧比例低」，会如实拒绝评分。
- **移动端未验证**：见第九节。

### 后续优先级

**P1**

- 教师端按班查看健美操记录并导出（复用现有导出样式）
- 逐段对比回放：学生动作与模板并排，标出偏差最大的时刻
- 训练前摄像头预检（光照、全身是否在画面内、距离是否合适）

**P2**

- 动作分类（区分节次），需要标注数据，短期内做不了
- 接 `src/lib/ai/advice.ts` 生成个性化训练建议（现在只有规则反馈）
- Web Worker 化，前提是先测出 p95 > 60ms
- 模板库：预置大众健美操一级的官方模板，减少教师录制负担
