# 高校体测管理系统

面向高校体育教师的多班级体测工具。评分依据《国家学生体质健康标准（2014 年修订）》大学部分，
数据来源为江南大学体育部 2024-10-19 通知原表（已归档至 `ref/jndx/`）。

## 技术栈

Next.js 15（App Router）· TypeScript · Tailwind CSS · Prisma · PostgreSQL（Docker）· DeepSeek

## 从零恢复（clone 之后必做）

仓库为了避免塞进密钥和几十 MB 的二进制，以下内容**有意不进 git**。全新 clone 下来直接 `npm run dev` 会踩三类坑：连不上数据库（缺 `.env`）、训练页 404（缺姿态模型）、登录 JWT 报错（缺 `AUTH_SECRET`）。

| 缺失项 | 为什么不在库里 | 怎么补 |
| --- | --- | --- |
| `.env` | 密钥、本机数据库口令 | `cp .env.example .env`，至少改 `AUTH_SECRET` |
| `.env.production` | 线上 compose 的强密码与密钥 | `cp .env.production.example .env.production`，逐项填写 |
| `public/pose/` | MediaPipe wasm + 模型，约 48 MB（含 `.gz` 预压缩副本） | `npm run pose:assets`。**必须在 `npm install` 之后**：脚本从 `node_modules/@mediapipe/tasks-vision` 读版本、拷 wasm，再下载 `.task` 模型 |
| `public/anatomy/` | 3D 解剖模型资产（BodyParts3D 4.0，约 35 MB gzip） | `npm run anatomy:assets`；国内网络慢时先本地 clone `ashemag/human-atlas`，用 `ANATOMY_SOURCE_DIR=/path/to/human-atlas npm run anatomy:assets`。试用页见 `docs/解剖模型资产试用.md` |
| `pgdata/`（Docker 卷） | 数据库实体 | 本地 `db:up` → `db:push` → `db:seed`；生产从 `backups/fitness-*.sql.gz` 恢复 |
| `media/` | 教师录制的示范视频 | 本地不用管，上传时自动建目录；生产在数据卷 `fitness-class-media`，从 `backups/media-*.tar.gz` 恢复 |
| `.smoke.env` | 冒烟测试的登录 token | 只在跑浏览器验证脚本时需要，现场生成 |
| `.next/`、`node_modules/`、`*.log`、`.shots/`、`scripts/.visual-*.png`、`scripts/.login-*.png` | 构建与验证产物 | 不用恢复，命令跑一遍自动回来 |

### 最短路径（本地开发）

```bash
git clone <仓库地址> && cd 体测        # 若尚未配置远程，直接拷贝已有工程目录亦可
cp .env.example .env                  # 改 AUTH_SECRET；AI 密钥留空也能跑
npm install                           # 国内网络见文末「npm 安装失败时」
npm run pose:assets                   # 下载模型 + wasm，约 48 MB
npm run db:up && npm run db:push && npm run db:seed
npm run dev
```

`pose:assets` 幂等，已有文件会跳过；国内访问不了官方模型仓库时用镜像：
`POSE_MODEL_MIRROR=https://你的镜像 npm run pose:assets`。

### 怎么确认补齐了

```bash
npm run verify        # 国标 68 项 + 评分引擎 55 项，不需要数据库
npm run verify:all    # 再加 5 组集成测试（保存 / AI / 导入 / 简报 / 演示），需要数据库
npm run test:pose     # 姿态算法 31 项，合成骨架，不需要摄像头
curl -sI http://localhost:3000/pose/v1.1.1/models/pose_landmarker_lite.task | head -1
```

最后一条要返回 `200`。再打开 http://localhost:3000/login 用下方演示账号登录，进训练页时浏览器控制台不应出现 `/pose/` 的 404。

**版本号对不上是最常见的 404**：`pose:assets` 会按 `node_modules` 里实际安装的版本生成 `public/pose/vX.Y.Z/`，结尾也会打印应填的 `NEXT_PUBLIC_POSE_ASSET_VERSION`。它必须和 `.env` 里的值一致，否则目录名对不上；改完 `.env` 要重启 dev，生产环境则要**重建镜像**（`NEXT_PUBLIC_*` 是构建期内联的）。

### 部署到服务器时多两步

`scripts/deploy.sh` 打包时**排除了 `public/pose`**，改由第 3 步单独同步到 `/opt/fitness-class/pose-assets`，交给系统 nginx 直发（gzip + 长缓存）。所以：

1. 本地必须先跑过 `npm run pose:assets`，否则部署脚本会打印「跳过：本地没有 public/pose」，线上训练页直接 404。
2. nginx 要 include `deploy/nginx-pose.conf`，见 `docs/部署说明.md`。`NEXT_PUBLIC_POSE_*` 是**构建期内联**的，改了版本或 CDN 地址必须重建镜像才生效。

