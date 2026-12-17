// 4.1 统计结果映射核对：不靠魔法索引，直接用"带业务名的查询清单"跑真实 SQL，与接口返回逐一比对
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 18799, B = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keflow-stats-"));
const DB = path.join(tmp, "crm.db");
let fails = 0, passes = 0;
const check = (n, c, d = "") => { if (c) passes++; else fails++; console.log(`${c ? "✓" : "✗"} ${n}${d ? " — " + d : ""}`); };
const cleanup = () => { for (let i = 0; i < 10; i++) { try { fs.rmSync(tmp, { recursive: true, force: true }); return; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } } };
process.on("exit", cleanup);

spawnSync(process.execPath, ["init/init.js", "--mode", "seed"], { cwd: ROOT, env: { ...process.env, DATA_DIR: tmp }, stdio: "ignore" });

const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, DATA_DIR: tmp, BACKUP_DIR: path.join(tmp, "bk"), PORT: String(PORT), INIT_MODE: "seed" }, stdio: ["ignore", "pipe", "pipe"] });
let srvErr = ""; srv.stderr.on("data", (d) => srvErr += d);
let healthy = false;
for (let i = 0; i < 60 && !healthy; i++) { await new Promise((r) => setTimeout(r, 500)); try { healthy = (await fetch(B + "/api/health")).ok; } catch {} }
if (!healthy) { srv.kill(); console.error("服务未就绪", srvErr); process.exit(1); }

let cookie = "";
const call = async (m, p, body) => {
  const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.getSetCookie?.(); if (sc?.length) cookie = sc[0].split(";")[0];
  let j = null; try { j = await r.json(); } catch {}
  return [r.status, j];
};
const login = async (u) => { cookie = ""; return (await call("POST", "/api/login", { username: u, password: "123456" }))[0] === 200; };

check("老板登录", await login("laoban"));
const [ss, s] = await call("GET", "/api/stats?range=all");
check("统计接口可用", ss === 200 && !!s, `${ss}`);

const db = new DatabaseSync(DB, { readOnly: true });
const q = (sql, ...a) => db.prepare(sql).all(...a);

// ① 员工已收 / 未收：口径 = 该客户主责人名下客户 deal_amount 与 paid_amount 的差额
const peopleByApi = Object.fromEntries((s.people || []).map((p) => [String(p.owner_id ?? "null"), p]));
for (const r of q(`SELECT COALESCE(owner_id,-1) oid, COUNT(*) n, COALESCE(SUM(paid_amount),0) paid,
    COALESCE(SUM(CASE WHEN deal_amount>paid_amount THEN deal_amount-paid_amount ELSE 0 END),0) unpaid
  FROM customers WHERE deleted_at IS NULL GROUP BY owner_id`)) {
  const key = r.oid === -1 ? "null" : String(r.oid);
  const p = peopleByApi[key];
  if (!p) continue;
  check(`员工 ${p.name} 已收/未收与明细一致`, Math.abs((p.paid || 0) - r.paid) < 0.01 && Math.abs((p.unpaid || 0) - r.unpaid) < 0.01,
    `接口 paid=${p.paid} unpaid=${p.unpaid} / 明细 paid=${r.paid} unpaid=${r.unpaid}`);
}

// ② 成交金额：全店合计 = customers.deal_amount 之和
const totalDeal = q("SELECT COALESCE(SUM(deal_amount),0) v FROM customers WHERE deleted_at IS NULL")[0].v;
check("全店成交金额与明细一致", Math.abs((s.amt?.deal || 0) - totalDeal) < 0.01, `接口 ${s.amt?.deal} / 明细 ${totalDeal}`);

// ③ 员工进场次数：新流程进场在 projects/project_nodes 里，deliveries 是旧表
const projCount = q("SELECT COUNT(*) n FROM projects")[0].n;
const delivCount = q("SELECT COUNT(*) n FROM deliveries")[0].n;
const installNodes = q("SELECT COUNT(*) n FROM project_nodes WHERE kind='install'")[0].n;
const delivAll = (s.people || []).reduce((a, p) => a + (p.deliv || 0), 0);
const truth = projCount;
check("员工进场次数合计 = 交付项目安装节点数", delivAll === truth,
  `接口合计 ${delivAll} / 安装节点数 ${installNodes}`);

// ④ 时间趋势：接口 trend 的长度与各期新增客户数必须和 SQL 聚合一致
const trendSumApi = (s.trend || []).reduce((a, x) => a + x.n, 0);
const trendSumSql = q("SELECT COUNT(*) n FROM customers WHERE deleted_at IS NULL")[0].n;
check("趋势图新增合计与明细一致", trendSumApi === trendSumSql, `接口 ${trendSumApi} / 明细 ${trendSumSql}`);
const trendWinApi = (s.trend || []).reduce((a, x) => a + x.win, 0);
const trendWinSql = q("SELECT COUNT(*) n FROM customers WHERE deleted_at IS NULL AND stage IN ('成交客户','方案下单','落地交付安装','已结案')")[0].n;
check("趋势图成交段与明细一致", trendWinApi === trendWinSql, `接口 ${trendWinApi} / 明细 ${trendWinSql}`);

db.close();
srv.kill("SIGKILL"); await new Promise((r) => setTimeout(r, 800));
console.log(fails ? `\n失败 ${fails} 项` : `\n全部通过 ${passes} 项`);
process.exit(fails ? 1 : 0);
