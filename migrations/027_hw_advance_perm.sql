-- 027 给已存在的「后端(hw)」岗位补「推进阶段」权限
-- 背景：待到货→已到货→待安装 由后端推进；旧库 hw 角色只有 issue.handle，订单会卡在后端、交不到交付。
-- 只补缺失/为 0 的 hw 角色，不动其它角色；可重复执行。
UPDATE settings SET v = (
  SELECT json_group_array(
    CASE WHEN json_extract(j.value, '$.key') = 'hw'
              AND COALESCE(json_extract(j.value, '$.perms."project.advance"'), 0) = 0
         THEN json_set(j.value, '$.perms."project.advance"', 1)
         ELSE j.value END)
  FROM json_each(settings.v) j
) WHERE k = 'roles' AND json_valid(v);