生产数据恢复（会覆盖现有数据，执行前先确认备份）：

```bash
gunzip -c backups/fitness-YYYYMMDD-HHMMSS.sql.gz | \
  docker exec -i fitness-class-db-1 psql -U fitness -d fitness
docker exec -i fitness-class-app-1 tar -xzf - -C /app/media < backups/media-YYYYMMDD-HHMMSS.tar.gz
```

## 快速开始

以下假设你已完成上面的恢复清单。

```bash
# 1. 起数据库（需要 Docker）
npm run db:up

# 2. 建表 + 生成 Prisma Client
npm run db:push

# 3. 灌演示数据（3 个班 / 120 名学生 / 2 个批次）
npm run db:seed

# 4. 启动
npm run dev
```

打开 http://localhost:3000

### AI 密钥与模型填在哪

打开项目根目录的 **`.env`**（若还没有，按上面的恢复清单从 `.env.example` 复制），前四行就是：

```bash
DEEPSEEK_API_KEY="sk-你的密钥"
DEEPSEEK_BASE_URL="https://api.deepseek.com"   # 任何 OpenAI 兼容服务
DEEPSEEK_MODEL="deepseek-chat"
AI_REASONING="off"                              # off = 关闭思考，快 3 倍
```

保存后重启 `npm run dev` 即可生效。**密钥留空也能用**——所有 AI 入口会自动降级为内置模板，页面不会报错。

密钥只从服务器环境变量读取：不进数据库、不发到浏览器、不写日志。教师登录后可在「设置」页看到当前配置状态并测试连接。

#### 关于思考模式

新版模型（如 `deepseek-v4.1-flash`）默认先输出推理内容，与正文共用 token 预算，长 prompt 下会导致正文被截断。实测：

| 写法 | 耗时 | 是否思考 |
| --- | --- | --- |
| 不加参数 | 6.7s | 有（1404 字） |
| `reasoning_effort: low` | 7.6s | 仍有 |
| `reasoning_effort: minimal` | 8.3s | 仍有 |
| **`reasoning_effort: none`** | **3.1s** | **无** |
| `thinking.type = disabled` | 3.8s | 无 |

`AI_REASONING=off` 会同时下发 `reasoning_effort: "none"` 和 `thinking: {type:"disabled"}`，兼容不同厂商；若服务端不认这两个字段会返回 400，客户端会自动去掉后重试。

### 演示账号

| 角色 | 账号 | 密码 |
| --- | --- | --- |
| 管理员 | `13800000000` | `jndx123456` |
| 教师 | `13900000001` | `jndx123456` |
| 学生 | `2023010001` | `010001`（学号后六位） |

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器（webpack，导航最快；启动后后台预编译全部路由） |
| `npm run dev:turbo` | 用 Turbopack 启动。冷编译更快，但每次请求固定多约 300ms |
| `npm run db:up` / `db:down` | 启停 Postgres 容器 |
| `npm run db:seed` | 重置并灌演示数据 |
| `npm run db:studio` | Prisma Studio 看数据 |
| `npm run verify` | 国标数据自检 + 评分引擎测试（68 + 55 项） |
| `npm run verify:all` | 全部五组：再加保存（16）、AI（25）、导入（26） |
| `npm run check:standard` | 只跑国标数据自检 |
| `npm run test:scoring` | 只跑评分引擎测试 |
| `npm run test:save` | 录入保存链路集成测试（需要数据库） |
| `npm run test:advice` | AI 建议链路测试（mock，不需要真密钥） |
| `npm run test:import` | Excel 导入链路测试（临时班级，跑完自动清理） |
| `npm run test:brief` | 班级简报链路测试（mock，跑完还原原简报） |
| `npm run test:demo` | 演示数据生成/清空测试（验证不碰真实数据） |
| `npm run ai:selftest` | 用真实密钥测 AI 连通性，并列出可用模型 |
| `npm run ai:advice` | 用真实 AI 生成一份建议并打印全文 |
| `npm run ai:brief` | 用真实 AI 生成班级简报并打印全文 |
| `npm run ai:probe 20 advice` | 格式稳定性压测（统计一次通过率与重试率） |
| `node scripts/probe-thinking.mjs` | 探测当前厂商支持哪些关闭思考的参数写法 |
| `npm run test:pose` | 健美操姿态算法测试（合成骨架，不需要摄像头） |
| `npm run test:pose-video` | 用真实视频跑识别链路（需要 Chrome + 线上资源） |
| `npm run test:pose-score` | 双视频跑完整评分，输出五维分与反馈 |
| `npm run pose:seed` | 从示范视频生成健美操模板并写入线上库（需 `AUTH_SECRET`） |
| `npm run pose:verify` | 真浏览器打开线上训练页，确认模型资源真的加载（需 `AUTH_SECRET`） |
| `npm run pose:verify-record` | 真浏览器走完教师录制页的按钮链路（需 `AUTH_SECRET`） |
| `npm run perf` | 逐页测开发模式响应时间（首次 / 已编译两档） |
| `npm run perf:db` | 测 Prisma 冷启动与各页面查询耗时 |
| `npm run perf:log` | 从 dev 日志拆解编译耗时与请求耗时 |

