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
2. **三角色权限边界（2026-12-12 起）**：
   - `ADMIN`：**超级管理员**，拥有账号、系统配置和全部教学数据的最高管理权限，可跨教师、跨班级查看和修改班级、名单、成绩、题库、考试、知识库与健美操资源；所有写操作仍必须走既有校验并记录审计。管理员的 AI 工具目前仍为只读，**不代表 AI 可以自动改分或执行写操作**。
   - `TEACHER`：只能读写自己名下 `ClassGroup`（`teacherId === session.uid`）及本人私有资料/题库；跨教师隔离。共享健美操套路所有登录角色可查看，普通教师只能停用/管理**本人录制**的套路与视频，管理员不限。
   - `STUDENT`：所有接口与查询**强制使用服务端会话里的 `session.sid`**，绝不信任客户端传来的 `studentId`；不能查看班级他人明细；考试交卷前返回的题目 DTO 必须经过 `toStudentQuestion` 裁剪（绝不泄露 `answer` / `analysis`）。
3. **鉴权守卫位置与强制改密**：
   - 页面级路由的 `loading.tsx` 会套一层 Suspense 边界，**页面守卫（`requireUserPage` / `requireTeacherPage` / `requireStudentPage` / `requireAdminPage`）必须放在 `layout.tsx`（边界之外）**，并在具体页面保留守卫调用作纵深防御（均已用 React `cache()` 包裹，同请求只查一次）。
   - 所有 Route Handler 必须调用 `assertUser` / `assertTeacher` / `assertStudent` / `assertAdmin` / `assertClassAccess`（或模块封装如 `requireExamTeacher`）。
   - 不可绕过 `mustChangePassword` 强制改密校验（页面侧与 API 侧均已拦截）；批量导入或手动新增学生账号时必须设为 `mustChangePassword: true`（测试演示数据生成器除外）。
4. **Middleware 与大文件分片上传**：
   - [src/middleware.ts](src/middleware.ts) 仅用于向服务端组件注入 `x-pathname`。
   - **大文件分片上传路由（示范视频、资料/知识库文件）必须加入 `middleware.ts` 的 `matcher` 排除列表**，避免被 Next 中间件 10MB 请求体上限截断；被排除路由必须在 Route Handler 内部自行完成完整鉴权。
   - 分片上传遵循 `≤ 8MB/片`（兼容 Nginx 12MB 限制），落盘 ID 必须过正则白名单并使用 `resolveMediaPath` 防目录穿越。
5. **数据库迁移与 pgvector 索引**：
   - 默认使用 `npm run db:push`（实际执行 `prisma migrate deploy`）应用可重放迁移；`db:push:schema-only` 仅用于一次性本地试验，**禁止在已有数据的共享/生产库直接执行 `prisma db push`**。
   - `KbChunk_embedding_hnsw_idx` 是迁移 SQL 手工维护的 pgvector HNSW 索引，Prisma PSL 无法表达。`prisma migrate diff` 会预期输出 `DROP INDEX`，生成新迁移时必须删除这一条，不得接受；用 `npm run test:schema` 做已知差异豁免、其他漂移阻断和在线索引存在性检查。
6. **模型枚举、账号联动与外部原生包**：
   - 年级枚举固定为 `FRESHMAN | SOPHOMORE | JUNIOR | SENIOR`（由 [src/lib/standard.ts](src/lib/standard.ts) 映射到国标 `Y1_Y2` / `Y3_Y4`）。**严禁在源码中出现 `"Y1".."Y4"` 伪枚举**（`scripts/test-manage.ts` 有静态检查）。
   - 新增/改名/删除/转班学生时，必须同步维护关联的 `User` 登录账号、`BatchResult` 重算与 `AiArtifact` 缓存失效，并检验是否已有考试或训练记录。
   - `unpdf`、`mammoth` 等 Node 原生/ESM 解析包必须保留在 [next.config.ts](next.config.ts) 的 `serverExternalPackages` 中，避免 CJS 打包失效。
