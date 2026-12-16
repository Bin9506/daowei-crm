"""从 01_客户流转_导入包.xlsx 生成 D1 的 seed.sql（含用户口令哈希）。
用法: uv run --quiet --with openpyxl python scripts/gen_seed.py
"""
import base64, hashlib, os, random, secrets, string, sys
from datetime import datetime, date

import openpyxl

XLSX = r"C:/Users/Robin/Desktop/飞书CRM/01_客户流转_导入包.xlsx"
OUT = os.path.join(os.path.dirname(__file__), "..", "seed.sql")
ACC = os.path.join(os.path.dirname(__file__), "..", "accounts.txt")

STAGES = ["新增客户", "意向客户", "方案报价", "定金客户", "方案深化", "成交客户", "方案下单", "落地交付安装"]
RANK = {s: i + 1 for i, s in enumerate(STAGES)}

USERS = [  # username, name, role
    ("laoban", "老板", "owner"),
    ("dianzhang", "店长", "manager"),
    ("zhangsan", "张三", "sales"),
    ("lisi", "李四", "sales"),
    ("wangwu", "王五", "sales"),
]


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(round(float(v), 2)) if isinstance(v, float) else str(v)
    s = str(v).replace("'", "''")
    return f"'{s}'"


def d(v):
    """统一成 YYYY-MM-DD"""
    if v is None or v == "":
        return None
    if isinstance(v, (datetime, date)):
        return v.strftime("%Y-%m-%d")
    s = str(v).strip().replace("/", "-").replace(".", "-")
    try:
        return datetime.fromisoformat(s[:19]).strftime("%Y-%m-%d")
    except Exception:
        return s[:10]


def num(v):
    try:
        return float(v or 0)
    except Exception:
        return 0.0


def clean_tags(v):
    if not v:
        return None
    raw = str(v)
    for sep in ["，", "/", "、"]:
        raw = raw.replace(sep, ",")
    out = []
    for p in raw.split(","):
        p = p.strip()
        if p and p not in out and len(p) <= 12:
            out.append(p)
    return ",".join(out) or None


def load(sheet):
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    ws = wb[sheet]
    rows = list(ws.iter_rows(values_only=True))
    head = [str(h).strip() if h else "" for h in rows[0]]
    return [dict(zip(head, r)) for r in rows[1:] if any(r)]


def hash_pw(pw, salt_b):
    return base64.b64encode(hashlib.pbkdf2_hmac("sha256", pw.encode(), salt_b, 100000, 32)).decode()


