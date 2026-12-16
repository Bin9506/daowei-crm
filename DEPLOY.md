# 容器版部署（NAS）

## 目录
```
daowei-crm/
├─ docker-compose.yml
├─ Dockerfile
├─ src/index.js          Worker 后端（业务逻辑原样）
├─ adapter/              D1 适配层 + 静态资源 + 初始化
├─ public/               前端单页（原样）
├─ schema.sql            表结构（原样）
├─ data/crm.db           ← 卷：主数据库
└─ backups/crm-*.db      ← 卷：每日备份，保留 30 份
```

## 首次启动
```bash
cd /volume1/homes/15532001027/apps/daowei-crm
/usr/local/bin/docker-compose up -d --build
/usr/local/bin/docker-compose ps          # 应为 healthy
```

## 更新代码
```bash
/usr/local/bin/docker-compose up -d --build
```

## 看日志
```bash
/usr/local/bin/docker-compose logs -f --tail=100 crm
```

## 备份与恢复
备份每天 03:15 自动写 `/backups/crm-<时间>.db`。
恢复：停容器 → 用备份文件覆盖 `data/crm.db`（同时删掉 `crm.db-wal`、`crm.db-shm`）→ 起容器。

## 数据库直查
```bash
/usr/local/bin/docker exec -it daowei-crm node -e \
  "const D=require('better-sqlite3');const db=new D('/data/crm.db',{readonly:true});console.log(db.prepare('SELECT COUNT(*) c FROM customers').get())"
```
