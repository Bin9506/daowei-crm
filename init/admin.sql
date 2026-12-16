-- 系统管理员（seed.sql 会清空 users，所以单独补）
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (6,'admin','系统管理员','owner','6WvPaX6bO5GgDmKtCfOagM5FQkhUEJLPjtofDsLCZiw=','7+e+fQ7VcRoK151fqQZEIw==',1,1,'2026-12-14T00:00:00+08:00');