def main():
    cust = load("客户主表")
    quotes = load("报价明细")
    pays = load("收款登记")
    fus = load("跟进记录")
    dls = load("交付记录")

    lines = ["-- 自动生成，勿手改", "DELETE FROM followups; DELETE FROM deliveries; DELETE FROM payments; DELETE FROM quotes; DELETE FROM customers; DELETE FROM users; DELETE FROM audit; DELETE FROM sessions;"]

    acc = ["# 初始账号（首次登录后请改密码）", ""]
    uid = {}
    for i, (un, nm, role) in enumerate(USERS, start=1):
        pw = "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(8))
        salt = secrets.token_bytes(16)
        uid[nm] = i
        acc.append(f"{un}\t{pw}\t{nm}\t{role}")
        lines.append(
            "INSERT INTO users(id,username,name,role,pass_hash,salt,must_change,active,created_at) VALUES "
            f"({i},{q(un)},{q(nm)},{q(role)},{q(hash_pw(pw, salt))},{q(base64.b64encode(salt).decode())},1,1,'2026-12-14T00:00:00+08:00');"
        )
    open(ACC, "w", encoding="utf-8").write("\n".join(acc) + "\n")

    code2id = {}
    for i, r in enumerate(cust, start=1):
        code = str(r.get("客户编号") or f"C{i:04d}")
        code2id[code] = i
        stage = str(r.get("主阶段") or "新增客户").strip()
        rank = RANK.get(stage, 1)
        tags = clean_tags(r.get("客户标签"))
        phone = str(r.get("联系电话") or "").strip()
        # 导入包里的号码是脱敏的（138****2311），直接落库会让撞单永远查不到；
        # 演示数据统一换成同前缀的完整假号，规则：phone_norm = 号码里的全部数字。
        if "*" in phone or len("".join(c for c in phone if c.isdigit())) < 11:
            head = "".join(c for c in phone if c.isdigit())[:3] or "139"
            phone = head + f"{38000000 + i:08d}"
        pn = "".join(ch for ch in phone if ch.isdigit())
        lines.append(
            "INSERT INTO customers(id,code,name,phone,phone_norm,address,channel,stage,stage_rank,max_rank,pool,owner_id,"
            "created_at,last_follow_at,next_follow_at,quote_amount,deal_amount,paid_amount,tags,note,updated_at) VALUES ("
            f"{i},{q(code)},{q(str(r.get('客户姓名') or '').strip())},{q(phone)},{q(pn)},{q(r.get('小区/地址'))},"
            f"{q(r.get('渠道'))},{q(stage)},{rank},{rank},{q(r.get('池状态') or '正常')},{uid.get(str(r.get('负责人')).strip(), 'NULL')},"
            f"{q(d(r.get('录入日期')) + 'T00:00:00+08:00' if d(r.get('录入日期')) else '2026-12-01T00:00:00+08:00')},"
            f"{q(d(r.get('最后跟进日期')) + 'T00:00:00+08:00' if d(r.get('最后跟进日期')) else None)},"
            f"{q(d(r.get('下次跟进日期')) + 'T00:00:00+08:00' if d(r.get('下次跟进日期')) else None)},"
            f"{num(r.get('报价金额'))},{num(r.get('成交金额'))},{num(r.get('已收款金额'))},{q(tags)},{q(r.get('备注'))},"
            "'2026-12-14T00:00:00+08:00');"
        )

    for i, r in enumerate(quotes, start=1):
        cid = code2id.get(str(r.get("客户编号") or "").strip())
        if not cid:
            continue
        qty, price = num(r.get("数量")), num(r.get("单价"))
        amount = num(r.get("金额")) or round(qty * price, 2)
        lines.append(
            "INSERT INTO quotes(id,customer_id,seq,category,name,spec,qty,price,amount,note,created_at) VALUES ("
            f"{i},{cid},{int(num(r.get('序号')))},{q(r.get('类别'))},{q(r.get('项目名称'))},{q(r.get('规格/尺寸'))},"
            f"{qty},{price},{amount},{q(r.get('备注'))},'2026-12-14T00:00:00+08:00');"
        )

    for i, r in enumerate(pays, start=1):
        cid = code2id.get(str(r.get("客户编号") or "").strip())
        if not cid:
            continue
        lines.append(
            "INSERT INTO payments(id,customer_id,seq,pay_date,amount,method,kind,note,created_at) VALUES ("
            f"{i},{cid},{int(num(r.get('期次')) or i)},{q(d(r.get('收款日期')))},{num(r.get('收款金额'))},"
            f"{q(r.get('收款方式'))},{q(r.get('收款类型'))},{q(r.get('备注'))},'2026-12-14T00:00:00+08:00');"
        )

    for i, r in enumerate(fus, start=1):
        cid = code2id.get(str(r.get("客户编号") or "").strip())
        if not cid:
            continue
        who = uid.get(str(r.get("跟进人") or "").strip(), "NULL")
        eff = 1 if str(r.get("是否有效跟进") or "是").strip() == "是" else 0
        at = d(r.get("跟进日期")) or "2026-12-01"
        lines.append(
            "INSERT INTO followups(id,customer_id,at,method,content,next_action,user_id,effective,created_at) VALUES ("
            f"{i},{cid},{q(at + 'T00:00:00+08:00')},{q(r.get('跟进方式'))},{q(r.get('跟进内容'))},"
            f"{q(r.get('下一步动作'))},{who},{eff},{q(at + 'T00:00:00+08:00')});"
        )

    for i, r in enumerate(dls, start=1):
        cid = code2id.get(str(r.get("客户编号") or "").strip())
        if not cid:
            continue
        lines.append(
            "INSERT INTO deliveries(id,customer_id,at,times,kind,note,checker,created_at) VALUES ("
            f"{i},{cid},{q(d(r.get('进场日期')) + 'T00:00:00+08:00' if d(r.get('进场日期')) else None)},"
            f"{int(num(r.get('交付次数')) or 1)},{q(r.get('交付类型'))},{q(r.get('情况说明'))},{q(r.get('验收人'))},"
            "'2026-12-14T00:00:00+08:00');"
        )

    lines.append("INSERT INTO audit(at,actor_id,actor_name,entity,entity_id,action,from_val,to_val,reason) VALUES "
                 "('2026-12-14T00:00:00+08:00',1,'老板','system',0,'seed','','','初始导入');")
    open(OUT, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(f"seed.sql 生成完毕: {len(lines)} 条语句 / 客户 {len(cust)} / 报价 {len(quotes)} / 收款 {len(pays)} / 跟进 {len(fus)} / 交付 {len(dls)}")
    print("账号见 accounts.txt")


if __name__ == "__main__":
    main()
