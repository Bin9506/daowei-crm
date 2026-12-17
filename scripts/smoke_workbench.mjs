// 方案/深化工作台冒烟测试：临时目录 seed → 起真实 server.js → 走 HTTP 逐项校验 /me?dash=1 的 myDesign/myVisits/myTasks。
// 用法：node scripts/smoke_workbench.mjs
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 18847;
const B = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keflow-workbench-"));
const DATA_DIR = path.join(tmp, "data");
fs.mkdirSync(DATA_DIR);

let fails = 0, passes = 0;
const check = (name, cond, detail = "") => {
  if (cond) passes++; else fails++;
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? " — " + detail : ""}`);
};
const cleanup = () => { for (let i = 0; i < 10; i++) { try { fs.rmSync(tmp, { recursive: true, force: true }); return; } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); } } };
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(1));

// 1. 初始化 seed
const init = spawnSync(process.execPath, ["init/init.js", "--mode", "seed"], { cwd: ROOT, env: { ...process.env, DATA_DIR }, encoding: "utf8" });
if (init.status !== 0) { console.error(init.stderr || init.stdout); process.exit(1); }
const acc = fs.readFileSync(path.join(DATA_DIR, "初始账号.txt"), "utf8");
const pw = (u) => acc.split("\n").find((l) => l.startsWith(u + "\t"))?.split("\t")[1];
if (!pw("laoban")) { console.error("初始账号.txt 缺少 laoban"); process.exit(1); }

// 2. 启动服务（/me?dash=1 路由在 src/index.js），等 /api/health
const BACKUP_DIR = path.join(tmp, "backup");
const srv = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, DATA_DIR, BACKUP_DIR, PORT: String(PORT), INIT_MODE: "seed" }, stdio: ["ignore", "pipe", "pipe"] });
srv.stdout.on("data", () => {}); srv.stderr.on("data", (d) => process.stderr.write(d));
let healthy = false;
for (let i = 0; i < 60 && !healthy; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try { healthy = (await fetch(B + "/api/health")).ok; } catch {}
}
if (!healthy) { srv.kill(); console.error("服务未能就绪"); process.exit(1); }

let cookie = "";
const call = async (mth, p, body) => {
  const r = await fetch(B + p, { method: mth, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.getSetCookie?.();
  if (sc?.length) cookie = sc[0].split(";")[0];
  let j = null; try { j = await r.json(); } catch {}
  return [r.status, j];
};
const loginAs = async (u, pass) => { cookie = ""; const [s] = await call("POST", "/api/login", { username: u, password: pass }); return s === 200; };
const login = (u) => loginAs(u, pw(u));
const mine = (j) => (j && Array.isArray(j.myDesign)) ? j : (j && j.dash) || {};

let s, j;
check("老板登录", await login("laoban"));

/* 造方案岗 / 财务账号（seed 只有销售岗，方案岗需要单独建） */
[s, j] = await call("POST", "/api/users", { username: "fangan_wb", name: "方案小王", password: "123456", role: "scheme" });
check("创建方案岗账号", s === 200 && j?.ok, `${s} ${j?.error || ""}`);
const designerId = Number(j?.id) || 0;
check("方案岗账号有 id", designerId > 0, `id=${designerId}`);
[s, j] = await call("POST", "/api/users", { username: "caiwu_wb", name: "财务小赵", password: "123456", role: "finance" });
check("创建财务账号", s === 200 && j?.ok, `${s} ${j?.error || ""}`);

/* 老板给客户建设计任务，指派给方案岗 */
[s, j] = await call("POST", "/api/design-tasks", { customer_id: 1, designer_id: designerId, title: "工作台冒烟方案", due_at: "2030-01-01" });
check("老板创建设计任务并指派方案岗", s === 200 && !!j?.id, `${s} ${j?.error || ""}`);
const taskId = Number(j?.id) || 0;
[s, j] = await call("POST", "/api/design-tasks", { customer_id: 2, designer_id: designerId, title: "工作台超期方案", due_at: "2020-01-01" });
check("再建一个已过截止日的任务", s === 200 && !!j?.id, `${s} ${j?.error || ""}`);
const overdueId = Number(j?.id) || 0;
[s, j] = await call("POST", "/api/tasks", { customer_id: 1, owner_id: designerId, title: "工作台冒烟任务", due_at: "2030-01-01" });
check("老板创建任务中心任务并指派方案岗", s === 200 && !!j?.id, `${s} ${j?.error || ""}`);
const taskId2 = Number(j?.id) || 0;
[s, j] = await call("POST", "/api/tasks", { customer_id: 2, collaborators: [designerId], title: "工作台协同任务", due_at: "2030-01-01" });
check("老板创建协同任务（方案岗为协同人）", s === 200 && !!j?.id, `${s} ${j?.error || ""}`);
const taskId3 = Number(j?.id) || 0;
[s, j] = await call("POST", "/api/measure-visits", { customer_id: 1, visit_at: "2030-01-02 09:00", address: "翠屏国际 12-2-1801", measurer_id: designerId, status: "planned", note: "工作台冒烟量房" });
check("老板预约量房并指派方案岗", s === 200 && !!j?.id, `${s} ${j?.error || ""}`);
const visitId = Number(j?.id) || 0;

/* 方案岗登录看工作台 */
check("方案岗登录", await loginAs("fangan_wb", "123456"));
[s, j] = await call("GET", "/api/me?dash=1");
const w = mine(j);
check("/me?dash=1 返回 200", s === 200, `${s} ${j?.error || ""}`);
check("myDesign 含指派任务且状态 todo", Array.isArray(w.myDesign) && w.myDesign.some(t => t.id === taskId && t.status === "todo"), `${w.myDesign?.length} 条`);
check("myDesign 带客户名/小区/设计师范", w.myDesign?.some(t => t.id === taskId && t.customer_name && t.designer_name), "");
check("myDesign 超期标记正确", w.myDesign?.some(t => t.id === overdueId && t.overdue === true) && w.myDesign?.some(t => t.id === taskId && t.overdue === false), "");
check("myVisits 含量房记录", Array.isArray(w.myVisits) && w.myVisits.some(v => v.id === visitId && v.status === "planned"), `${w.myVisits?.length} 条`);
check("myTasks 含分配给他的任务", Array.isArray(w.myTasks) && w.myTasks.some(t => t.id === taskId2 && t.status !== "done"), `${w.myTasks?.length} 条`);
check("myTasks 含协同任务", Array.isArray(w.myTasks) && w.myTasks.some(t => t.id === taskId3), "");

/* 接单后局部数据变化 */
[s, j] = await call("POST", `/api/design-tasks/${taskId}/accept`, {});
check("方案岗接单", s === 200 && j?.status === "accepted", `${s} ${j?.error || ""}`);
[s, j] = await call("GET", "/api/me?dash=1");
check("接单后 myDesign 状态为 accepted", mine(j).myDesign?.some(t => t.id === taskId && t.status === "accepted"), "");

/* 量房标记完成 */
[s, j] = await call("PATCH", `/api/measure-visits/${visitId}`, { status: "done" });
check("方案岗标记量房完成", s === 200 && j?.ok, `${s} ${j?.error || ""}`);
[s, j] = await call("GET", "/api/me?dash=1");
check("完成后 myVisits 状态为 done", mine(j).myVisits?.some(v => v.id === visitId && v.status === "done"), "");

/* 财务账号：没有设计任务，myDesign 必须是空数组 */
check("财务账号登录", await loginAs("caiwu_wb", "123456"));
[s, j] = await call("GET", "/api/me?dash=1");
check("财务 myDesign 为空数组", s === 200 && Array.isArray(mine(j).myDesign) && mine(j).myDesign.length === 0, `${s} ${JSON.stringify(mine(j).myDesign)}`);
check("财务 myVisits/myTasks 也是数组", Array.isArray(mine(j).myVisits) && Array.isArray(mine(j).myTasks), "");

/* 未登录 */
const r0 = await fetch(B + "/api/me?dash=1");
check("未登录返回 401", r0.status === 401, `${r0.status}`);

srv.kill();
await new Promise((r) => srv.once("exit", r));
console.log(fails ? `\n失败 ${fails} 项` : `\n全部通过 ${passes} 项`);
process.exit(fails ? 1 : 0);
