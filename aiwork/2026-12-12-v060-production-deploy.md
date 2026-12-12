# AI 工作报告：v0.6.0 生产发布与备份加固

- **日期**：2026-12-12
- **执行者**：TRAE 主 Agent
- **生产机**：阿里云 `106.14.53.83`（Ubuntu 24.04.5、x86_64、2 核、7.4 GiB、40G）
- **版本**：v0.6.0，源码基线 `ebd58c0`（含 `.gitattributes`；运行代码与 v0.6.0 标签一致）
- **结论**：发布成功，健康检查和生产 HTTP 权限冒烟通过；异地备份、真实浏览器/摄像头验收待办

## 1. 服务器核查

用户提供 PEM 后，仅修改附件私钥的 Windows NTFS 权限为当前用户只读，未输出或复制私钥到项目。
确认：

- `/opt/fitness-class` 是旧发布目录，不是 Git 工作区；生产原版本约为 v0.5.0（package 0.1.0，guards 仍是 ADMIN 只读）；
- app/db 容器均健康，应用绑定 `127.0.0.1:3100`，nginx 对外；
- PostgreSQL 有 8 个已完成迁移，无待执行迁移；
- 数据卷 `fitness-class-pgdata`、媒体卷 `fitness-class-media`；
- root crontab 为空，但 `/etc/cron.d/fitness-backup` 每日 03:00 调用旧备份脚本；
- 旧脚本不读取 `BACKUP_ENC_PASSPHRASE`，生产保留 11 份明文 SQL dump，备份目录 755、文件 644；
- 未配置异地备份、rclone 或健康告警。

## 2. 备份安全与恢复验证

1. 为 `fitness-20261212-030001.sql.gz` 补算 SHA-256，恢复到临时库成功：
   `User=224`、`ClassGroup=7`、`Student=220`、`ScoreRecord=3521`、`BatchResult=440`、`ExamAttempt=1`。
2. 安装新版 `backup.sh` / `restore-backup.sh`，统一 LF，权限 700。
3. 在服务器生成独立 `BACKUP_ENC_PASSPHRASE` 并追加到 `.env.production`（权限 600），未读取/输出其值。
4. `backups/` 改为 700，历史文件改为 600；按用户选择暂时保留 11 份历史明文 dump。
5. 手动执行新备份：`fitness-20261212-112127.sql.gz.enc`，AES-256 + SHA-256，权限 600。
6. 从该加密包再次恢复到临时库，关键表计数一致，临时库自动删除。
7. `/etc/cron.d/fitness-backup` 无需修改；新脚本自行读取 `.env.production`，下一次运行应生成加密备份。

**遗留**：加密口令只在服务器环境文件中，管理员必须另存密码管理器；未配置异地副本/告警；未做媒体卷恢复。

## 3. 发布步骤

- 旧镜像标记 `fitness-class-app:pre-v060-20261212`（`ff4e0f6ae6ba`）；
- 旧目录源码/公共资产快照：`/opt/fitness-class/backups/pre-v060-source-20261212.tar.gz`（125MB，600）；
- 新发布目录：`/opt/fitness-releases/v060-20261212`；
- 上传 `git archive` 源码（7.4MB）与本地解剖资产（33MB），复用服务器已有 `public/pose`（48MB）；
- 复制 `.env.production` 到发布目录（600），未改变数据库/AI/鉴权配置；
- `docker compose build app migrate` 成功；
- `prisma migrate status` 显示最新，`migrate deploy` 无新迁移；
- `up -d --no-deps --force-recreate app` 完成切换；数据库容器未重启；
- 新镜像 `sha256:ce6d67c508f8...`，容器状态 healthy；公网 `/api/health` 返回 `ok=true`、`db=true`。

## 4. 发布后验证

- `https://tice.chaina1.com/login`：200；
- `/teacher/anatomy-demo` 未登录：307 到登录页（正确）；
- `/anatomy/atlas.json`：200，约 1.34MB；`/anatomy/body-0.bin.gz`：200；
- 生产容器内确认 `public/anatomy` 约 32.7MB，备份口令未注入应用容器；
- 使用一次性 migrator 容器连接生产 DB，运行真实 HTTP RBAC 冒烟：**13/13 通过**；
  覆盖管理员跨班、教师隔离、学生拦截、题库、知识库授权、成绩导出和健美操删除；
- 临时 `http-*` 用户清理后为 0，无 `fitness_verify_*` 残留数据库；
- 正式数据计数保持：User=224、ClassGroup=7、Student=220、ScoreRecord=3521、BatchResult=440；
- 应用日志自发布以来未发现 Error/Prisma/TypeError；
- 磁盘从发布前 42% 升至约 56%（17G 可用），保留回滚镜像，未做激进清理。

## 5. 代码补充

- 新增 `.gitattributes`：`.sh` 固定 LF，避免 Windows 上传后 `$'\r'` 错误；
- `smoke-rbac-http.ts` 支持 `BASE_URL` 直连应用容器及可选 Host 头，便于生产一次性网络内验证；
- 以上需提交并推送。服务器上的脚本副本仅用于本次验证，正式源码以 GitHub 为准。

## 6. 未验证与下一步

1. 尚未使用真实浏览器登录后点击管理员班级/题库/知识库/3D 页面，也未做摄像头、手机和大屏实测；
2. 尚未验证生产知识库上传→检索→智能体引用闭环；
3. 尚未配置异地备份与失败告警，未做媒体卷恢复；
4. 请管理员立即将 `BACKUP_ENC_PASSPHRASE` 从服务器安全保存到密码管理器；
5. 若需回滚，优先恢复旧镜像并重建 app；本次无数据库迁移，但回滚前仍应保留当前备份。

## 7. 提交信息

- `.gitattributes` 已在 `ebd58c0` 推送；
- HTTP 冒烟增强与文档/计划更新：提交后补充 hash；
- 未创建新标签；v0.6.0 标签仍指向原代码版本，本次仅测试工具和文档增量。