## 性能设计

开发模式「点一下等几秒」的根源不是数据库，而是两笔一次性开销：

| 开销 | 量级 | 处理方式 |
| --- | --- | --- |
| Prisma 查询引擎首次加载 | 2–5 秒 | `src/instrumentation.ts` 在进程启动时预热 |
| 路由首次编译 | 0.4–4 秒/页 | 启动后后台把 12 个路由全部预编译 |

外加三处结构调整：

- **每个路由都有 `loading.tsx`**：导航时立即渲染骨架，不再出现「点了没反应」
- **AI 走 Suspense 流式**：建议卡片单独成块，页面外壳 100ms 内到达，AI 内容后续流式补上
- **查询并行化**：教师首页与管理员首页原本是「每班两次查询」的 N+1，改为固定次数的聚合查询

实测（本地开发模式，同一台机器）：

| 页面 | 首次访问 优化前 → 后 | 已编译 优化前 → 后 |
| --- | --- | --- |
| 教师首页 | 5146ms → **74ms** | 90ms → 61ms |
| 班级总览 | 5407ms → **163ms** | 187ms → 162ms |
| 历史导入 | 5656ms → **194ms** | 111ms → 105ms |
| 全局总览 | 2630ms → **73ms** | 84ms → 66ms |
| 学生详情 | 1633ms → **147ms** | 169ms → 111ms |

浏览器内点链接走的是 RSC 载荷，实测 **25–70ms**。

AI 建议页在缓存为空时：首字节 **106ms**（页面已可交互），AI 正文在 15 秒后流式到达。

## 目录

```
src/
  app/
    login/            登录页与登录 action
    teacher/          教师端
      layout.tsx      教师身份校验（必须留在这里，见下方「鉴权为什么写在 layout」）
      (list)/         班级列表页，路由组只为把骨架屏和 [classId] 隔开
      [classId]/      单个班级
    me/               学生端
    admin/            管理员端
    403/              越权提示页
  components/         布局与通用组件
  lib/
    scoring/          评分引擎（.mjs，纯函数，可被测试脚本直接运行）
    pose/             健美操姿态算法（纯 TS，无 DOM 依赖，可在 Node 里测）
    auth/             会话、密码、限流、三级守卫
    standard.ts       国标数据装载与年级/性别映射
    items.ts          成绩记录拆解、等级配色
    db.ts             Prisma 单例
data/standard/        国标 JSON（唯一数据源，改版只改这里）
public/pose/          姿态模型与 wasm（约 48MB，由 npm run pose:assets 生成，不进 git；见「从零恢复」）
prisma/               schema 与 seed
scripts/              国标自检、引擎测试、开发令牌、姿态资源下载
ref/                  江南大学原表截图、参考产品文章
docs/                 可行性研究、项目规划书、部署说明、健美操 AI 识别、
                      模块诊断报告、肌肉动作体感识别融入方案、ROADMAP
CHANGELOG.md          版本沿革（v0.1.0 起，含历史提交哈希）
```

### 鉴权为什么写在 layout

`loading.tsx` 会给页面套一层 Suspense 边界。一旦页面内部才调用 `redirect()`，
外壳已经流式发出去了，Next 发不出 307，只能退化成 200 + 错误页——
未登录访问 `/teacher` 会看到 404 而不是跳登录页。

所以守卫放在 **layout**（在边界之外）：

- `app/teacher/layout.tsx` —— 教师身份
- `app/teacher/[classId]/layout.tsx` —— 班级归属
- `app/me/layout.tsx`、`app/admin/layout.tsx` —— 学生 / 管理员身份

`app/teacher/(list)/` 这个路由组存在的唯一目的，是让班级列表的骨架屏不要包住
`[classId]`，否则班级归属校验又会落进 Suspense 边界里。

页面里保留同样的守卫调用作纵深防御。这些函数都用 React `cache()` 包过，
同一请求内 layout 和页面各调一次也只解一次 JWT、只查一次库。

## 已实现

