// 财务模块：最小字段应收/收款视图 + 收款归属订单 + 合同金额 + 退款申请/审批/执行
// 权限：finance.view 看应收/流水；finance.refund 发起退款；finance.approve 审批退款；deal.pay 登记收款
import { notify, usersByRole } from "./messaging.js";

export async function financeRoutes(ctx) {
  const { env, url, p, m, me, body, can, bad, json, audit, nowCN } = ctx;
  const DB = env.DB;
  const q = (sql, ...a) => DB.prepare(sql).bind(...a);
  const canView = () => can(me, "finance.view") || can(me, "finance.approve") || can(me, "finance.refund");

  /* 财务总览：项目合同/已收/欠款 + 未归属收款 + 退款申请 */
  if (p === "/finance/overview" && m === "GET") {
    if (!canView()) return bad("当前角色没有财务查看权限", 403);
    const rows = (await q(`SELECT p.id,p.name,p.status,p.stage,p.contract_amount,
        c.id customer_id,c.name customer_name,c.code customer_code,
        COALESCE((SELECT SUM(amount) FROM payments WHERE project_id=p.id),0) paid
      FROM projects p JOIN customers c ON c.id=p.customer_id
      ORDER BY CASE WHEN p.status='active' THEN 0 ELSE 1 END, p.id DESC LIMIT 300`).all()).results || [];
    const projects = rows.map(r => {
      const contract = Number(r.contract_amount || 0), paid = Number(r.paid || 0);
      return { ...r, contract_amount: contract, paid, balance: contract > 0 ? Math.max(0, contract - paid) : Math.max(0, -paid) };
    });
    const unassigned = (await q(`SELECT pay.id,pay.customer_id,c.name customer_name,c.code customer_code,pay.pay_date,pay.amount,pay.method,pay.kind,pay.note,pay.created_at
      FROM payments pay JOIN customers c ON c.id=pay.customer_id WHERE pay.project_id IS NULL ORDER BY pay.id DESC LIMIT 200`).all()).results || [];
    const refunds = (await q(`SELECT r.*,c.name customer_name,p.name project_name
      FROM refund_requests r LEFT JOIN customers c ON c.id=r.customer_id LEFT JOIN projects p ON p.id=r.project_id
      ORDER BY r.id DESC LIMIT 100`).all()).results || [];
    const active = projects.filter(r => r.status === 'active');
    const summary = {
      contracts: active.reduce((a, r) => a + (r.contract_amount || 0), 0),
      paid: active.reduce((a, r) => a + (r.paid || 0), 0),
      balance: active.reduce((a, r) => a + (r.balance || 0), 0),
      pendingRefunds: refunds.filter(r => r.status === 'pending').length,
      approvedRefunds: refunds.filter(r => r.status === 'approved').length,
    };
    return json({ projects, unassigned, refunds, summary });
  }

  /* 某订单/客户的收款流水（最小字段） */
  if (p === "/finance/payments" && m === "GET") {
    if (!canView()) return bad("当前角色没有财务查看权限", 403);
    const pid = Number(url.searchParams.get("project_id")) || 0;
    const cid = Number(url.searchParams.get("customer_id")) || 0;
    const w = pid ? " AND pay.project_id=?" : (cid ? " AND pay.customer_id=?" : "");
    const args = pid ? [pid] : (cid ? [cid] : []);
    const rows = (await q(`SELECT pay.id,pay.customer_id,pay.project_id,pay.pay_date,pay.amount,pay.method,pay.kind,pay.note,pay.created_at,
        c.name customer_name, p.name project_name
      FROM payments pay JOIN customers c ON c.id=pay.customer_id LEFT JOIN projects p ON p.id=pay.project_id
      WHERE 1=1${w} ORDER BY pay.id DESC LIMIT 300`, ...args).all()).results || [];
    return json({ rows });
  }

  /* 设置订单合同金额 */
  if (p === "/finance/contract" && m === "POST") {
    if (!canView()) return bad("当前角色没有财务查看权限", 403);
    const b = await body();
    const pid = Number(b.project_id) || 0;
    const amt = Number(b.contract_amount);
    if (!pid) return bad("缺少订单");
    if (Number.isNaN(amt) || amt < 0) return bad("合同金额不合法");
    const pr = await q("SELECT id,contract_amount FROM projects WHERE id=?", pid).first();
    if (!pr) return bad("订单不存在", 404);
    await q("UPDATE projects SET contract_amount=?, updated_at=? WHERE id=?", amt, nowCN(), pid).run();
    await audit(env, me, "project", pid, "contract_amount", pr.contract_amount == null ? "" : String(pr.contract_amount), String(amt), "");
    return json({ ok: true });
  }

  /* 收款归属到订单（历史未归属收款不猜测，由财务明确分配） */
  let pm = p.match(/^\/finance\/payments\/(\d+)\/assign$/);
  if (pm && m === "POST") {
    const payId = Number(pm[1]);
    if (!canView() && !can(me, "user.manage")) return bad("当前角色没有财务查看权限", 403);
    const b = await body();
    const pid = Number(b.project_id) || 0;
    if (!pid) return bad("请选择订单");
    const pay = await q("SELECT * FROM payments WHERE id=?", payId).first();
    if (!pay) return bad("收款记录不存在", 404);
    const pr = await q("SELECT id,customer_id,name FROM projects WHERE id=?", pid).first();
    if (!pr) return bad("订单不存在", 404);
    if (pr.customer_id !== pay.customer_id) return bad("订单不属于该收款的客户");
    await q("UPDATE payments SET project_id=? WHERE id=?", pid, payId).run();
    await audit(env, me, "payment", payId, "assign", "", pr.name, "收款归属订单");
    return json({ ok: true });
  }

  /* 财务登记收款（按订单）：复用最小字段，不要求客户详情权限 */
  if (p === "/finance/payment" && m === "POST") {
    if (!can(me, "deal.pay")) return bad("当前角色没有「登记收款」权限", 403);
    const b = await body();
    const pid = Number(b.project_id) || 0;
    const amount = Number(b.amount);
    if (!pid) return bad("请选择订单");
    if (!amount) return bad("金额必填");
    const pr = await q("SELECT id,customer_id,name FROM projects WHERE id=?", pid).first();
    if (!pr) return bad("订单不存在", 404);
    const cnt = await q("SELECT COUNT(*) n FROM payments WHERE customer_id=?", pr.customer_id).first();
    await q("INSERT INTO payments(customer_id,project_id,seq,pay_date,amount,method,kind,proof_key,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      pr.customer_id, pid, (cnt?.n || 0) + 1, String(b.pay_date || "").slice(0, 10) || nowCN().slice(0, 10), amount,
      String(b.method || "银行转账").slice(0, 20), String(b.kind || "收款").slice(0, 20), String(b.proof_key || "") || null, String(b.note || "").slice(0, 200), nowCN()).run();
    await q("UPDATE customers SET paid_amount=(SELECT COALESCE(SUM(amount),0) FROM payments WHERE customer_id=?), updated_at=? WHERE id=?", pr.customer_id, nowCN(), pr.customer_id).run();
    await audit(env, me, "payment", pid, "finance_payment", "", amount, String(b.kind || "收款"));
    return json({ ok: true });
  }

  /* 发起退款申请 */
  if (p === "/finance/refund-request" && m === "POST") {
    if (!can(me, "finance.refund")) return bad("当前角色没有「发起退款申请」权限", 403);
    const b = await body();
    const pid = Number(b.project_id) || 0;
    const amount = Number(b.amount);
    if (!(amount > 0)) return bad("退款金额必须大于 0");
    const reason = String(b.reason || "").trim().slice(0, 300);
    if (!reason) return bad("请填写退款原因");
    let pr = null;
    if (pid) { pr = await q("SELECT id,customer_id,name FROM projects WHERE id=?", pid).first(); if (!pr) return bad("订单不存在", 404); }
    const cid = pr ? pr.customer_id : (Number(b.customer_id) || 0);
    if (!cid) return bad("缺少客户/订单");
    if (!pr) { const c = await q("SELECT id FROM customers WHERE id=?", cid).first(); if (!c) return bad("客户不存在", 404); }
    const now = nowCN();
    const r = await q("INSERT INTO refund_requests(customer_id,project_id,payment_id,amount,reason,status,requested_by,requested_name,requested_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      cid, pid || null, Number(b.payment_id) || null, amount, reason, "pending", me.id, me.name, now, now).run();
    const id = Number(r.meta.last_row_id);
    await audit(env, me, "refund", id, "request", "", amount, reason);
    try {
      const approvers = await usersByRole(env, ["owner", "manager"]);
      for (const u of approvers) await notify(env, { to_id: u.id, kind: "refund_request", title: `待审批退款 ¥${amount}`, body: `${me.name} 发起退款申请：${reason}`, next_step: "审批退款", event_key: `refund_req:${id}:${u.id}` });
    } catch { }
    return json({ ok: true, id });
  }

  /* 退款审批 / 拒绝 / 执行 */
  let rm = p.match(/^\/finance\/refunds\/(\d+)\/(approve|reject|execute)$/);
  if (rm && m === "POST") {
    const id = Number(rm[1]), act = rm[2];
    const rf = await q("SELECT * FROM refund_requests WHERE id=?", id).first();
    if (!rf) return bad("退款申请不存在", 404);
    const b = await body();
    const now = nowCN();
    if (act === "approve" || act === "reject") {
      if (!can(me, "finance.approve")) return bad("当前角色没有「审批退款」权限", 403);
      if (rf.status !== "pending") return bad(`该退款申请已是「${rf.status}」状态`);
      const note = String(b.note || "").trim().slice(0, 200);
      if (act === "reject" && !note) return bad("拒绝请填写原因");
      await q("UPDATE refund_requests SET status=?, approved_by=?, approved_name=?, approved_at=?, approve_note=? WHERE id=?",
        act === "approve" ? "approved" : "rejected", me.id, me.name, now, note, id).run();
      await audit(env, me, "refund", id, act, "", act === "approve" ? "approved" : "rejected", note);
      if (rf.requested_by && rf.requested_by !== me.id) {
        try { await notify(env, { to_id: rf.requested_by, kind: "refund_" + act, title: act === "approve" ? `退款已批准 ¥${rf.amount}` : `退款被拒绝 ¥${rf.amount}`, body: note || "", next_step: act === "approve" ? "执行退款" : "知悉", event_key: `refund_${act}:${id}:${rf.requested_by}` }); } catch { }
      }
      return json({ ok: true, status: act === "approve" ? "approved" : "rejected" });
    }
    if (act === "execute") {
      if (!can(me, "finance.approve") && !can(me, "finance.refund")) return bad("当前角色没有执行退款的权限", 403);
      if (rf.status !== "approved") return bad(`只有已批准的退款才能执行（当前：${rf.status}）`);
      await q("INSERT INTO payments(customer_id,project_id,seq,pay_date,amount,method,kind,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        rf.customer_id, rf.project_id || null, 0, now.slice(0, 10), -Math.abs(Number(rf.amount)), "退款", "退款", `退款申请#${id}：${rf.reason || ""}`, now).run();
      await q("UPDATE customers SET paid_amount=(SELECT COALESCE(SUM(amount),0) FROM payments WHERE customer_id=?), updated_at=? WHERE id=?", rf.customer_id, now, rf.customer_id).run();
      await q("UPDATE refund_requests SET status='executed', executed_by=?, executed_name=?, executed_at=? WHERE id=?", me.id, me.name, now, id).run();
      await audit(env, me, "refund", id, "execute", "approved", "executed", "冲销收款 ¥" + rf.amount);
      if (rf.requested_by && rf.requested_by !== me.id) { try { await notify(env, { to_id: rf.requested_by, kind: "refund_executed", title: `退款已执行 ¥${rf.amount}`, body: "已冲销对应收款", next_step: "知悉", event_key: `refund_exec:${id}:${rf.requested_by}` }); } catch { } }
      return json({ ok: true, status: "executed" });
    }
  }

  return null;
}
