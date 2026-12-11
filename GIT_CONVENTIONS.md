# Git 协作与提交规范（fitness-class）

> 适用仓库：高校体测管理系统（`fitness-class`）  
> 目标：保持 `main` 分支随时可构建、可部署，让每次改动粒度清晰、可追溯、可回滚。

---

## 1. 分支管理

| 分支类型 | 命名格式 | 说明 |
| --- | --- | --- |
| 主干分支 | `main` | 唯一长期分支，始终保持可构建与测试通过；**禁止 `git push --force`** |
| 新功能 | `feat/<topic>` | 如 `feat/kb-vector-search`、`feat/agent-tools` |
| 缺陷修复 | `fix/<topic>` | 如 `fix/student-account-sync` |
| 性能优化 | `perf/<topic>` | 如 `perf/batch-score-recompute` |
| 重构 | `refactor/<topic>` | 无功能变化的内部结构整理 |
| 文档 | `docs/<topic>` | 方案、运维文档、规范更新 |
| 工程配置 | `chore/<topic>` | 依赖更新、构建脚本、CI/部署调整 |

**工作流约定**：
1. 开发新需求或复杂修复前，从最新 `main` 切出短生命周期特性分支，完成后合并回 `main` 并清理已合并分支。
2. 合并前必须同步 `main` 并通过离线测试与类型检查。
3. 远程仓库：`origin = git@github.com:ChadBi/fitness-class.git`（公开仓库）。完成阶段性工作后及时推送 `main`、特性分支与 Tag，严禁代码历史长期只留在单机；不得把学生数据、备份或密钥推送到公开仓库。

---

## 2. 提交信息规范（Conventional Commits）

### 格式
```text
<type>(<scope>): <简短描述（建议不超过 50 字，动词开头）>

[可选正文：说明「为什么改」、关键取舍或影响范围]

[可选脚注：BREAKING CHANGE: <不兼容变更说明>]
```

### 允许的 `type`
| `type` | 含义 |
| --- | --- |
| `feat` | 新增业务功能或模块 |
| `fix` | 修复 Bug 或逻辑缺陷 |
| `perf` | 性能优化（查询、缓存、渲染、并发） |
| `refactor` | 重构（既非修 Bug 也非加功能） |
| `docs` | 文档、设计方案、注释或规范调整 |
| `test` | 新增或修正测试脚本 |
| `build` | Dockerfile、Compose、依赖或构建配置变更 |
| `chore` | 杂项维护（脚本、gitignore、清理等） |
| `revert` | 回滚既有提交（需在正文写明被回滚的 commit hash） |

### 推荐的 `scope`
- 业务域：`score`（评分/录分）、`manage`（班级/名单/批次）、`import`（导入）、`export`（导出）、`ai`（AI 建议/简报）、`aerobics`（健美操）、`exam`（考试/题库）、`kb`（共享知识库）、`agent`（多角色智能体）
- 基础层：`auth`（登录/守卫/限流）、`ui`（组件/样式/骨架屏）、`db`（schema/迁移）、`deploy`（部署/备份/Nginx）

### 提交示例
```text
# 推荐
feat(kb): 独立知识库模块并支持 PDF/DOCX/XLSX 分片解析
fix(manage): 创建和删除学生时同步维护关联登录账号
perf(exam): 交卷仅批量 flush 脏答案并原子抢占判分状态
docs(deploy): 补充考试系统 v2 上线记录与回滚步骤

# 不推荐
update code
fix bug
一次提交同时混入几万行大改 + 无关截图 + 依赖锁文件大改动
```

### 原子化提交原则
- **拆分合理**：数据库 Schema 迁移（`prisma/schema.prisma` + `prisma/migrations/`）、核心业务逻辑、与本次无关的文档/脚本清理应分拆提交。
- **单次改动可控**：避免积累数周后一次性大快照提交；每个独立可验证的小里程碑即可提交一次。

---

## 3. 标签（Tag）与发布规范

延续本仓库现有 Tag 习惯：
1. **高风险改造前打锚点**：如 `pre-ui-redesign`、`pre-kb-migration`。
2. **线上发布打里程碑/日期标签**：如 `aero-v2`、`exam-v2`、`v2026.11.25`。
3. 上线完成后同步推送标签：`git push origin --tags`。

---

## 4. 禁止入库文件清单

以下文件绝对禁止提交到 Git（提交前用 `git status` 检查）：

| 类别 | 禁止入库内容 | 说明 |
| --- | --- | --- |
| 密钥与环境 | `.env`、`.env.production`、`.smoke.env` | 仅可提交占位模板 `.env.example` / `.env.production.example` |
| 大体积资源 | `public/pose/`（约 48MB）、`public/anatomy/`（约 35MB）、`media/` | 由资源脚本生成或线上卷挂载 |
| 备份文件 | `backups/`、`*.sql`、`*.sql.gz*`、`*.dump`、数据库/媒体归档 | 含真实学生数据、库快照或内部资料；源码发布包也不得混入 |
| AI 临时记录 | `.workbuddy-ai/memory/`、本地 Agent 会话/缓存 | `aiwork/` 中经整理的正式工作报告应当提交 |
| 构建与依赖 | `node_modules/`、`.next/`、`tsconfig.tsbuildinfo` | 本地与镜像现场生成 |
| 临时调试产物 | `*.log`、`.shots/`、`.tmp-cam/`、`scripts/.visual-*.png`、`scripts/.login-*.png` | 自动化验证产物 |

---

## 5. 提交前与上线前检查清单

### 代码提交前
1. `npx tsc --noEmit`（零类型错误）
2. `npm run lint`（零 error；历史 warning 可记录后逐步清理）
3. `npm run test:unit`（统一离线测试入口，数量以实际输出为准）
4. 涉及数据库查询或写入：起库后跑 `npm run test:db`、`npm run test:schema`
5. 生产构建确认：`npm run build`；发布候选版本直接执行 `npm run test:release`
6. 按 `aiwork/README.md` 完成本次 AI 工作报告，并将未处理事项写入版本计划

### 含 Schema 变更时
- 必须通过 `npx prisma migrate dev` 生成可重放的 SQL 迁移文件，禁止只改 `schema.prisma` 不生成迁移。
- 迁移遵循前向兼容原则（新增列可空或带默认值），并在 `docs/` 记录变更与回滚步骤。
- 若 diff 出现 `DROP INDEX "KbChunk_embedding_hnsw_idx"`，必须删除该语句；该 HNSW 索引由定制 SQL 维护。提交前运行 `npm run test:schema`。

---

## 6. Windows 开发环境换行符约定

- 仓库中的 Shell 脚本（`scripts/*.sh`、`deploy/*.sh`）与 `Dockerfile` 运行在 Linux 容器/服务器上，**必须保持 LF 换行**，否则容器执行会报 `\r` 语法错误。
- 建议在本地执行 `git config core.autocrlf input`（或在编辑器中将 `.sh` 固定为 LF）。