**基础**
- 三角色登录（管理员 / 教师 / 学生），JWT 会话 + HttpOnly Cookie
- 三级权限守卫：教师只能看自己带的班，学生只能看自己，管理员只读
- 登录限流：账号 5 次 / 5 分钟；IP 40 次 / 5 分钟（避免校园网 NAT 误伤）
- 深色 / 浅色双主题，右上角切换，选择存 localStorage
- 桌面端深色侧栏 + 移动端底部标签栏

**教师端**
- 班级管理：新建 / 行内改名 / 删除（空班才可删）
- 名单与批次：学生增删改、转班（有成绩的锁定）、批次增删改名
- 成绩录入：键盘列优先导航、实时算分、自动保存、免测、时间格式自动规整
- 班级总览：指标条、等级分布、薄弱项、重点关注、接近评优线、批次对比
- 数据可视化（全部手写 SVG，零依赖）：
  等级分布环形图、体质画像雷达图（支持历次批次叠加、多班横向对比）、
  分数段柱状图、男女分项对比、班级均分趋势折线图
- 成绩导出 Excel：一人一行宽表，含原始成绩与算分结果
- Excel 导入：名单 / 成绩双模板、字段别名识别、逐行校验、错误行报告

**学生端**
- 个人成绩：总分、标准分、附加分、班级百分位、七项明细
- 体质画像雷达图（个人 vs 同性别班级均值）、历次总分折线
- AI 训练建议

**管理员端**
- 全局总览、教师管理（新建 / 重置密码 / 启用停用）
- 操作审计：记录改分、动名单、动批次的完整轨迹
- 演示数据生成器：一键生成 / 一键清空，不触碰真实数据

**AI**
- 学生训练建议、班级体质简报（可复制全文、可打印）
- 结果缓存；主模型无可用线路时自动切换备用模型，失败才降级为内置模板

**健美操训练（浏览器本地推理）**
- 摄像头实时检测 33 点骨骼，服务器不参与推理，也不接收视频与关键点
- 教师录制示范模板（10Hz 抽帧、空格分段），学生跟练后按五维评分出报告
- 评分与国标分**完全隔离**，单独存 `AerobicSession`，页面标注「试验性」
- 详见 `docs/健美操AI识别.md`

**工程质量**
- 国标数据自检 68 项、评分引擎对账 55 项、保存 16 项、导入 26 项、
  演示 26 项、建议 25 项、简报 24 项、姿态算法 31 项 —— **共 271 项，全绿**
- 一键部署脚本：类型检查 → 打包 → 清远端目录 → 迁移 → 构建 → 健康检查

## 待实现

- 成绩按教育部上报系统的固定模板导出（现有导出是宽表，供人工核对，不能直接导入）
- 教师端多班横向对比、学生端历史批次明细下钻

## 注意事项

### Windows 本机 build 报 `.next/trace` EPERM

Next 15.5 在某些情况下会让两个写入流同时打开 `.next/trace`，Windows 下表现为
`EPERM: operation not permitted, open '.next/trace'`，删掉 `.next` 重建也会复现。
这是本机的 trace 写入竞态，不是业务代码问题。验证构建时可临时抑制 trace 事件：

```bash
NEXT_TRACE_SPAN_THRESHOLD_MS=999999999 npm run build
```

该变量只影响构建追踪日志，不改变产物；生产镜像里用 Linux 容器构建，无需设置。

### npm 安装失败时

本机网络需要走镜像。若 `npm install` 报 `ECONNRESET`，原因是 Prisma 引擎二进制下载被中断：

```bash
export PRISMA_ENGINES_MIRROR="https://registry.npmmirror.com/-/binary/prisma"
npm install --registry=https://registry.npmmirror.com
```

### 评分规则

- 采用**阶梯取分**：达到某一档的临界值即得该档分数，档位之间不插值
- 总分 = 标准分（满分 100）+ 附加分（每项最高 10 分），上限 120
- 男女项目不同：男生测引体向上 + 1000 米，女生测 1 分钟仰卧起坐 + 800 米
- 免测用独立字段标记，不计入均分分母

## 健美操 v2（2026-11）

- 骨架渲染重写（锥形四肢、贝塞尔躯干、离屏合成、泛光、左右色、错误关节高亮），详见 `docs/健美操-v2.md`。
- 标准动作回放改为屏幕刷新率驱动 + 时间插值，10Hz 旧模板也连续流畅；训练中时钟不再受 250ms 状态刷新限制。
- 教师录制时可同步保存示范视频（MP4 优先，分片上传，存 Docker 卷 `fitness-class-media`），学生端可切换「骨架 / 真人 / 叠加」。
- 训练页新增预习模式（0.5×、分段跳转）、镜像、提示音；实时提示会同步标在身体对应部位。
