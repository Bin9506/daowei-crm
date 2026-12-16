// 自检：accounts.txt 里的每个口令，按 SQL 里的 salt 重算哈希，必须与 SQL 里的 pass_hash 一致
import fs from "node:fs";
import crypto from "node:crypto";
const lines = fs.readFileSync("accounts.txt", "utf8").split(/\r?\n/).filter(l => l.includes("\t"));
const sqls = ["init/users.sql", "init/admin.sql", "seed.sql"].map(f => fs.readFileSync(f, "utf8")).join("\n");
let ok = 0;
for (const l of lines) {
  const [u, p] = l.split("\t");
  const m = sqls.match(new RegExp("VALUES \\(\\d+,'" + u + "','[^']*','[^']*','([^']*)','([^']*)'"));
  if (!m) { console.log(u, "MISSING"); continue; }
  const h = crypto.pbkdf2Sync(p, Buffer.from(m[2], "base64"), 100000, 32, "sha256").toString("base64");
  console.log(u, h === m[1] ? "OK" : "FAIL");
  if (h === m[1]) ok++;
}
console.log(`${ok}/${lines.length} 通过`);
process.exit(ok === lines.length && lines.length === 6 ? 0 : 1);
