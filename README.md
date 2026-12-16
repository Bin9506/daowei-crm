# 道未家居 · 客户全流程 · Cloudflare 版（方案 B）

> 容器版（Docker / docker-compose，Node + SQLite）：见 [DEPLOY.md](DEPLOY.md)。

## 线上地址（2026-12-14 已部署）

- 网址：https://crm.robin95.qzz.io
- Cloudflare 账号：cubinwu@gmail.com（Account ID 7a580388e9449dc433e33d309f6dc13a）
- Worker：`store-crm`　版本 012cd3b3　cron `10 1 * * *`（北京 09:10）
- D1：`store-crm-cubin`（`1e91e55e-9d57-4dfb-b2ea-e68704d49452`）已灌 schema + seed（15 客户 / 561,100 元 / 5 账号）
- **R2 未启用** → 照片上传接口返回 501，页面会提示「照片功能还没开启」。启用后把 `wrangler.toml` 里 `[[r2_buckets]]` 三行取消注释再 `npx wrangler deploy` 一次即可。
- 线上验收：`python scripts/verify_runtime.py https://crm.robin95.qzz.io` → **28 通过 / 0 失败**（照片项跳过）


## 目录结构

```
crm-worker/
├─ wrangler.toml        部署配置（D1 + R2 + 定时任务 + 静态资源）
├─ schema.sql           9 张表 + 索引 + 默认设置
├─ seed.sql             从 01_客户流转_导入包.xlsx 自动生成（15/32/7/13/3）
├─ accounts.txt         初始账号明文（部署后请立即让员工改密）
├─ verify_local.py      上云前本地验证（14 项断言全过才准部署）
├─ demo.html            离线演示（假数据，不用登录、不联网）
├─ src/index.js         Worker 后端：登录/权限/客户/报价/收款/跟进/交付/统计/池子
├─ public/index.html    前端单页（手机优先，五标签）
└─ scripts/
   ├─ gen_seed.py       xlsx -> seed.sql（含 PBKDF2 口令哈希）
   ├─ demo_mock.html    演示用假数据层（拦截 /api/*）
   └─ make_demo.py      合成 demo.html
```

## 部署命令（需要老板授权 Cloudflare）

```bash
cd ~/ai-stack/crm-worker
npx wrangler login                                   # 浏览器点一次授权
npx wrangler d1 create store-crm                     # 把返回的 database_id 填进 wrangler.toml
npx wrangler r2 bucket create store-crm-photos
npx wrangler d1 execute store-crm --remote --file=./schema.sql
npx wrangler d1 execute store-crm --remote --file=./seed.sql
npx wrangler secret put SESSION_SALT                 # 随便输一串长随机（可选，当前用随机 token）
npx wrangler deploy
```

## 本地已验收（2026-12-14）

- 后端：`python3 verify_local.py` 14/14 全过（建表 9、种子 78 条、报价 561,100 对平、口令 5/5 可登录、撞单命中、3 天入池 1 条、7 天回收 2 条、同期群 4 个月、销售 5/全店 15、索引 11）
- 前端：注入假数据后在 Chromium 实测——五标签全部渲染、0 JS 报错、客户详情弹窗六块内容齐全、老板可见「管理」而销售不可见、375px/768px/桌面三档均无横向溢出、窄屏表格转卡片、触控按钮 ≥36px、关闭键 44×44
- 演示文件：`python3 scripts/make_demo.py <输出路径>` 生成可离线点击的单文件（带「演示模式」提示条，`?role=sales` 可切角色）

## 部署状态

**已上线**：https://crm.robin95.qzz.io （自定义域名，国内可直连）
旧入口 `store-crm.cubinwu.workers.dev` 已关闭（`*.workers.dev` 在国内被 SNI 阻断，直连 TLS 握手被 reset）。
绑定记录：`wrangler.toml` 的 `[[routes]] pattern="crm.robin95.qzz.io" custom_domain=true`；域名 2 个可用 zone 均在 CF 同账号下（`cbin.qzz.io` 的 crm 子域被别的记录占用，故用 `robin95.qzz.io`）。
Cloudflare Workers + D1（`store-crm-cubin`）+ Assets。R2（照片）**未启用**，`/upload` `/file` 现在返回 501；
在 CF 后台点 Enable R2 后，把 `wrangler.toml` 里 `[[r2_buckets]]` 三行取消注释再 `npx wrangler deploy` 即可。

线上验收：`python scripts/verify_runtime.py https://crm.robin95.qzz.io --readonly`
（正式库加 `--readonly`，脚本需要 `accounts.txt` 里账号口令；`laoban` 口令已被改过会报「老板能登录」失败，属预期）

### 部署/更新三步

```bash
python scripts/make_demo.py          # 只改前端时重生成离线演示版
npx wrangler@latest deploy           # 发布
python scripts/verify_runtime.py <线上地址> --readonly
```

## UI

浅色专业风（白底 + `#3370ff` 主色），一套 HTML 两套布局：
- 桌面 ≥721px：顶部标签栏 `#nav`，详情居中弹层（max 780px）
- 手机 ≤720px：底部固定导航 `#bnav`（57px 触控高 + 安全区），表格行转卡片，详情变底部抽屉
- 八段阶段用 8 个色相区分，成交段实心绿强调

## 已实现（对上飞书免费版做不到的 7 条）

| 能力 | 实现方式 |
|---|---|
| 记录级权限 | `scope()` 对所有查询加 `owner_id=?`，销售只能读到/改到自己名下；越权详情返回 404 |
| 判定留痕 | `audit` 表：每次阶段/池/负责人/付款变更写一行（谁/何时/从→到/原因），管理页可看 |
| 同期群转化 | `max_rank` 记录「达到过的最高阶段」，`/stats` 按录入月份分组算真实转化 |
| 撞单拦截 | 录入与改号时 `phone_norm` 查重，命中返回 409 并告知对方负责人 |
| 硬门槛 | 定金客户要求收款≥2 笔；第二次进场必须填情况说明；进场/收款必须传照片 |
| 池子自动流转 | Cron 每天 09:10（北京）跑：3 天未跟进→待跟进，7 天→回收给店长；登录即复位 |
| 老板要的推送 | 已留 `/stats` 接口，接飞书机器人推送是下一步（cron 直接 fetch 自己的 stats） |

## 尚未做（如实列出）

1. **飞书机器人日报推送** —— `/stats` 已有数据，但推送脚本还没接
2. **Excel 导出** —— 无导出按钮
3. **离职一键转移** —— 需手工在管理页逐个改负责人（改派接口已有）
4. **数据备份导出** —— D1 支持 `wrangler d1 export`，但没做成定时任务
5. **手机真机验证** —— Chromium 三档宽度已过，微信/4G 真机还需部署后点一遍

## 数据风险（部署前必须让老板知情）

客户姓名、手机号、小区门牌、合同金额、现场照片 **全部存在 Cloudflare（境外）**。
- D1 单库上限 10GB，R2 免费额度 10GB
- 免费额度：Workers 10 万请求/天、D1 500 万行读/天
- 想搬回自己硬盘：`npx wrangler d1 export store-crm --remote --output=backup.sql`
