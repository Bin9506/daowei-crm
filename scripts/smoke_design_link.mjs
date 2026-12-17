// 设计任务联动冒烟测试：临时 seed 库 → 直接 import 仓库 src/design_link.js →
// 用仓库 adapter/db.js 打开 D1Database，验证方案 / 深化指派、重复指派、改派、取消、任务中心与站内消息。
// 不起 HTTP 服务、不动仓库 data；测试数据只在临时目录。用法：node scripts/smoke_design_link.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keflow-design-link-"));
const DATA_DIR = tmp;

let fails = 0, passes = 0;
const check = (name, cond, detail = "") => {
  if (cond) passes++; else fails++;
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? " — " + detail : ""}`);
};
const cleanup = () => { for (let i = 0; i < 10; i++) { try { fs.rmSync(tmp, { recursive: true, force: true }); return; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } } };
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(1));

// 1. 初始化临时 seed 库（含 018 设计任务表、023 任务中心表、025 方案/深化负责人字段）
const init = spawnSync(process.execPath, ["init/init.js", "--mode", "seed"], { cwd: ROOT, env: { ...process.env, DATA_DIR }, encoding: "utf8" });
if (init.status !== 0) { console.error(init.stderr || init.stdout); process.exit(1); }
check("初始化 seed 临时库", /mode=seed/.test(init.stdout || ""), (init.stdout || "").trim().split("\n").pop());

// 2. 直接 import 仓库模块 + 用仓库 adapter/db.js 打开临时库
const { D1Database } = await import(pathToFileURL(path.join(ROOT, "adapter", "db.js")).href);
const { afterAssignDesign } = await import(pathToFileURL(path.join(ROOT, "src", "design_link.js")).href);
const db = new D1Database(path.join(DATA_DIR, "crm.db"));
const bound = {
  all: async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results,
  one: (sql, ...a) => db.prepare(sql).bind(...a).first(),
  run: (sql, ...a) => db.prepare(sql).bind(...a).run(),
};
const NOW = "2026-12-17T10:00:00+08:00";
const ME = { id: 1, name: "老板" };
const CUST = { id: 1, name: "王丽娟" };
const q = (sql, ...a) => bound.one(sql, ...a);
const qa = (sql, ...a) => bound.all(sql, ...a);
const cnt = async (sql, ...a) => Number((await q(sql, ...a))?.n || 0);

check("初始没有设计任务", await cnt("SELECT COUNT(*) n FROM design_tasks") === 0);

/* ---------- 方案负责人：首次指派 ---------- */
let r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: null, to: 4 }], now: NOW });
check("方案指派：新建 1 条设计任务", r.created.length === 1 && r.transferred.length === 0, JSON.stringify(r));
const sid = r.created[0];
let t = await q("SELECT * FROM design_tasks WHERE id=?", sid);
check("方案任务：标题 / 设计师 / 状态 / 截止 / 创建人 / 备注",
  !!t && t.title === "方案设计：王丽娟" && Number(t.designer_id) === 4 && t.status === "todo" &&
  t.due_at === "2026-12-20T10:00:00+08:00" && Number(t.created_by) === 1 && t.note === "销售 老板 指派" &&
  t.created_at === NOW && t.updated_at === NOW, JSON.stringify(t));
check("方案任务：编号按 SJ+年月+3 位", /^SJ202612\d{3}$/.test(t?.code || ""), t?.code);
let st = await q("SELECT * FROM tasks WHERE event_key='scheme_assigned:1:0:0'");
check("任务中心：生成 scheme_assigned 任务", !!st && Number(st.owner_id) === 4 && Number(st.customer_id) === 1 && st.type === "scheme_assigned", JSON.stringify(st));
let sm = await qa("SELECT * FROM messages WHERE to_id=4 AND kind='task' ORDER BY id");
check("站内消息：方案设计师收到新任务通知", sm.some((m) => /新任务/.test(m.title) && /方案设计/.test(m.title) && /老板/.test(m.body || "")), JSON.stringify(sm.map((m) => m.title)));

/* ---------- 方案负责人：重复指派同一人 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: null, to: 4 }], now: NOW });
check("重复指派同一人：不重复建设计任务", r.created.length === 0 && await cnt("SELECT COUNT(*) n FROM design_tasks WHERE customer_id=1 AND title LIKE '方案设计：%'") === 1, JSON.stringify(r));
check("重复指派同一人：不重复生成任务中心任务", await cnt("SELECT COUNT(*) n FROM tasks WHERE event_key='scheme_assigned:1:0:0'") === 1);

/* ---------- 方案负责人：改派 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: 4, to: 5 }], now: NOW });
check("改派：转交原任务、不新建", r.transferred.length === 1 && r.transferred[0] === sid && r.created.length === 0 &&
  await cnt("SELECT COUNT(*) n FROM design_tasks WHERE customer_id=1 AND title LIKE '方案设计：%'") === 1, JSON.stringify(r));
t = await q("SELECT * FROM design_tasks WHERE id=?", sid);
check("改派：designer 变更且备注追加转交记录", Number(t.designer_id) === 5 && /李四 转交给 王五/.test(t.note || ""), JSON.stringify({ d: t?.designer_id, n: t?.note }));
let tm = await qa("SELECT * FROM messages WHERE to_id=5 AND kind='task' ORDER BY id");
check("改派：新设计师收到转交消息", tm.some((m) => /转交/.test(m.title) && /方案设计/.test(m.title)), JSON.stringify(tm.map((m) => m.title)));

/* ---------- 方案负责人：取消指派 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: 5, to: null }], now: NOW });
t = await q("SELECT * FROM design_tasks WHERE id=?", sid);
check("取消指派：任务未删除、备注追加取消记录", r.created.length === 0 && r.transferred.length === 0 && !!t && /销售取消指派/.test(t.note || ""), JSON.stringify(t?.note));

/* ---------- 方案负责人：取消后再指派同一人 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: null, to: 5 }], now: NOW });
check("取消后再指派同一人：复用未完成任务、不新建", r.created.length === 0 && await cnt("SELECT COUNT(*) n FROM design_tasks WHERE customer_id=1 AND title LIKE '方案设计：%'") === 1, JSON.stringify(r));

/* ---------- 深化负责人：首次指派 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "detail_user_id", from: null, to: 4 }], now: NOW });
check("深化指派：新建 1 条深化任务", r.created.length === 1 && r.transferred.length === 0, JSON.stringify(r));
const did = r.created[0];
t = await q("SELECT * FROM design_tasks WHERE id=?", did);
check("深化任务：标题 / 设计师 / 截止 / 备注",
  !!t && t.title === "方案深化：王丽娟" && Number(t.designer_id) === 4 && t.status === "todo" &&
  t.due_at === "2026-12-20T10:00:00+08:00" && t.note === "销售 老板 指派", JSON.stringify(t));
check("深化任务：编号接着方案任务递增", /002$/.test(t?.code || ""), t?.code);
let dt = await q("SELECT * FROM tasks WHERE event_key='detail_assigned:1:0:0'");
check("任务中心：生成 detail_assigned 任务", !!dt && Number(dt.owner_id) === 4 && Number(dt.customer_id) === 1 && dt.type === "detail_assigned", JSON.stringify(dt));
let dm = await qa("SELECT * FROM messages WHERE to_id=4 AND kind='task' ORDER BY id");
check("站内消息：深化设计师收到新任务通知", dm.some((m) => /新任务/.test(m.title) && /方案深化/.test(m.title)), JSON.stringify(dm.map((m) => m.title)));

/* ---------- 深化负责人：改派 + 取消 ---------- */
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "detail_user_id", from: 4, to: 3 }], now: NOW });
t = await q("SELECT * FROM design_tasks WHERE id=?", did);
check("深化改派：转交且不新建", r.transferred.length === 1 && r.transferred[0] === did && r.created.length === 0 &&
  Number(t.designer_id) === 3 && /李四 转交给 张三/.test(t.note || ""), JSON.stringify({ r, d: t?.designer_id, n: t?.note }));
r = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [{ key: "detail_user_id", from: 3, to: null }], now: NOW });
t = await q("SELECT * FROM design_tasks WHERE id=?", did);
check("深化取消：任务保留并追加取消记录", !!t && /销售取消指派/.test(t.note || ""), JSON.stringify(t?.note));

/* ---------- 汇总 + 异常兜底 ---------- */
check("任务中心共 2 条自动任务（方案 + 深化）", await cnt("SELECT COUNT(*) n FROM tasks WHERE type IN ('scheme_assigned','detail_assigned')") === 2);
check("站内消息：至少 3 条任务通知（方案新任务 / 方案转交 / 深化新任务 / 深化转交）", await cnt("SELECT COUNT(*) n FROM messages WHERE kind='task'") >= 3);
let threw = false;
try {
  await afterAssignDesign({ one: async () => { throw new Error("boom"); }, all: async () => { throw new Error("boom"); }, run: async () => { throw new Error("boom"); } },
    { me: ME, customer: CUST, changes: [{ key: "scheme_user_id", from: null, to: 4 }], now: NOW });
} catch { threw = true; }
check("内部错误被吞掉、不抛给主流程", !threw);
const er = await afterAssignDesign(bound, { me: ME, customer: CUST, changes: [], now: NOW });
check("空 changes 返回空结果", er.created.length === 0 && er.transferred.length === 0, JSON.stringify(er));

db.close();
console.log(fails ? `\n失败 ${fails} 项` : `\n全部通过 ${passes} 项`);
process.exit(fails ? 1 : 0);
