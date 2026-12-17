# 部署说明（道未 Keflow V2）

## 环境
- Node ≥ 22.5（内置 node:sqlite），Docker 镜像用 node:24-bookworm-slim
- 数据目录 `DATA_DIR`（默认 ./data），备份目录 `BACKUP_DIR`（默认 ./backups），端口 8787
- 启动时自动执行 `migrations/NNN_*.sql` 中未跑过的迁移（按 `PRAGMA user_version`），可重复执行

## 本机 Docker（当前实际方式）
```powershell
cd C:\Users\Robin\home\keflow-v2          # 或当前发布分支的 worktree
docker compose up -d --build                 # 镜像 keflow:latest，容器 keflow，端口 8787
curl http://127.0.0.1:8787/api/health        # {"ok":true,...}
```
- `docker-compose.override.yml`（本地文件，不提交）把数据卷指到线上数据目录 `C:/Users/Robin/home/keflow/data` 与 `backups`，代码目录换分支不影响数据。
- 容器启动后用初始账号登录一次并改密码；正式环境禁止用 seed 数据。

## 更新版本
1. `git fetch` 并切到目标分支 / 提交；确认 `node scripts/smoke_*.mjs` 全过（CI 已跑 20 个冒烟 + 浏览器全流程）。
2. 备份：管理页「数据备份」手动备份，或停容器后复制 `data/crm.db`（WAL 模式请先停容器再复制）。
3. `docker compose up -d --build`，看日志出现 `[migrate] ...` 与 `[crm] listening`，再打开页面核对登录、客户列表、统计。
4. 回滚见 `ROLLBACK.md`。

## Cloudflare Workers + D1（可选）
- `wrangler.toml` 填 database_id；迁移手动执行 `wrangler d1 execute <db> --remote --file=migrations/NNN_xxx.sql`
- 定时任务在 wrangler.toml（池子流转、回收站清理、备份）；Node 版另有 03:15 文件级备份与每小时逾期扫描。

## 不要做
- 不要在容器运行时用宿主机工具直接打开 `data/crm.db`（会留下 -wal/-shm 导致容器启动崩溃）；要备份先停容器或在容器内做。
- 不要把 `data/`、`backups/`、`初始账号.txt`、任何密码提交进仓库。
