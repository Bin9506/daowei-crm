-- 026 回填历史客户的成交金额 / 报价金额
-- 口径与 contracts.syncDeal、index.recalc 一致：成交金额 = 生效/变更/完成合同合计；报价金额 = 最新一张已确认报价单（多版本不累加）
UPDATE customers SET deal_amount = (SELECT COALESCE(SUM(amount),0) FROM contracts WHERE customer_id = customers.id AND status IN ('active','changed','done')) WHERE id IN (SELECT DISTINCT customer_id FROM contracts);
UPDATE customers SET quote_amount = COALESCE((SELECT total_amount FROM quote_sheets s WHERE s.customer_id = customers.id AND s.status = 'confirmed' ORDER BY id DESC LIMIT 1), 0) WHERE id IN (SELECT customer_id FROM quote_sheets WHERE status = 'confirmed');
