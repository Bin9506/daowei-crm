// 销售指派方案 / 深化负责人后的联动（feat/v10-linkage）：
//   首次指派 → 自动建一条 todo 设计任务 + 任务中心任务 + 给设计师发站内消息；
//   改派     → 把原负责人的未完成任务转给新负责人（不新建）+ 给新设计师发消息；
//   取消指派 → 任务保留，只在备注里追加记录。
// 由 src/index.js 的 POST /customers/:id/assign-design 成功后调用；任何错误都吞掉，绝不打断主流程。
import { spawnAutoTasks } from "./tasks.js";
import { notify } from "./messaging.js";

const OPEN = "status<>'done'";
const PREFIX = { scheme_user_id: "方案设计：", detail_user_id: "方案深化：" };
const EVENT = { scheme_user_id: "scheme_assigned", detail_user_id: "detail_assigned" };

const nowISO = () => new Date(Date.now() + 8 * 3600e3).toISOString().replace("Z", "+08:00").slice(0, 19) + "+08:00";
const str = (v, n) => String(v ?? "").trim().slice(0, n);
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

/* 北京时间 now + n 天，格式与 nowCN 一致：YYYY-MM-DDTHH:mm:ss+08:00 */
function plusDays(now, days) {
  const d = new Date(now);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + days * 86400e3 + 8 * 3600e3).toISOString().replace("Z", "+08:00").slice(0, 19) + "+08:00";
}

/* 与 src/design.js 的 POST /design-tasks 相同的编号规则：SJ + 年月 + 3 位序号 */
async function nextCode(db, now) {
  const prefix = "SJ" + String(now).slice(0, 7).replace("-", "");
  const last = await db.one("SELECT code FROM design_tasks WHERE code LIKE ? ORDER BY length(code) DESC, code DESC LIMIT 1", prefix + "%");
  let seq = 1;
  if (last && last.code) { const n = Number(String(last.code).slice(prefix.length)); if (n > 0) seq = n + 1; }
  return prefix + String(seq).padStart(3, "0");
}

async function userName(db, id) {
  if (!id) return "";
  const u = await db.one("SELECT name FROM users WHERE id=?", id);
  return (u && u.name) || String(id);
}

/* notify 需要 env.DB.prepare().bind().run() 的形状，这里用 db.run 包一层（同 src/tasks.js） */
const notifyShim = (db) => ({ DB: { prepare: (sql) => ({ bind: (...a) => ({ run: () => db.run(sql, ...a) }) }) } });

async function appendNote(db, id, add, now) {
  const t = await db.one("SELECT note FROM design_tasks WHERE id=?", id);
  const note = [str(t && t.note, 500), add].filter(Boolean).join("；");
  await db.run("UPDATE design_tasks SET note=?,updated_at=? WHERE id=?", str(note, 500), now, id);
}

async function handle(db, me, customer, change, now, out) {
  const key = change && change.key;
  if (!PREFIX[key]) return;
  const from = idOf(change.from), to = idOf(change.to);
  if (from === to) return;
  const cid = idOf(customer && customer.id);
  if (!cid) return;
  const prefix = PREFIX[key], event = EVENT[key], like = prefix + "%";

  if (!to) {
    // 取消指派：任务不删，只在未完成任务备注里追加记录
    const rows = await db.all(`SELECT id FROM design_tasks WHERE customer_id=? AND designer_id=? AND title LIKE ? AND ${OPEN}`, cid, from, like);
    for (const r of rows) await appendNote(db, r.id, "销售取消指派", now);
    return;
  }

  if (from) {
    // 改派：转交原负责人的未完成任务，不新建
    const rows = await db.all(`SELECT id FROM design_tasks WHERE customer_id=? AND designer_id=? AND title LIKE ? AND ${OPEN}`, cid, from, like);
    if (!rows.length) return;
    const fromName = await userName(db, from), toName = await userName(db, to);
    for (const r of rows) {
      await db.run("UPDATE design_tasks SET designer_id=?,updated_at=? WHERE id=?", to, now, r.id);
      await appendNote(db, r.id, `${fromName} 转交给 ${toName}`, now);
      out.transferred.push(Number(r.id));
    }
    if (Number(to) !== Number(me.id)) {
      await notify(notifyShim(db), { to_id: to, kind: "task",
        title: `设计任务转交给你：${prefix}${str(customer.name, 100)}`,
        body: `销售 ${me.name} 把「${prefix}${str(customer.name, 100)}」转交给你`,
        next_step: "接收并处理", event_key: `design_transfer:${key}:${cid}:${to}:${now}`, created_at: now });
    }
    return;
  }

  // 首次指派：已有该设计师的未完成任务则不重复建
  const existing = await db.one(`SELECT id FROM design_tasks WHERE customer_id=? AND designer_id=? AND title LIKE ? AND ${OPEN} LIMIT 1`, cid, to, like);
  if (!existing) {
    const code = await nextCode(db, now);
    const title = `${prefix}${str(customer.name, 100)}`;
    const r = await db.run(`INSERT INTO design_tasks(code,customer_id,project_id,designer_id,title,status,due_at,accepted_at,finished_at,note,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, code, cid, null, to, title, "todo", plusDays(now, 3), null, null,
      `销售 ${me.name} 指派`, me.id, now, now);
    const id = Number(r && r.meta && r.meta.last_row_id);
    out.created.push(id);
    if (Number(to) !== Number(me.id)) {
      await notify(notifyShim(db), { to_id: to, kind: "task", title: `新任务：${title}`,
        body: `销售 ${me.name} 指派「${title}」，请及时处理`, next_step: "接收并处理",
        event_key: `design_assign:${key}:${id}`, created_at: now });
    }
  }
  await spawnAutoTasks(db, event, { owner_id: to, customer_id: cid, created_by: me.id,
    note: `销售 ${me.name} 指派「${prefix}${str(customer.name, 100)}」` }, now);
}

/** 指派方案 / 深化负责人后的联动。db 为已绑定的 { all, one, run }；changes = [{ key, from, to }]。
 *  任何错误都吞掉，返回 { created: [设计任务 id], transferred: [设计任务 id] }。 */
export async function afterAssignDesign(db, { me, customer, changes, now } = {}) {
  const out = { created: [], transferred: [] };
  try {
    if (!db || !Array.isArray(changes) || !changes.length) return out;
    const nowStr = str(now, 40) || nowISO();
    for (const change of changes) {
      try { await handle(db, me || {}, customer, change, nowStr, out); }
      catch (e) { /* 单项失败不影响其它项，也不打断主流程 */ }
    }
  } catch (e) { /* 兜底：任何错误都不抛给主流程 */ }
  return out;
}
