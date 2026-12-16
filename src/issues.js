// 交付模块：问题单（V1）
// 状态机：pending(待派单) → assigned(待接单) → working(处理中) → review(待复核) → closed(已关闭)
//   复核退回 → working；重开 → working（责任人保留）
// 所有状态变更写 issue_logs + audit(entity='issue')
import { loadProject } from "./projects.js";

const STATUS = { pending: "待派单", assigned: "待接单", working: "处理中", review: "待复核", closed: "已关闭" };
const q = (DB, sql, ...a) => DB.prepare(sql).bind(...a);

/** 事件 + 站内消息：业务保存成功后调用，失败不影响主流程 */
async function fire(env, ev, msgs) {
  try {
    const mod = await import("./messaging.js");
    if (ev) await mod.emitEvent(env, ev);
    for (const msg of (msgs || [])) if (msg && msg.to_id) await mod.notify(env, msg);
  } catch { }
}

async function loadIssue(env, me, id, can) {
  const i = await env.DB.prepare("SELECT * FROM issues WHERE id=?").bind(id).first();
  if (!i) return { miss: "问题单不存在" };
  const pr = await loadProject(env, me, i.project_id, can);
  if (!pr) return { miss: "问题单不存在，或你没有权限查看" };
  return { i, pr };
}

async function log(DB, i, action, me, from, to, note, now) {
  await q(DB, "INSERT INTO issue_logs(issue_id,action,actor_id,actor_name,note,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?)",
    i.id, action, me.id, me.name, note || null, from || null, to || null, now).run();
}

