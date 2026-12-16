-- 5 个登录账号（来自 seed.sql，口令哈希原样保留）
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (1,'laoban','老板','owner','wHqrqTh6yfcYzXi5V5WFhwimhM7X53JAaPcrOOqC/C0=','mbw9meoTvflqZwDz6iBJgw==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (2,'dianzhang','店长','manager','ihezC4Kfq+CdKV3qDxPsJ2fmgM74jB82pcmH1WL9Ug4=','PyR8tNHQHpqGoHmfEfBTFA==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (3,'zhangsan','张三','sales','aqfRktmUKTH31uO4gnflZuzwOMrkdL1pFwr3xWYRJP4=','mRkH9dv97FGZDkCK+PeH8g==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (4,'lisi','李四','sales','FrJQaXq/bD5wPYc8obWNGTkG755B6iSXSmod05bzeG4=','XN3sM3pgusfdO+slZMuBiQ==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (5,'wangwu','王五','sales','DPJM1gxWYNAfk1WmD+Blv5hg+Y1ua4KGl8GucVKdQnM=','mt/dPuw/HzaJ09tIhGs/VQ==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (6,'admin','系统管理员','owner','6WvPaX6bO5GgDmKtCfOagM5FQkhUEJLPjtofDsLCZiw=','7+e+fQ7VcRoK151fqQZEIw==',1,1,'2026-12-14T00:00:00+08:00');
