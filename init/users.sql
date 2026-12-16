-- 5 个登录账号（来自 seed.sql，口令哈希原样保留）
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (1,'laoban','老板','owner','lZFM0wtohvIEpJ/b51X2uiRawuZuFnuLmF4OUYNoHgs=','Jkqi/H7GcfYJTbwGJPAyOg==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (2,'dianzhang','店长','manager','Ax8xArdd50SQ47DrnfwDEmIKXppc6N+3J+kQPFW7YXQ=','ujym6HoL72c8IbjKRcqOWA==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (3,'zhangsan','张三','sales','z6e0wuc8BFzUF41ZrNBpDSmnPinsxUUN228QNBpBZM8=','aekFhcqP98KN6/2KmPmOXQ==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (4,'lisi','李四','sales','ojqoeKq1zNnQjZGw+a7K986a59Y9nYXWmDtDeitaOI8=','UD7rW7H+4kQrNnu3Q1AkPg==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (5,'wangwu','王五','sales','ZEvoQSHZvWWjqDiI14AidL59bNbi/1QBT+qHssVasyI=','p2xrUUTIxfN40RFjSNiLQg==',1,1,'2026-12-14T00:00:00+08:00');
INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (6,'admin','系统管理员','owner','GJ7Jy2FVT4fRwF9vcsmJYpqvrBxSUQiqcbmv0NYXnSY=','6jmmTwWzukCEyjHmYDICtQ==',1,1,'2026-12-14T00:00:00+08:00');
