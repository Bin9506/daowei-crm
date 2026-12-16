// 数据库初始化：
//   clean -> 建表 + 6 个登录账号（5 员工 + 系统管理员 admin），业务数据为空
//   seed  -> 建表 + 完整演示数据（15 客户 / 561,100 元），仅用于验收
// 注意：seed.sql 开头会 DELETE FROM users，所以 admin 要在它之后单独补。
import fs from "node:fs";
import path from "node:path";

export function ensureDatabase(db, { mode = "clean", baseDir }) {
  const read = (p) => fs.readFileSync(path.resolve(baseDir, p), "utf8");

  if (!db.tableExists("users")) db.exec(read("schema.sql"));

  if (mode === "seed" && db.count("customers") === 0) db.exec(read("seed.sql"));

  if (db.count("users") === 0) db.exec(read("init/users.sql"));

  if (!db.hasUser("admin")) db.exec(read("init/admin.sql"));
}
