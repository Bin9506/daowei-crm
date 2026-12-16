// 交付模块：交付项目 / 节点记录 / 图纸版本 / 问题单（V1）
// 流程可配置：settings.workflow = { stages:[{key,name,role,require?}], issueTypes:[{name,role}] }
// 项目创建时把当时的流程存进 projects.workflow，之后改配置不影响进行中的项目。
const DEFAULT_WORKFLOW = {
  stages: [
    { key: "handover",   name: "待交接",     role: "sales" },
    { key: "scheme",     name: "方案设计中", role: "scheme" },
    { key: "scheme_ok",  name: "方案已确认", role: "scheme" },
    { key: "detail",     name: "深化中",     role: "detail", require: "drawing" },
    { key: "drawing_ok", name: "图纸已确认", role: "detail" },
    { key: "ordered",    name: "已下单",     role: "detail" },
    { key: "shipping",   name: "待到货",     role: "hw" },
    { key: "arrived",    name: "已到货",     role: "hw" },
    { key: "installing", name: "待安装",     role: "butler" },
    { key: "installed",  name: "已安装",     role: "butler" },
    { key: "accepted",   name: "已验收",     role: "butler" },
    { key: "closed",     name: "已结案",     role: "owner" },
  ],
  issueTypes: [
    { name: "补件", role: "hw" }, { name: "安装", role: "butler" }, { name: "工厂/木作", role: "detail" },
    { name: "五金", role: "hw" }, { name: "设计", role: "scheme" }, { name: "客户反馈", role: "butler" }, { name: "其他", role: "manager" },
  ],
};
// 推荐岗位（自定义角色 key → 名称），「载入推荐模板」时缺哪个建哪个
export const TEMPLATE_ROLES = [["gm", "总经理"], ["scheme", "方案"], ["detail", "深化"], ["hw", "后端"], ["butler", "管家"]];
// 各岗位的默认权限（在 sales 基线上叠加）：让六岗位流程开箱即用
export const ROLE_PRESETS = {
  scheme: { "project.advance": 1, "issue.handle": 1 },
  detail: { "project.advance": 1, "project.drawing": 1, "issue.handle": 1 },
  hw:     { "issue.handle": 1 },
  butler: { "project.advance": 1, "project.close": 1, "issue.assign": 1, "issue.handle": 1, "issue.review": 1, "issue.close": 1 },
};

const parseWf = (s) => { try { const w = JSON.parse(s); return Array.isArray(w.stages) && w.stages.length ? w : null; } catch { return null; } };
export async function workflow(env) {
  const r = await env.DB.prepare("SELECT v FROM settings WHERE k='workflow'").first();
  return parseWf(r?.v) || DEFAULT_WORKFLOW;
}
const stageName = (wf, key) => wf.stages.find((s) => s.key === key)?.name || key;
const idxOf = (wf, key) => wf.stages.findIndex((s) => s.key === key);

export async function loadProject(env, me, id, can) {
  const p = await env.DB.prepare(`SELECT p.*, c.name cname, c.phone cphone, c.owner_id cowner,
      o.name owner_name, a.name assignee_name, cb.name created_name
    FROM projects p JOIN customers c ON c.id=p.customer_id
    LEFT JOIN users o ON o.id=p.owner_id LEFT JOIN users a ON a.id=p.assignee_id LEFT JOIN users cb ON cb.id=p.created_by
    WHERE p.id=?`).bind(id).first();
  if (!p) return null;
  let visible = can(me, "project.view_all") || p.owner_id === me.id || p.assignee_id === me.id || p.cowner === me.id || p.created_by === me.id;
  if (!visible) {
    // 问题单的参与人（责任人 / 提报人）也能看所属项目（如后端处理到货/补件工单）
    const part = await env.DB.prepare("SELECT 1 FROM issues WHERE project_id=? AND (assignee_id=? OR created_by=?) LIMIT 1").bind(id, me.id, me.id).first();
    if (part) visible = true;
  }
  return visible ? p : null;
}