export async function issueRoutes(ctx) {
  const { env, url, p, m, me, body, can, bad, json, audit, nowCN } = ctx;
  const DB = env.DB;
  let mm;

  /** 提报问题单（挂在项目下） */
  if ((mm = p.match(/^\/projects\/(\d+)\/issues$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.edit") && !can(me, "issue.assign") && !can(me, "issue.handle")) return bad("当前角色没有提报问题的权限", 403);
    const b = await body();
    const type = String(b.type || "").trim().slice(0, 20), descr = String(b.descr || "").trim().slice(0, 500);
    if (!type) return bad("请选择问题单类型");
    if (!descr) return bad("问题描述不能为空");
    let assignee = 0;
    if (b.assignee_id) {
      assignee = Number(b.assignee_id);
      const u = await q(DB, "SELECT u.id,u.name FROM users u JOIN employees e ON e.user_id=u.id AND e.status='active' WHERE u.id=? AND u.active=1", assignee).first();
      if (!u) return bad("责任人不存在或已停用");
    }
    const status = assignee ? "assigned" : "pending";
    const now = nowCN();
    const note = String(b.note || "").trim().slice(0, 500);
    const r = await q(DB, `INSERT INTO issues(project_id,type,descr,part,qty,assignee_id,status,due_at,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      pr.id, type, descr, String(b.part || "").trim().slice(0, 100) || null, Number(b.qty) || null, assignee || null, status,
      b.due_at ? String(b.due_at).slice(0, 10) : null, me.id, now, now).run();
    const id = Number(r.meta.last_row_id);
    const fresh = { id };
    await log(DB, fresh, "create", me, "", status, note, now);
    await audit(env, me, "issue", id, "create", "", STATUS[status], note);
    // 进「待派单」要通知有派单权的主管，不能躺在无主列表；直接指派则通知责任人
    const msgs = [];
    const evSummary = `提报问题：${type}${descr ? " · " + descr : ""}`;
    try {
      const mod = await import("./messaging.js");
      if (status === "pending") {
        // 找有派单权的账号：owner / manager / 带 issue.assign 的自定义角色 → 简化用 owner+manager
        const mgrs = await mod.usersByRole(env, ["owner", "manager"]);
        for (const u of mgrs) msgs.push({ to_id: u.id, kind: "issue_pending", project_id: pr.id, issue_id: id,
          title: `待派单：${pr.name} · ${type}`, body: `${me.name} 提报：${descr}`, next_step: "派单",
          event_key: `issue_pending:${id}:${u.id}` });
      } else {
        msgs.push({ to_id: assignee, kind: "issue_assign", project_id: pr.id, issue_id: id,
          title: `${pr.name} · ${type}`, body: `${me.name} 把问题派给你：${descr}`, next_step: "接单",
          event_key: `issue_create_assign:${id}:${assignee}` });
      }
    } catch { }
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_create",
      summary: evSummary, to_val: STATUS[status], next_step: status === "pending" ? "派单" : "接单", assignee_id: assignee || null, created_at: now }, msgs);
    return json({ ok: true, id, status });
  }

  /** 我的待办：我是责任人且未关闭 */
  if (p === "/issues" && m === "GET") {
    if (url.searchParams.get("scope") !== "mine") return null;
    const rows = (await q(DB, `SELECT i.id,i.project_id,i.type,i.descr,i.part,i.qty,i.status,i.due_at,i.updated_at,
        p.name project_name, c.name cname, u.name assignee_name
      FROM issues i JOIN projects p ON p.id=i.project_id JOIN customers c ON c.id=p.customer_id
      LEFT JOIN users u ON u.id=i.assignee_id
      WHERE i.assignee_id=? AND i.status<>'closed' ORDER BY i.due_at IS NULL, i.due_at, i.id DESC`, me.id).all()).results;
    return json({ rows });
  }

  if (!(mm = p.match(/^\/issues\/(\d+)(\/[a-z]+)?$/))) return null;
  const id = Number(mm[1]), act = mm[2] || "";

  /** 详情 */
  if (!act && m === "GET") {
    const { i, pr, miss } = await loadIssue(env, me, id, can);
    if (miss) return bad(miss, 404);
    const [u, cb] = await Promise.all([
      i.assignee_id ? q(DB, "SELECT name FROM users WHERE id=?", i.assignee_id).first() : null,
      q(DB, "SELECT name FROM users WHERE id=?", i.created_by).first(),
    ]);
    const logs = (await q(DB, "SELECT * FROM issue_logs WHERE issue_id=? ORDER BY id", id).all()).results;
    return json({ issue: { ...i, assignee_name: u?.name || null, created_name: cb?.name || null, project_name: pr.name, cname: pr.cname }, logs });
  }

  const { i, pr, miss } = await loadIssue(env, me, id, can);
  if (miss) return bad(miss, 404);
  const b = await body();
  const note = (k = "note", n = 500) => String(b[k] || "").trim().slice(0, n);
  const now = nowCN();
  const isAssignee = i.assignee_id === me.id;
  const canHandle = isAssignee || can(me, "issue.handle");
  const wrong = (need) => bad(`当前状态是「${STATUS[i.status]}」，只有「${STATUS[need]}」状态才能执行此操作`);

  // 派单 / 转派
  if (act === "/assign" && m === "POST") {
    if (!can(me, "issue.assign")) return bad("当前角色没有「派单 / 转派」权限", 403);
    if (i.status === "closed") return bad("问题单已关闭，请先重开再转派");
    const aid = Number(b.assignee_id);
    const u = await q(DB, "SELECT u.id,u.name FROM users u JOIN employees e ON e.user_id=u.id AND e.status='active' WHERE u.id=? AND u.active=1", aid).first();
    if (!u) return bad("责任人不存在或已停用");
    const parts = [];
    if (i.assignee_id && i.assignee_id !== aid) {
      const old = await q(DB, "SELECT name FROM users WHERE id=?", i.assignee_id).first();
      parts.push(`由 ${old?.name || "原责任人"} 转派`);
    }
    if (note()) parts.push(note());
    const text = parts.join("；") || null;
    await q(DB, "UPDATE issues SET assignee_id=?, status='assigned', updated_at=? WHERE id=?", aid, now, id).run();
    await log(DB, i, "assign", me, i.status, "assigned", text, now);
    await audit(env, me, "issue", id, "assign", STATUS[i.status], STATUS.assigned, text);
    const msgs = [{ to_id: aid, kind: "issue_assign", project_id: pr.id, issue_id: id,
      title: `${pr.name} · ${i.type}`, body: `${me.name} 把问题派给你：${i.descr}`, next_step: "接单",
      event_key: `issue_assign:${id}:${aid}:${now}` }];
    if (i.assignee_id && i.assignee_id !== aid) msgs.push({ to_id: i.assignee_id, kind: "issue_transfer_out", project_id: pr.id, issue_id: id,
      title: `${pr.name} · ${i.type} 已转派`, body: `问题已转派给 ${u.name}，你不再负责`, next_step: "知悉", event_key: `issue_transfer_out:${id}:${aid}:${now}` });
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: i.assignee_id && i.assignee_id !== aid ? "issue_transfer" : "issue_assign",
      summary: `派单：${i.type}` + (text ? "（" + text + "）" : ""), to_val: u.name, next_step: "接单", assignee_id: aid, created_at: now }, msgs);
    return json({ ok: true, status: "assigned", assignee_id: aid });
  }

  // 接单
  if (act === "/accept" && m === "POST") {
    if (!canHandle) return bad("只有当前责任人或有「接单 / 处理」权限的人才能接单", 403);
    if (i.status !== "assigned") return wrong("assigned");
    await q(DB, "UPDATE issues SET status='working', updated_at=? WHERE id=?", now, id).run();
    await log(DB, i, "accept", me, "assigned", "working", null, now);
    await audit(env, me, "issue", id, "accept", STATUS.assigned, STATUS.working, "");
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_accept",
      summary: `接单处理：${i.type}`, from_val: STATUS.assigned, to_val: STATUS.working, created_at: now }, []);
    return json({ ok: true, status: "working" });
  }

  // 提交复核
  if (act === "/submit" && m === "POST") {
    if (!canHandle) return bad("只有当前责任人或有「接单 / 处理」权限的人才能提交复核", 403);
    if (i.status !== "working") return wrong("working");
    const result = note("result", 500);
    await q(DB, "UPDATE issues SET status='review', result=?, updated_at=? WHERE id=?", result || i.result, now, id).run();
    await log(DB, i, "submit", me, "working", "review", note() || result, now);
    await audit(env, me, "issue", id, "submit", STATUS.working, STATUS.review, note() || result);
    return json({ ok: true, status: "review" });
  }

  // 复核
  if (act === "/review" && m === "POST") {
    if (!can(me, "issue.review")) return bad("当前角色没有「复核」权限", 403);
    if (i.status !== "review") return wrong("review");
    const pass = b.pass === true || b.pass === 1 || b.pass === "true";
    const n = note();
    if (pass) {
      await q(DB, "UPDATE issues SET status='closed', result=?, closed_by=?, closed_at=?, updated_at=? WHERE id=?", i.result || n, me.id, now, now, id).run();
      await log(DB, i, "review_pass", me, "review", "closed", n, now);
      await audit(env, me, "issue", id, "review_pass", STATUS.review, STATUS.closed, n);
      const msgs = [];
      if (i.created_by) msgs.push({ to_id: i.created_by, kind: "issue_close", project_id: pr.id, issue_id: id,
        title: `${pr.name} · ${i.type} 已关闭`, body: `复核通过，问题已关闭`, next_step: "知悉", event_key: `issue_close:${id}:${now}` });
      await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_close",
        summary: `复核通过并关闭：${i.type}`, from_val: STATUS.review, to_val: STATUS.closed, created_at: now }, msgs);
      return json({ ok: true, status: "closed" });
    }
    if (!n) return bad("退回请写明原因");
    await q(DB, "UPDATE issues SET status='working', updated_at=? WHERE id=?", now, id).run();
    await log(DB, i, "review_return", me, "review", "working", n, now);
    await audit(env, me, "issue", id, "review_return", STATUS.review, STATUS.working, n);
    const rmsgs = [];
    if (i.assignee_id) rmsgs.push({ to_id: i.assignee_id, kind: "issue_return", project_id: pr.id, issue_id: id,
      title: `${pr.name} · ${i.type} 复核退回`, body: `退回原因：${n}`, next_step: "处理", event_key: `issue_return:${id}:${now}` });
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_return", risk: 1,
      summary: `复核退回：${i.type}（${n}）`, from_val: STATUS.review, to_val: STATUS.working, created_at: now }, rmsgs);
    return json({ ok: true, status: "working" });
  }

  // 关闭
  if (act === "/close" && m === "POST") {
    if (!can(me, "issue.close")) return bad("当前角色没有「关闭问题单」权限", 403);
    if (i.status === "closed") return bad("问题单已经是关闭状态");
    const result = note("result", 500);
    if (!result) return bad("关闭问题单必须填写处理结果");
    await q(DB, "UPDATE issues SET status='closed', result=?, closed_by=?, closed_at=?, updated_at=? WHERE id=?", result, me.id, now, now, id).run();
    await log(DB, i, "close", me, i.status, "closed", result, now);
    await audit(env, me, "issue", id, "close", STATUS[i.status], STATUS.closed, result);
    const msgs = [];
    if (i.created_by) msgs.push({ to_id: i.created_by, kind: "issue_close", project_id: pr.id, issue_id: id,
      title: `${pr.name} · ${i.type} 已关闭`, body: `处理结果：${result}`, next_step: "知悉", event_key: `issue_close:${id}:${now}` });
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_close",
      summary: `关闭问题：${i.type}（${result}）`, from_val: STATUS[i.status], to_val: STATUS.closed, created_at: now }, msgs);
    return json({ ok: true, status: "closed" });
  }

  // 遗留问题后续安排（未关闭问题指定后续负责人/截止，结案校验用）
  if (act === "/follow" && m === "POST") {
    if (!can(me, "project.edit") && !can(me, "project.close")) return bad("当前角色没有安排遗留问题的权限", 403);
    if (i.status === "closed") return bad("已关闭的问题无需安排后续，如需跟进请重开");
    const oid = Number(b.follow_owner_id) || 0;
    if (oid && !(await q(DB, "SELECT 1 x FROM employees WHERE user_id=? AND status='active'", oid).first())) return bad("后续负责人须为在职员工");
    const due = String(b.follow_due_at || "").slice(0, 10);
    await q(DB, "UPDATE issues SET follow_owner_id=?, follow_due_at=?, follow_note=?, updated_at=? WHERE id=?", oid || null, due || null, String(b.follow_note || "").slice(0, 200) || null, now, id).run();
    await log(DB, i, "follow", me, i.status, i.status, "安排后续：" + (oid || "") + " / " + due, now);
    await audit(env, me, "issue", id, "follow", "", (oid || "") + " " + due, String(b.follow_note || ""));
    return json({ ok: true });
  }

  // 重开
  if (act === "/reopen" && m === "POST") {
    if (!can(me, "issue.close")) return bad("当前角色没有「重开问题单」权限", 403);
    if (i.status !== "closed") return wrong("closed");
    const reason = note("reason", 200);
    if (!reason) return bad("重开必须填写原因");
    await q(DB, "UPDATE issues SET status='working', closed_by=NULL, closed_at=NULL, updated_at=? WHERE id=?", now, id).run();
    await log(DB, i, "reopen", me, "closed", "working", reason, now);
    await audit(env, me, "issue", id, "reopen", STATUS.closed, STATUS.working, reason);
    const msgs = [];
    if (i.assignee_id) msgs.push({ to_id: i.assignee_id, kind: "issue_reopen", project_id: pr.id, issue_id: id,
      title: `${pr.name} · ${i.type} 已重开`, body: `重开原因：${reason}`, next_step: "处理", event_key: `issue_reopen:${id}:${now}` });
    await fire(env, { entity: "issue", entity_id: id, project_id: pr.id, customer_id: pr.customer_id,
      actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "issue_reopen", risk: 1,
      summary: `重开问题：${i.type}（${reason}）`, from_val: STATUS.closed, to_val: STATUS.working, created_at: now }, msgs);
    return json({ ok: true, status: "working" });
  }

  return null;
}

