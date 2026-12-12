<div align="center">

# 高校体测管理系统

**让体测成绩、课堂评价与 AI 训练建议，在同一套清晰的工作流里发生。**

面向高校体育教师的多班级体测工作台，覆盖成绩录入、统计分析、Excel 导入导出、随堂考试、
知识库与智能体，以及浏览器本地推理的健美操 / 肌肉动作试验。

[![CI](https://github.com/ChadBi/fitness-class/actions/workflows/ci.yml/badge.svg)](https://github.com/ChadBi/fitness-class/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-v0.6.0-17324d)](CHANGELOG.md)
[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-336791)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[快速开始](#快速开始) · [功能一览](#功能一览) · [版本计划](#版本计划) · [开发规范](#开发与验证) · [部署运维](docs/部署说明.md)

</div>

> **当前版本：v0.6.0（已发布，生产部署待核验）**。核心体测、考试和知识库链路已具备实际使用基础；
> 体感与 3D 功能属于**试验域**，真机阈值、设备兼容性和课堂稳定性仍在待验证清单中。

---

## 为什么做这个项目

体测工作真正耗时的往往不是一个分数，而是名单、批次、录入、复核、统计、上报和训练建议之间的反复切换。
这个项目把这些环节放进同一个角色明确的工作台，同时坚持三条原则：

- **成绩口径不能混**：国标成绩、健美操训练分、肌肉游戏分、考试成绩分别存储，互不写入国标成绩表；
- **能确定性计算的，不交给 AI**：评分、排名、达标率、判分由代码完成，AI 负责解释、生成和检索；
- **视频尽量不出浏览器**：姿态推理在本地完成，服务器不接收训练摄像头视频与原始关键点。

## 功能一览

### 体测核心

- 管理员、教师、学生三角色；管理员拥有跨班级、跨教师的最高数据管理权限，教师限本人班级，学生仅限本人；
- 班级、名单、批次、转班、免测与账号联动，关键修改写入审计日志；
- 键盘优先的成绩录入、实时算分、自动保存、历史批次切换；
- 等级分布、体质雷达、薄弱项、重点关注、多班对比、批次趋势与打印成绩单；
- Excel 名单 / 成绩导入、错误行报告、通用宽表数据导出；
- AI 学生训练建议、班级体质简报，失败时自动降级为内置模板。

### 随堂考试

- PDF / DOCX / XLSX / CSV / TXT / MD 资料解析与共享知识库；
- AI 分批出题、教师审核、题库复用、发布时冻结题目快照；
- 四类客观题、实名作答、逐题自动保存、到期收卷、幂等交卷和服务端判分；
- 成绩分布、逐题正确率、薄弱知识点与 AI 报告。

### 知识库与智能体

- 文档切片、pgvector 向量 + 关键词混合检索、来源引用；
- 公共库、教师私有库和班级授权；
- 学生 / 教师 / 管理员三套受控工具，SSE 流式对话与会话持久化；
- 提示词注入隔离、密钥仅服务端读取、客观数据通过受控工具获取。

### 健美操与肌肉动作试验

- MediaPipe 33 点姿态检测、套路录制、10Hz/30Hz 模板、DTW 时序评分；
- 真人示范视频、骨架 / 真人 / 叠加视图、预习、镜像与分段训练；
- BodyParts3D 3D 解剖模型、目标肌肉高亮、4 个基础动作规则；
- 课堂大屏、全屏、提示音、计时与轮次统计。

> 试验分仅用于训练与课堂互动，**不作为国标体测成绩或课程考核依据**，除非未来启用独立的教师复核流程。

## 技术栈

| 层 | 选型 |
| --- | --- |
| Web | Next.js 15 App Router、React 19、TypeScript、Tailwind CSS |
| 数据 | Prisma 6、PostgreSQL 16、pgvector |
| AI | OpenAI 兼容协议（DeepSeek / 向量模型可配置） |
| 姿态与 3D | MediaPipe Tasks Vision、Three.js、手写 SVG / Canvas |
| 部署 | Docker Compose、Nginx、 standalone 构建，兼容 amd64 / arm64 |
| 工程 | ESLint、GitHub Actions、`tsx` 测试脚本、ExcelJS 计划导出 |

## 快速开始

### 环境要求

- Node.js 22+、npm；
- Docker 与 Docker Compose（用于 PostgreSQL/pgvector）；
- Git。

### 1. 安装依赖与环境变量

```bash
cp .env.example .env
npm install
npx prisma generate
```

至少修改 `.env` 中的 `AUTH_SECRET`。AI 与向量模型密钥可以留空，系统会降级为模板或关键词检索。

### 2. 准备可选的本地大模型资产

```bash
# 健美操姿态 wasm / 模型，约 48MB
npm run pose:assets

# 3D 解剖模型，约 35MB gzip；不使用解剖页可跳过
npm run anatomy:assets
```

资产不进入 Git。资源版本必须与 `.env` 的 `NEXT_PUBLIC_POSE_ASSET_VERSION` 一致；
下载与镜像说明见 [README 历史恢复指南](docs/开发环境恢复.md)。

### 3. 初始化数据库

```bash
npm run db:up
npm run db:push       # 实际执行 prisma migrate deploy，不删除 HNSW 索引
npm run db:seed       # 注意：会清空并重建演示数据，仅用于本地/隔离环境
```

### 4. 启动

```bash
npm run dev
```

打开 <http://localhost:3000>。

本地演示账号：

| 角色 | 账号 | 密码 |
| --- | --- | --- |
| 管理员 | `13800000000` | `jndx123456` |
| 教师 | `13900000001` | `jndx123456` |
| 学生 | `2023010001` | `010001` |

这些密码只用于本地演示。生产部署必须修改初始密码并使用独立强密钥。

## 验证

```bash
npx tsc --noEmit
npm run lint
npm run test:unit
npm run build
```

有数据库时：

```bash
npm run test:db
npm run test:schema
```

发布候选版本：

```bash
npm run test:release
```

测试数量以命令实际输出为准。真实摄像头、3D 低配性能、手机兼容性、生产 AI 与备份异地恢复
不属于纯自动化测试的已通过范围，详见版本计划的“待安排”事项。

## 版本计划

长期维护三种视图：

- [结构化数据源](docs/project/roadmap.json)：唯一事实来源，适合 AI 与脚本读取；
- [版本计划 Excel](docs/project/版本计划.xlsx)：按版本、状态、优先级和领域筛选；
- [在线 Markdown 视图](docs/ROADMAP.md)：直接在 GitHub 阅读。

```bash
npm run roadmap
```

历史版本从 v0.1.0 追溯至 v0.5.0；当前交付 v0.6.0，后续 planned 与 backlog 分开管理。
真实课堂试点、设备矩阵、依赖安全治理和生产备份确认等均已明确列入计划，不会被误写成已完成。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [AGENT.md](AGENT.md) | 权威工程约束、权限红线、迁移与验证要求 |
| [GIT_CONVENTIONS.md](GIT_CONVENTIONS.md) | 分支、提交、标签、公开仓库与禁止入库文件 |
| [CHANGELOG.md](CHANGELOG.md) | 版本沿革与重要变更 |
| [开发环境恢复](docs/开发环境恢复.md) | 模型资产、Windows 构建问题、常用脚本与性能笔记 |
| [部署说明](docs/部署说明.md) | 生产环境、Nginx、发布与历史上线记录 |
| [备份与恢复](docs/备份与恢复.md) | 加密备份、异地副本、临时库演练和正式恢复 |
| [AI 工作报告](aiwork/README.md) | 每次任务的改动、证据与未完成事项 |
| [考试系统方案](docs/考试与练习系统接入方案.md) | 考试域产品与技术设计 |
| [健美操 AI 识别](docs/健美操AI识别.md) | 姿态链路、评分口径与资源部署 |
| [肌肉动作方案](docs/肌肉动作体感识别融入方案.md) | 动作规则、3D 资产与课堂路线 |
| [分数计算规则](docs/分数计算规则.md) | 国标评分口径与数据来源 |

## 开发与验证

- 从最新 `main` 创建 `feat/*`、`fix/*`、`chore/*` 等短生命周期分支；
- 遵循 Conventional Commits，保持 Schema、业务、测试和文档的原子化；
- 新路由提供 `loading.tsx`，Route Handler / Server Action 必须显式鉴权；
- 不把考试、健美操或智能体分数写入 `ScoreRecord` / `BatchResult`；
- 新增环境变量同步到 `.env.example` 与 `.env.production.example`；
- 每次完成工作按 [aiwork 模板](aiwork/REPORT_TEMPLATE.md) 写报告；
- 不提交 `.env`、真实备份、学生数据、媒体、模型和截图。

远程仓库：<https://github.com/ChadBi/fitness-class>

## 数据与资产说明

- 国标评分依据《国家学生体质健康标准（2014 年修订）》大学部分，原始表格归档于 `ref/jndx/`；
- 3D 资产来自 BodyParts3D 4.0（CC BY 4.0），浏览器打包资产来自 `ashemag/human-atlas`（MIT），
  署名与来源见 [解剖模型资产试用](docs/解剖模型资产试用.md)；
- 本项目**自有代码**采用 [MIT License](LICENSE)，版权署名 `ChadBi`；
- MIT 不覆盖第三方依赖、BodyParts3D / human-atlas 等外部模型与素材，也不覆盖 `ref/` 中的参考表格、
  学校标识、字体、图片及其他权利主体的材料。再分发前请分别保留其许可证、署名和使用限制；
- 若后续补充独立设计素材或品牌资产，可在 NOTICE 中单独约定，避免与代码许可证混为一谈。

## 当前明确未做

- 教育部固定上报模板导出：因可靠模板难以获取而取消，由通用数据导出替代；
- 把体感 / 考试 / 智能体成绩并入国标体测总分；
- 未经真实设备验证的动作准确率承诺；
- 重型图表库和服务端视频推理；现有姿态链路优先利用浏览器端算力。