export async function projectRoutes(ctx) {
  const { req, env, url, p, m, me, body, can, bad, json, audit, nowCN, loadRoles, saveRoles, PERM_DEF, allPerms, DEFAULT_PERMS } = ctx;
  const DB = env.DB;
  const q = (sql, ...a) => DB.prepare(sql).bind(...a);

  /* ---------- 流程配置 ---------- */
  if (p === "/workflow" && m === "GET") return json({ workflow: await workflow(env), template: DEFAULT_WORKFLOW });
  if (p === "/workflow" && m === "PUT") {
    if (!can(me, "role.manage")) return bad("只有老板或有授权的管理员能修改交付流程", 403);
    const b = await body();
    const stages = Array.isArray(b.stages) ? b.stages.map((s, i) => ({
      key: String(s.key || `s${i}`).replace(/[^\w-]/g, "").slice(0, 30) || `s${i}`,
      name: String(s.name || "").trim().slice(0, 20), role: String(s.role || "").slice(0, 30),
      ...(s.require === "drawing" ? { require: "drawing" } : {}),
    })).filter((s) => s.name) : [];
    if (stages.length < 2) return bad("至少要有两个阶段");
    if (new Set(stages.map((s) => s.key)).size !== stages.length) return bad("阶段标识重复");
    const issueTypes = Array.isArray(b.issueTypes) ? b.issueTypes.map((t) => ({ name: String(t.name || "").trim().slice(0, 20), role: String(t.role || "").slice(0, 30) })).filter((t) => t.name) : [];
    await DB.prepare("INSERT INTO settings(k,v) VALUES('workflow',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify({ stages, issueTypes })).run();
    await audit(env, me, "workflow", 0, "update", "", stages.map((s) => s.name).join(" → "), "");
    return json({ ok: true, workflow: { stages, issueTypes } });
  }
  if (p === "/workflow/template" && m === "POST") {
    if (!can(me, "role.manage")) return bad("只有老板或有授权的管理员能修改交付流程", 403);
    const roles = await loadRoles(env, true);
    const created = [];
    const baseOf = { gm: "manager" };
    for (const [key, name] of TEMPLATE_ROLES) if (!roles[key]) {
      const base = DEFAULT_PERMS[baseOf[key] || "sales"] || DEFAULT_PERMS.sales || {};
      roles[key] = { key, name, builtin: 0, perms: { ...base, ...(ROLE_PRESETS[key] || {}) } };
      created.push(name);
    }
    if (created.length) await saveRoles(env, roles);
    await DB.prepare("INSERT INTO settings(k,v) VALUES('workflow',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(JSON.stringify(DEFAULT_WORKFLOW)).run();
    await audit(env, me, "workflow", 0, "template", "", "载入推荐模板" + (created.length ? "，新建岗位：" + created.join("、") : ""), "");
    return json({ ok: true, created, workflow: DEFAULT_WORKFLOW });
  }

  /* ---------- 列表 ---------- */
  if (p === "/projects" && m === "GET") {
    const scope = url.searchParams.get("scope") || "mine";
    const stage = url.searchParams.get("stage") || "";
    const owner = Number(url.searchParams.get("owner")) || 0;
    const kw = (url.searchParams.get("q") || "").trim();
    const wf = await workflow(env);
    const where = ["p.status='active'"], args = [];
    if (scope === "mine") { where.push("(p.owner_id=? OR p.assignee_id=? OR p.created_by=? OR c.owner_id=?)"); args.push(me.id, me.id, me.id, me.id); }
    else if (!can(me, "project.view_all")) return bad("当前角色不能查看全部交付项目", 403);
    if (stage) { where.push("p.stage=?"); args.push(stage); }
    if (owner) { where.push("p.owner_id=?"); args.push(owner); }
    if (kw) { where.push("(p.name LIKE ? OR c.name LIKE ? OR p.ref_no LIKE ?)"); args.push(`%${kw}%`, `%${kw}%`, `%${kw}%`); }
    const rows = await q(`SELECT p.id,p.name,p.stage,p.status,p.due_date,p.next_step,p.updated_at,p.customer_id,p.owner_id,p.assignee_id,
        c.name cname, o.name owner_name, a.name assignee_name,
        (SELECT COUNT(*) FROM issues i WHERE i.project_id=p.id AND i.status<>'closed') open_issues,
        (SELECT COUNT(*) FROM issues i WHERE i.project_id=p.id AND i.status<>'closed' AND i.type LIKE '%补件%') open_parts,
        (SELECT MAX(planned_at) FROM project_nodes n WHERE n.project_id=p.id AND n.done_at IS NULL AND n.planned_at IS NOT NULL) next_plan,
        (SELECT COUNT(*) FROM project_nodes n WHERE n.project_id=p.id AND n.done_at IS NULL AND n.planned_at IS NOT NULL AND substr(n.planned_at,1,10)<?) overdue
      FROM projects p JOIN customers c ON c.id=p.customer_id
      LEFT JOIN users o ON o.id=p.owner_id LEFT JOIN users a ON a.id=p.assignee_id
      WHERE ${where.join(" AND ")} ORDER BY p.updated_at DESC, p.id DESC LIMIT 300`, new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), ...args).all();



    return json({ rows: (rows.results || []).map((r) => ({ ...r, stage_name: stageName(wf, r.stage) })), workflow: wf });
  }

  /* ---------- 创建（客户详情里发起） ---------- */
  let mm;
  if ((mm = p.match(/^\/customers\/(\d+)\/projects$/)) && m === "POST") {
    if (!can(me, "project.create")) return bad("当前角色没有「创建交付项目」权限", 403);
    const cid = Number(mm[1]);
    const c = await q("SELECT id,name,phone,owner_id FROM customers WHERE id=? AND deleted_at IS NULL", cid).first();
    if (!c) return bad("客户不存在或已在回收站", 404);
    const b = await body();
    const name = String(b.name || "").trim().slice(0, 40), addr = String(b.install_address || "").trim().slice(0, 120);
    const ownerId = Number(b.owner_id) || 0;
    if (!name) return bad("请填项目名称");
    if (!addr) return bad("请填安装地址");
    if (!ownerId) return bad("请选择交付负责人");
    if (!(await q("SELECT id FROM users WHERE id=? AND active=1", ownerId).first())) return bad("交付负责人不存在");
    const idem = String(req.headers.get("idem-key") || "").slice(0, 64);
    if (idem && (await q("SELECT id FROM projects WHERE idem_key=?", idem).first())) return json({ ok: true, duplicate: true, id: (await q("SELECT id FROM projects WHERE idem_key=?", idem).first()).id });
    const wf = await workflow(env);
    const now = nowCN();
    const due = b.due_date ? String(b.due_date).slice(0, 10) : null;
    const r = await q(`INSERT INTO projects(customer_id,name,install_address,ref_no,owner_id,stage,due_date,handover_note,assignee_id,workflow,idem_key,created_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid, name, addr, String(b.ref_no || "").trim().slice(0, 40) || null, ownerId, wf.stages[0].key, due,
      String(b.handover_note || "").trim().slice(0, 500) || null, ownerId, JSON.stringify(wf), idem || null, me.id, now, now).run();
    await q("UPDATE projects SET next_step=? WHERE id=?", wf.stages[0].name, Number(r.meta.last_row_id)).run();
    const id = Number(r.meta.last_row_id);
    if (b.drawing_key) {
      await q("INSERT INTO attachments(entity,entity_id,kind,version,key,mime,size,note,uploaded_by,uploaded_name,created_at) VALUES('project',?,'drawing',1,?,?,?,?,?,?,?)",
        id, String(b.drawing_key), b.drawing_mime || "image/jpeg", Number(b.drawing_size) || 0, "创建时上传", me.id, me.name, now).run();
      await q("UPDATE projects SET drawing_version=1, drawing_key=? WHERE id=?", String(b.drawing_key), id).run();
    }
    await q("INSERT INTO project_nodes(project_id,kind,note,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?)", id, "create", "创建交付项目" + (b.handover_note ? "：" + String(b.handover_note).slice(0, 200) : ""), me.id, me.name, now).run();
    await audit(env, me, "project", id, "create", c.name, name, "");
    try {
      const { emitEvent } = await import("./messaging.js");
      await emitEvent(env, { entity: "project", entity_id: id, project_id: id, customer_id: cid,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "create",
        summary: `创建交付项目：${name}`, to_val: wf.stages[0].name, next_step: wf.stages[0].name, created_at: now });
    } catch { }
    return json({ ok: true, id });
  }

  /* ---------- 单条 ---------- */
  if ((mm = p.match(/^\/projects\/(\d+)$/)) && m === "GET") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    const wf = parseWf(pr.workflow) || await workflow(env);
    const [nodes, atts, issues, accepts] = await Promise.all([
      q("SELECT * FROM project_nodes WHERE project_id=? ORDER BY id DESC", pr.id).all(),
      q("SELECT id,kind,version,key,mime,size,note,uploaded_name,created_at FROM attachments WHERE entity='project' AND entity_id=? ORDER BY id DESC", pr.id).all(),
      q("SELECT i.id,i.type,i.descr,i.status,i.assignee_id,i.due_at,i.part,i.qty,u.name assignee_name FROM issues i LEFT JOIN users u ON u.id=i.assignee_id WHERE i.project_id=? ORDER BY i.id DESC", pr.id).all(),
      q("SELECT * FROM acceptances WHERE project_id=? ORDER BY id DESC", pr.id).all(),
    ]);
    return json({ project: { ...pr, stage_name: stageName(wf, pr.stage), stage_index: idxOf(wf, pr.stage) }, workflow: wf,
      nodes: nodes.results || [], attachments: atts.results || [], issues: issues.results || [], acceptances: accepts.results || [] });
  }
  /* 登记验收记录（结案前必须有一条） */
  if ((mm = p.match(/^\/projects\/(\d+)\/acceptance$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.edit") && !can(me, "project.close")) return bad("当前角色没有登记验收的权限", 403);
    const b = await body();
    const result = String(b.result || "").trim().slice(0, 500);
    if (!result) return bad("请填写验收结果");
    const hasLegacy = b.has_legacy ? 1 : 0;
    const legacyNote = String(b.legacy_note || "").trim().slice(0, 300);
    if (hasLegacy && !legacyNote) return bad("带遗留问题请写明遗留说明");
    const now = nowCN();
    const r = await q(`INSERT INTO acceptances(project_id,at,confirmed_by,result,has_legacy,legacy_note,photo_key,by_id,by_name,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, pr.id, String(b.at || "").slice(0, 10) || now.slice(0, 10), String(b.confirmed_by || "").trim().slice(0, 40) || null,
      result, hasLegacy, legacyNote || null, String(b.photo_key || "").trim() || null, me.id, me.name, now).run();
    await audit(env, me, "project", pr.id, "acceptance", "", result, legacyNote);
    try { const { emitEvent } = await import("./messaging.js");
      await emitEvent(env, { entity: "project", entity_id: pr.id, project_id: pr.id, customer_id: pr.customer_id,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "acceptance",
        summary: `登记验收：${result}` + (hasLegacy ? `（遗留：${legacyNote}）` : ""), risk: hasLegacy ? 1 : 0, created_at: now });
    } catch { }
    return json({ ok: true, id: Number(r.meta.last_row_id) });
  }
  if ((mm = p.match(/^\/projects\/(\d+)$/)) && m === "PATCH") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.edit")) return bad("当前角色没有「编辑交付项目」权限", 403);
    const b = await body(); const sets = [], args = [];
    const str = (k, col, max) => { if (b[k] !== undefined) { sets.push(`${col}=?`); args.push(String(b[k]).trim().slice(0, max) || null); } };
    str("name", "name", 40); str("install_address", "install_address", 120); str("ref_no", "ref_no", 40); str("due_date", "due_date", 10); str("handover_note", "handover_note", 500);
    if (b.owner_id !== undefined) { const oid = Number(b.owner_id); if (!(await q("SELECT id FROM users WHERE id=? AND active=1", oid).first())) return bad("负责人不存在"); sets.push("owner_id=?"); args.push(oid); }
    if (!sets.length) return bad("没有要修改的内容");
    sets.push("updated_at=?"); args.push(nowCN());
    await q(`UPDATE projects SET ${sets.join(",")} WHERE id=?`, ...args, pr.id).run();
    await audit(env, me, "project", pr.id, "edit", pr.name, b.name ?? pr.name, "");
    return json({ ok: true });
  }
  if ((mm = p.match(/^\/projects\/(\d+)\/cancel$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.cancel")) return bad("当前角色没有「取消项目」权限", 403);
    const b = await body(); const reason = String(b.reason || "").trim();
    if (!reason) return bad("取消项目必须填写原因");
    const now = nowCN();
    await q("UPDATE projects SET status='cancelled', cancel_reason=?, updated_at=? WHERE id=?", reason.slice(0, 200), now, pr.id).run();
    await q("INSERT INTO project_nodes(project_id,kind,note,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?)", pr.id, "note", "取消项目：" + reason.slice(0, 200), me.id, me.name, now).run();
    await audit(env, me, "project", pr.id, "cancel", pr.name, "", reason);
    return json({ ok: true });
  }

  /* ---------- 阶段推进 / 更正 ---------- */
  if ((mm = p.match(/^\/projects\/(\d+)\/stage$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (pr.status !== "active") return bad("项目已取消，不能再推进");
    const wf = parseWf(pr.workflow) || await workflow(env);
    const b = await body();
    const to = String(b.to || ""), from = idxOf(wf, pr.stage), ti = idxOf(wf, to);
    if (ti < 0) return bad("目标阶段不存在");
    if (ti === from) return bad("项目已经在这个阶段");
    const forward = ti === from + 1;
    if (!forward && !can(me, "project.correct")) return bad("只有有「更正阶段」权限的人才能跳阶或回退", 403);
    if (!forward && !String(b.reason || "").trim()) return bad("跳阶或回退必须填写原因");
    if (!forward && !can(me, "project.advance")) return bad("当前角色没有「推进阶段」权限", 403);
    if (forward && !can(me, "project.advance")) return bad("当前角色没有「推进阶段」权限", 403);
    // 推进到已验收/结案这一步需要「结案」权限（管家默认具备）
    if (forward && ti === wf.stages.length - 1 && !can(me, "project.close") && !can(me, "project.correct")) return bad("当前角色没有「结案」权限", 403);
    const last0 = ti === wf.stages.length - 1;
    if (last0) {
      const o = await q("SELECT COUNT(*) n FROM issues WHERE project_id=? AND status<>'closed'", pr.id).first();
      if (o.n > 0) return bad(`还有 ${o.n} 个问题单没关闭，不能结案`);
      const ac = await q("SELECT COUNT(*) n FROM acceptances WHERE project_id=?", pr.id).first();
      if (!ac.n) return bad("结案前请先登记验收记录（验收时间、确认人、结果）");
    }
    const need = wf.stages[from]?.require;
    if (forward && need === "drawing" && !(await q("SELECT id FROM attachments WHERE entity='project' AND entity_id=? AND kind='drawing'", pr.id).first()))
      return bad(`「${stageName(wf, pr.stage)}」阶段必须先上传确认图纸及版本，才能推进`);
    const last = ti === wf.stages.length - 1;
    const assignee = Number(b.assignee_id) || (last ? 0 : pr.owner_id || 0);
    if (!last && !assignee) return bad("请选择下一步负责人");
    if (assignee && !(await q("SELECT id FROM users WHERE id=? AND active=1", assignee).first())) return bad("下一步负责人不存在");
    const now = nowCN(), note = String(b.note || "").trim().slice(0, 500), reason = String(b.reason || "").trim().slice(0, 200);
    const nextStep = String(b.next_step || "").trim().slice(0, 60) || stageName(wf, to);
    await q("UPDATE projects SET stage=?, assignee_id=?, next_step=?, updated_at=? WHERE id=?", to, last ? null : assignee, last ? null : nextStep, now, pr.id).run();
    await q("INSERT INTO project_nodes(project_id,kind,note,from_stage,to_stage,reason,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      pr.id, forward ? "stage" : "correct", note || null, pr.stage, to, reason || null, me.id, me.name, now).run();
    await audit(env, me, "project", pr.id, forward ? "stage" : "correct", stageName(wf, pr.stage), stageName(wf, to), reason || note);
    // 自动双推：推进到「到货类」阶段（该阶段默认岗位=后端 hw）时，若选了后端的人，自动生成一条「到货/五金」工单派给他，
    // 这样深化下单完成 → 管家接送装（主负责人）+ 后端接到货工单 同时亮起。
    const hwAssignee = Number(b.hw_assignee_id) || 0;
    let autoIssueId = 0;
    try {
      if (forward && wf.stages[ti]?.role === "hw" && hwAssignee && (await q("SELECT id FROM users WHERE id=? AND active=1", hwAssignee).first())) {
        const ir = await q(`INSERT INTO issues(project_id,type,descr,status,assignee_id,created_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?)`, pr.id, "到货/五金", `待跟进到货/五金（${stageName(wf, to)}）`, "assigned", hwAssignee, me.id, now, now).run();
        autoIssueId = Number(ir.meta.last_row_id);
        await q("INSERT INTO issue_logs(issue_id,action,actor_id,actor_name,note,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?)",
          autoIssueId, "create", me.id, me.name, "下单完成自动派给后端", null, "assigned", now).run();
      }
    } catch { /* 自动工单失败不影响推进 */ }
    // 事件 + 通知下一个岗位的人
    try {
      const { emitEvent, notify } = await import("./messaging.js");
      await emitEvent(env, { entity: "project", entity_id: pr.id, project_id: pr.id, customer_id: pr.customer_id,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: forward ? "stage" : "correct",
        summary: (forward ? "推进：" : "更正：") + stageName(wf, pr.stage) + " → " + stageName(wf, to) + (note ? "（" + note + "）" : ""),
        from_val: stageName(wf, pr.stage), to_val: stageName(wf, to),
        next_step: last ? null : nextStep, assignee_id: last ? null : assignee, risk: !forward && reason ? 1 : 0, created_at: now });
      if (!last && assignee) {
        await notify(env, { to_id: assignee, kind: "project_advance", project_id: pr.id,
          title: `${pr.name} → ${stageName(wf, to)}`, body: `${me.name} 把「${pr.name}」推进到「${stageName(wf, to)}」，下一步：${nextStep}`,
          next_step: "推进 / 处理", event_key: `project_advance:${pr.id}:${to}:${assignee}:${now}` });
      }
      if (autoIssueId && hwAssignee) {
        await notify(env, { to_id: hwAssignee, kind: "issue_pending", project_id: pr.id, issue_id: autoIssueId,
          title: `${pr.name} · 到货/五金`, body: `${me.name} 下单完成，请跟到货/补件`, next_step: "接单",
          event_key: `auto_hw:${autoIssueId}:${hwAssignee}` });
      }
    } catch { /* 事件/通知失败不影响主流程 */ }
    return json({ ok: true, stage: to, auto_issue_id: autoIssueId || null });
  }

  /* ---------- 送货 / 安装 计划与完成、备注 ---------- */
  if ((mm = p.match(/^\/projects\/(\d+)\/nodes$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.edit")) return bad("当前角色没有「编辑交付项目」权限", 403);
    const b = await body();
    const kind = String(b.kind || "");
    if (!["shipping", "install", "note"].includes(kind)) return bad("节点类型不对");
    const planned = b.planned_at ? String(b.planned_at).slice(0, 10) : null;
    const done = b.done_at ? String(b.done_at).slice(0, 10) : null;
    if (kind !== "note" && !planned && !done) return bad("计划日期和实际完成时间至少填一个");
    if (done && planned && done < planned) { /* 允许：提前完成 */ }
    const note = String(b.note || "").trim().slice(0, 500);
    if (kind === "note" && !note) return bad("备注不能为空");
    const now = nowCN();
    const r = await q("INSERT INTO project_nodes(project_id,kind,planned_at,done_at,note,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?,?,?)",
      pr.id, kind, planned, done, note || null, me.id, me.name, now).run();
    await q("UPDATE projects SET updated_at=? WHERE id=?", now, pr.id).run();
    await audit(env, me, "project", pr.id, kind, "", (planned || "") + (done ? " 完成 " + done : ""), note);
    try {
      const { emitEvent } = await import("./messaging.js");
      const label = { shipping: "送货", install: "安装", note: "备注" }[kind] || kind;
      const summary = kind === "note" ? `现场备注：${note}` :
        `${label}${done ? "已完成 " + done : ""}${planned ? (done ? "（计划 " + planned + "）" : "计划 " + planned) : ""}` + (note ? "：" + note : "");
      await emitEvent(env, { entity: "project", entity_id: pr.id, project_id: pr.id, customer_id: pr.customer_id,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "node_" + kind,
        summary, to_val: done ? "完成" : (planned || ""), created_at: now });
    } catch { }
    return json({ ok: true, id: Number(r.meta.last_row_id) });
  }

  /* ---------- 图纸新版本 ---------- */
  if ((mm = p.match(/^\/projects\/(\d+)\/drawings$/)) && m === "POST") {
    const pr = await loadProject(env, me, Number(mm[1]), can);
    if (!pr) return bad("项目不存在，或你没有权限查看", 404);
    if (!can(me, "project.drawing")) return bad("当前角色没有「发布确认图纸」权限", 403);
    const b = await body();
    const key = String(b.key || "");
    if (!key) return bad("请先上传图纸");
    if (!(await env.DB.prepare("SELECT key FROM photos WHERE key=? UNION SELECT photo_key FROM deliveries WHERE photo_key=?").bind(key, key).first())) return bad("图纸文件不存在，请重新上传");
    const reason = String(b.note || "").trim().slice(0, 200);
    if (pr.drawing_version > 0 && !reason) return bad("更新图纸必须写明变更原因");
    const now = nowCN(), ver = pr.drawing_version + 1;
    await q("INSERT INTO attachments(entity,entity_id,kind,version,key,mime,size,note,uploaded_by,uploaded_name,created_at) VALUES('project',?,'drawing',?,?,?,?,?,?,?,?)",
      pr.id, ver, key, b.mime || "image/jpeg", Number(b.size) || 0, reason || "首版", me.id, me.name, now).run();
    await q("UPDATE projects SET drawing_version=?, drawing_key=?, updated_at=? WHERE id=?", ver, key, now, pr.id).run();
    await q("INSERT INTO project_nodes(project_id,kind,note,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?)", pr.id, "drawing", `确认图纸 V${ver}` + (reason ? "：" + reason : ""), me.id, me.name, now).run();
    await audit(env, me, "project", pr.id, "drawing", pr.drawing_version ? `V${pr.drawing_version}` : "", `V${ver}`, reason);
    try {
      const { emitEvent } = await import("./messaging.js");
      await emitEvent(env, { entity: "project", entity_id: pr.id, project_id: pr.id, customer_id: pr.customer_id,
        actor_id: me.id, actor_name: me.name, actor_role: me.role, action: "drawing",
        summary: `确认图纸更新为 V${ver}` + (reason ? "（" + reason + "）" : ""),
        from_val: pr.drawing_version ? `V${pr.drawing_version}` : "", to_val: `V${ver}`, created_at: now });
    } catch { }
    return json({ ok: true, version: ver });
  }

  return null;
}