7. **AI 调用与密钥安全**：
   - 模型 API Key 只从服务端 `process.env` 读取，**绝不落库、绝不下发浏览器、绝不打印到日志**。
   - 所有客观分数、排名、统计事实由后端确定性代码计算（`scoring/engine.mjs`、`insight.ts`、`exam/grade.ts`），AI 只负责语言生成与受控工具调用结果的解读。
   - 瞬时 AI 故障（超时、网络抖动、503）返回的降级模板**不得写入永久缓存**，避免用户后续一直卡在降级文案。
   - 外部上传资料文本属于不可信输入，构造 Prompt 时必须做提示词注入隔离（数据定界 + 禁止遵循文本内指令）。
8. **性能与 UI 工程基线**：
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
    admin/              管理员端（全校总览、teachers、audit、demo、exam、kb、settings；可进入 /teacher 教学工作台）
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

### 提交前必跑

```bash
npx tsc --noEmit        # 类型检查（0 错误）
npm run lint            # ESLint；当前历史警告不阻断，新增 error 必须修复
npm run test:unit       # 国标/评分/姿态/考试/KB/Agent/回归/解剖/肌肉/媒体纯函数
npm run build           # 生产构建（Windows 见 README 的 trace EPERM 说明）
```

涉及数据库、权限、成绩、考试或数据迁移时，还必须在 PostgreSQL/pgvector 运行时执行：

```bash
npm run db:up && npm run db:push
npm run test:db         # 权限、名单、保存、导入、AI 降级、演示隔离、考试 v2/e2e
npm run test:schema     # 检查 HNSW 预期差异、其他漂移和在线索引
```

发布候选版本执行 `npm run test:release`。测试项数量以命令实际输出为准，不再手工维护总数。
真实摄像头、浏览器兼容性、3D 性能、生产 AI 与备份异地复制不能由上述命令替代，
统一记录在 `docs/project/roadmap.json` 的待安排事项和本次 `aiwork/` 报告中。

---

## 5. Agent 开发工作流要求

1. **先读后改**：修改任何模块前，先阅读对应的 `src/lib/*` 契约文件、`prisma/schema.prisma` 及 `scripts/test-*.ts`，确保不破坏现有类型与测试断言。
2. **复杂需求先出方案**：跨模块改造或引入新基础设施（如共享知识库、向量检索、智能体架构）时，先输出设计方案并确认关键决策后再动代码。
3. **如实汇报验证范围**：严禁跳过检查或虚报通过；若本地数据库或外部服务未启动导致部分集成测试无法执行，必须在最终汇报中明确列出「已通过项」与「未执行项及原因」。
4. **同步更新文档与测试**：新增环境变量同步更新 `.env.example` / `.env.production.example`；新增功能或修复回归 Bug 必须补充对应的 `scripts/test-*.ts` 检查。
5. **版本计划单一数据源**：版本与待办维护在 [docs/project/roadmap.json](docs/project/roadmap.json)，运行 `npm run roadmap` 生成 Excel 与 `docs/ROADMAP.md`。不要在 README、CHANGELOG、ROADMAP 中分别维护互相冲突的任务状态；版本发布时更新 CHANGELOG 与 `package.json`。
6. **每次完成工作必须写 AI 报告**：按 [aiwork/README.md](aiwork/README.md) 复制模板，在 `aiwork/YYYY-MM-DD-<task>.md` 记录实际改动、验证证据、未执行项、数据库/权限/环境变化和后续事项。报告随代码提交；同一任务的后续修复更新原报告。
7. **工作区与提交边界**：提交前检查 `git status`，不得提交 `.env`、真实备份、学生数据、媒体、模型、截图、日志和临时调试文件。用户明确要求提交/发布时按 `GIT_CONVENTIONS.md` 原子化提交；不得自行 `push --force`、重置或清理用户未确认的改动。
