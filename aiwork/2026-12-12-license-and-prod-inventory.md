# AI 工作报告：MIT 许可证与生产服务器初步核查

- **日期**：2026-12-12
- **执行者**：TRAE 主 Agent
- **分支**：`main`
- **关联版本**：v0.6.0 文档维护
- **工作类型**：许可证、文档、运维只读核查
- **结论**：MIT 与本地文档已完成；生产 SSH 登录受阻，未修改服务器

## 1. 实际改动

- 新增 `LICENSE`：MIT License，版权署名 `ChadBi`，年份 2026。
- `package.json` / `package-lock.json` 增加 MIT、作者、仓库、主页和 issue 元数据。
- README 许可证徽章链接到 LICENSE；明确 MIT 仅覆盖项目自有代码，不覆盖第三方模型、素材、依赖和 `ref/` 参考材料。
- `.gitignore` 忽略 Office/WPS `~$*` 锁文件与临时文件。
- `docs/部署说明.md` 顶部增加当前生产环境核查声明，旧华为云记录保留为历史。
- `roadmap.json` 新增/更新 `aliyun-ssh-inventory`、`prod-backup-remote`；Excel 待文件解除占用后重新生成。
- `export-roadmap.ts` 对 Excel/WPS 占用导致的 EBUSY/EPERM 给出关闭文件提示。

## 2. 服务器事实与判断

用户确认“阿里云 8G”即当前生产机。

已验证：

- `tice.chaina1.com` 当前 A 记录为 `106.14.53.83`；
- `https://tice.chaina1.com/api/health` 返回 `ok=true`、`db=true`、延迟约 2ms；
- 本机以 root 使用 `id_ed25519`、`huawei`、`jnu_jump_ed25519`、`pra26_key`、`InstanceKey.txt`
  登录 `106.14.53.83` 均为 `Permission denied (publickey)`；
- `47.100.165.40` 可登录，但主机约 4G 内存、2 核、根分区 40G 已用 94%，运行其他项目，
  不存在 `/opt/fitness-class`，因此没有对其做任何修改；
- 历史部署文档中的 `123.60.101.165`（华为云）SSH 当前连接超时，视为旧环境记录。

未验证：`106.14.53.83` 的真实内存/CPU/架构/磁盘、Docker 容器、部署目录、当前运行版本、
环境变量、迁移状态、备份与 cron。不能把用户所述 8G 当作已探测事实。

## 3. 下一步所需最小信息

任选其一：

1. 提供可登录 `106.14.53.83` 的 SSH 别名、用户和私钥路径；
2. 在阿里云控制台把本机公钥加入合适用户的 `authorized_keys`：
   `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBdjdHhsTYfc5u0UZ4AcOEZTQts9l4ko+3TB/TsU3lqJ aipei_aliyun`；
3. 由用户执行只读命令并回传：`hostname`、`uname -m`、`free -h`、`nproc`、`df -h /`、
   `docker ps`、`ls -la /opt/fitness-class`、`git -C /opt/fitness-class rev-parse HEAD`。

恢复 SSH 前不发布 v0.6.0、不修改生产权限/环境变量、不配置备份。

## 4. 验证与提交

- `npm install --package-lock-only --ignore-scripts`：成功同步锁文件元数据。
- `npm run roadmap`：用户关闭 WPS 后成功，12 个版本、42 个事项；Excel 三个工作表可读，连续两次导出哈希一致。
- `npx tsc --noEmit`：通过；本次只有计划导出脚本的错误提示变化，无业务代码变化。
- 未执行业务测试：本次没有业务逻辑变化。
- MIT 提交 `baf6e0c` 已推送 `origin/main`。
- 服务器核查与计划文档提交：收尾时填写。
- 用户明确选择“稍后再操作服务器”，本次不部署 v0.6.0、不配置生产备份。
