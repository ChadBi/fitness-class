# AGENT.md — AI Agent 与工程开发规范

> 本文档是仓库的权威工程约束。任何 AI Agent 或开发者在本仓库修改代码前，必须先通读并遵守本规范与 [GIT_CONVENTIONS.md](./GIT_CONVENTIONS.md)。

---

## 1. 项目概况与运行环境

- **项目名称**：高校体测管理系统（`fitness-class`）
- **技术栈**：Next.js 15（App Router）· TypeScript · Tailwind CSS · Prisma · PostgreSQL 16 · DeepSeek（OpenAI 兼容协议）· MediaPipe（浏览器端本地推理）
- **部署形态**：单机 Docker + Nginx 反向代理（2 核服务器，兼容 `linux/amd64` 与 `linux/arm64` 华为鲲鹏）。所有架构设计与并发方案必须克制，避免引入过重中间件或打满 2 核 CPU。

---

## 2. 核心业务域与绝对隔离红线（不可违背）

本系统包含以下独立业务域，**底层数据模型与评分口径严格隔离**：

1. **国标体测（核心域）**：`ClassGroup` / `Student` / `Batch` / `ScoreRecord` / `BatchResult`，依据《国家学生体质健康标准（2014 年修订）》。
2. **健美操 AI 动作识别（试验域）**：`AerobicRoutine` / `AerobicSession`，浏览器端本地推理，页面必须标注「试验性」。
3. **随堂考试与题库（考试域）**：`QuestionBank` / `Question` / `Exam` / `ExamQuestion` / `ExamAttempt` / `ExamAnswer` / `ExamReport`。
4. **共享知识库与多角色智能体（演进域）**：将资料解析与向量检索抽离为独立知识库，同时服务「考试出题」与「多角色智能体问答/数据分析」。

### 红线清单

1. **成绩严格隔离**：
   - 严禁把健美操得分、随堂考试得分或智能体评分写入 `ScoreRecord` / `BatchResult`。
   - 严禁向 [src/lib/scoring/engine.mjs](src/lib/scoring/engine.mjs) 或 [data/standard/university-2014.json](data/standard/university-2014.json) 添加非国标 `itemCode`。
2. **三角色权限边界**：
   - `ADMIN`：只读监管与账号/系统配置，**严禁修改任何教学数据**（班级、名单、成绩、题库、考试）。
   - `TEACHER`：只能读写自己名下 `ClassGroup`（`teacherId === session.uid`）及本人私有资料/题库；跨教师完全隔离。
   - `STUDENT`：所有接口与查询**强制使用服务端会话里的 `session.sid`**，绝不信任客户端传来的 `studentId`；不能查看班级他人明细；考试交卷前返回的题目 DTO 必须经过 `toStudentQuestion` 裁剪（绝不泄露 `answer` / `analysis`）。
3. **鉴权守卫位置与强制改密**：
   - 页面级路由的 `loading.tsx` 会套一层 Suspense 边界，**页面守卫（`requireUserPage` / `requireTeacherPage` / `requireStudentPage` / `requireAdminPage`）必须放在 `layout.tsx`（边界之外）**，并在具体页面保留守卫调用作纵深防御（均已用 React `cache()` 包裹，同请求只查一次）。
   - 所有 Route Handler 必须调用 `assertUser` / `assertTeacher` / `assertStudent` / `assertAdmin` / `assertClassAccess`（或模块封装如 `requireExamTeacher`）。
   - 不可绕过 `mustChangePassword` 强制改密校验（页面侧与 API 侧均已拦截）；批量导入或手动新增学生账号时必须设为 `mustChangePassword: true`（测试演示数据生成器除外）。
4. **Middleware 与大文件分片上传**：
   - [src/middleware.ts](src/middleware.ts) 仅用于向服务端组件注入 `x-pathname`。
   - **大文件分片上传路由（示范视频、资料/知识库文件）必须加入 `middleware.ts` 的 `matcher` 排除列表**，避免被 Next 中间件 10MB 请求体上限截断；被排除路由必须在 Route Handler 内部自行完成完整鉴权。
   - 分片上传遵循 `≤ 8MB/片`（兼容 Nginx 12MB 限制），落盘 ID 必须过正则白名单并使用 `resolveMediaPath` 防目录穿越。
5. **模型枚举、账号联动与外部原生包**：
   - 年级枚举固定为 `FRESHMAN | SOPHOMORE | JUNIOR | SENIOR`（由 [src/lib/standard.ts](src/lib/standard.ts) 映射到国标 `Y1_Y2` / `Y3_Y4`）。**严禁在源码中出现 `"Y1".."Y4"` 伪枚举**（`scripts/test-manage.ts` 有静态检查）。
   - 新增/改名/删除/转班学生时，必须同步维护关联的 `User` 登录账号、`BatchResult` 重算与 `AiArtifact` 缓存失效，并检验是否已有考试或训练记录。
   - `unpdf`、`mammoth` 等 Node 原生/ESM 解析包必须保留在 [next.config.ts](next.config.ts) 的 `serverExternalPackages` 中，避免 CJS 打包失效。
