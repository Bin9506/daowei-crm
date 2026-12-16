// 重新生成 6 个初始账号的口令：写 accounts.txt（明文，仅本地，已 gitignore），
// 并同步 init/users.sql、init/admin.sql、seed.sql 里的 pass_hash/salt。
// 用法：node tools/gen-accounts.mjs && node tools/verify-accounts.mjs
import fs from "node:fs";
import crypto from "node:crypto";

const ACCOUNTS = [
  [1, "laoban", "老板", "owner"],
  [2, "dianzhang", "店长", "manager"],
  [3, "zhangsan", "张三", "sales"],
  [4, "lisi", "李四", "sales"],
  [5, "wangwu", "王五", "sales"],
  [6, "admin", "系统管理员", "owner"],
];
const CHARS = "abcdefghjkmnpqrstuvwxyz23456789"; // 去掉易混的 0/o/1/l/i
const b64 = (b) => b.toString("base64");
const newPw = () => Array.from({ length: 10 }, () => CHARS[crypto.randomInt(CHARS.length)]).join("");

const rows = ACCOUNTS.map(([id, username, name, role]) => {
  const pw = newPw(), salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(pw, salt, 100000, 32, "sha256");
  return { id, username, name, role, pw, hash: b64(hash), salt: b64(salt) };
});

// accounts.txt：保持原格式（用户名 \t 口令 \t 姓名 \t 角色说明）
const desc = { 1: "owner", 2: "manager", 3: "sales", 4: "sales", 5: "sales", 6: "owner级（内置，勿删）" };
fs.writeFileSync("accounts.txt",
  "# 初始账号（首次登录后请改密码）\n\n" +
  rows.map(r => `${r.username}\t${r.pw}\t${r.name}\t${desc[r.id]}`).join("\n") + "\n");

const sql = (r) => `INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES (${r.id},'${r.username}','${r.name}','${r.role}','${r.hash}','${r.salt}',1,1,'2026-12-14T00:00:00+08:00');`;

for (const file of ["init/users.sql", "init/admin.sql", "seed.sql"]) {
  let text = fs.readFileSync(file, "utf8");
  let n = 0;
  text = text.replace(/^INSERT INTO users\(id,username,name,role,pass_hash,salt,must_change,active,created_at\) VALUES \((\d+),'[^']*'[^\n]*$/gm,
    (m, id) => { const r = rows.find(x => x.id === Number(id)); if (!r) return m; n++; return sql(r); });
  if (n === 0) throw new Error(`${file} 里没找到 users 行`);
  fs.writeFileSync(file, text, "utf8");
  console.log(`${file}: 更新 ${n} 行`);
}
console.log(`accounts.txt: ${rows.length} 个账号，新口令已写入（不要提交到仓库）`);