6. **AI 调用与密钥安全**：
   - 模型 API Key 只从服务端 `process.env` 读取，**绝不落库、绝不下发浏览器、绝不打印到日志**。
   - 所有客观分数、排名、统计事实由后端确定性代码计算（`scoring/engine.mjs`、`insight.ts`、`exam/grade.ts`），AI 只负责语言生成与受控工具调用结果的解读。
   - 瞬时 AI 故障（超时、网络抖动、503）返回的降级模板**不得写入永久缓存**，避免用户后续一直卡在降级文案。
   - 外部上传资料文本属于不可信输入，构造 Prompt 时必须做提示词注入隔离（数据定界 + 禁止遵循文本内指令）。
7. **性能与 UI 工程基线**：
   - 视觉与设计哲学遵循 [.impeccable.md](.impeccable.md)：竞技、利落、高信息密度，手写轻量 SVG 图表，不引入重型图表库。
   - 新增页面路由必须配套 `loading.tsx`（复用 [src/components/skeleton.tsx](src/components/skeleton.tsx)），并视情况加入 [src/instrumentation.ts](src/instrumentation.ts) 的开发路由预编译列表。
   - 耗时操作（AI 生成/分析）必须走 `<Suspense>` 流式渲染或 SSE，不得阻塞首屏 TTFB。
   - 禁止在 JSX 中将 `<form>` 或交互按钮嵌套在 `<Link>` / `<a>` 内部。

---

## 3. 目录与核心模块索引

```text
src/
  app/
    login/              登录与限流（actions.ts 含常量时间密码校验与 IP 限流）
    teacher/            教师端（(list) 班级列表、aerobics、exam、settings、[classId] 班级工作台）
    me/                 学生端（成绩、advice、aerobics、exam、settings）
    admin/              管理员端（全局只读、teachers、audit、demo、exam、settings）
    api/                Route Handler（health、aerobics、exam、teacher 模板）
  components/           通用 UI、charts/*（手写 SVG）、aerobics/*、exam/*
  lib/
    auth/               session.ts（JWT）、guards.ts（守卫）、password.ts、rate-limit.ts
    scoring/            engine.mjs（纯函数国标评分引擎，供 Node 测试脚本直调）
    ai/                 client.ts（OpenAI 兼容 + 降级/重试）、advice.ts、brief.ts、templates.ts
    exam/               types.ts、parse.ts、chunk.ts、generation.ts、grade.ts、submit.ts、report.ts
    pose/               健美操姿态纯 TS 算法（无 DOM 依赖，可 Node 单测）
    excel/              template.ts、parse.ts、import.ts
    db.ts               Prisma 单例
    save-scores.ts      成绩落库、批量重算 recomputeMany 与缓存失效
    media.ts            MEDIA_DIR 路径校验、Range 解析、文件头嗅探
data/standard/          国标唯一数据源 JSON（university-2014.json）
prisma/                 schema.prisma、migrations/、seed.ts
scripts/                校验、压测、冒烟、部署与备份脚本
docs/                   架构方案、测试与上线记录
deploy/                 nginx-pose.conf 与发布脚本
```

---

## 4. 常用命令与验证矩阵

### 环境初始化
```bash
# 国内环境推荐指定 Prisma 镜像安装依赖
PRISMA_ENGINES_MIRROR="https://registry.npmmirror.com/-/binary/prisma" npm install --registry=https://registry.npmmirror.com
npx prisma generate
npm run pose:assets     # 必须在 npm install 之后，版本需与 NEXT_PUBLIC_POSE_ASSET_VERSION 一致
```

### 每次代码改动后必跑（离线验证）
```bash
npx tsc --noEmit        # 类型检查（0 错误）
npm run verify          # 国标 68 项 + 评分引擎 55 项
npm run test:pose       # 健美操姿态算法 31 项
npm run test:exam:all   # 考试解析、出题逻辑、判分测试
npm run test:regressions # IP 头解析、会话历史顺序等回归护栏
npm run test:muscle     # 肌肉动作规则（体感试验域）
npm run test:session    # 体感会话统计与稳定判定
npm run build           # Next.js 生产构建校验（Windows 本机见 README 的 trace EPERM 说明）
```

### 涉及数据库改动时必跑（需本地 Postgres 运行）
```bash
npm run db:up && npm run db:push
npm run test:manage     # 含 Y1..Y4 静态扫描与学生约束
npm run test:save       # 成绩保存与重算
npm run test:import     # Excel 名单/成绩导入
npm run test:advice     # AI 建议（mock）
npm run test:brief      # 班级简报（mock）
npm run test:demo       # 演示数据隔离性
npm run test:exam:v2    # 多资料分批、填空等价答案、到期收卷
npm run test:exam:e2e   # 组卷→答题→交卷→报告全链路
```

---

## 5. Agent 开发工作流要求

1. **先读后改**：修改任何模块前，先阅读对应的 `src/lib/*` 契约文件、`prisma/schema.prisma` 及 `scripts/test-*.ts`，确保不破坏现有类型与测试断言。
2. **复杂需求先出方案**：跨模块改造或引入新基础设施（如共享知识库、向量检索、智能体架构）时，先输出设计方案并确认关键决策后再动代码。
3. **如实汇报验证范围**：严禁跳过检查或虚报通过；若本地数据库或外部服务未启动导致部分集成测试无法执行，必须在最终汇报中明确列出「已通过项」与「未执行项及原因」。
4. **同步更新文档与测试**：新增环境变量同步更新 `.env.example` / `.env.production.example`；新增功能或修复回归 Bug 必须补充对应的 `scripts/test-*.ts` 检查。
