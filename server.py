# -*- coding: utf-8 -*-
"""
海鲸电竞 · 英雄联盟线上陪练下单系统
纯 Python 标准库实现：HTTP 服务 + SQLite 数据库 + REST API + 静态资源托管
运行：python server.py   然后浏览器打开 http://127.0.0.1:8899
"""
import os
import re
import json
import time
import socket
import base64
import sqlite3
import hashlib
import secrets
import datetime
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOAD_DIR = os.path.join(WEB_DIR, "uploads")
DB_PATH = os.path.join(DATA_DIR, "haijing.db")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)

DB_LOCK = threading.Lock()

# ---------------------------------------------------------------- 业务常量
MODES = [
    {"id": "aram", "name": "普通乱斗", "desc": "极地大乱斗 · 一条线团战到底", "factor": 1.0, "icon": "❄️"},
    {"id": "hexaram", "name": "海克斯乱斗", "desc": "海克斯强化 · 随机符文爽局", "factor": 1.0, "icon": "⚡"},
    {"id": "ranked", "name": "召唤师峡谷排位", "desc": "单双排冲分 · 高分段带躺", "factor": 1.0, "icon": "🏆"},
    {"id": "normal", "name": "召唤师峡谷匹配", "desc": "休闲匹配 · 边玩边教学", "factor": 1.0, "icon": "🎮"},
    {"id": "flex", "name": "灵活组排", "desc": "五人灵活 · 全程语音指挥", "factor": 1.0, "icon": "🧩"},
]
MODE_MAP = {m["id"]: m for m in MODES}

DEFAULT_SETTINGS = {
    "store_name": "海鲸电竞",
    "manager_name": "林海",
    "manager_title": "海鲸电竞 · 总店长",
    "share_rate": "0.8",
    "deduct_enabled": "1",
    "deduct_rate": "0.2",
    "mode_deduct": "{}",
    "auto_settle": "1",
    "announcement": "本店全部陪练均实名认证、段位截图审核；下单后 3 分钟内自动派单，服务完成即时结算到陪玩钱包。",
    "service_qq": "800138001",
    "hotline": "400-8899-777",
}


def now_str(offset_minutes=0):
    t = datetime.datetime.now() + datetime.timedelta(minutes=offset_minutes)
    return t.strftime("%Y-%m-%d %H:%M:%S")


def gen_no(prefix="HJ"):
    return prefix + datetime.datetime.now().strftime("%y%m%d%H%M%S") + str(secrets.randbelow(900) + 100)


def mode_deduct_rate(cfg, mode):
    """模式抽成：按订单模式额外抽的比例（店长后台可改，缺省 0）"""
    if not mode:
        return 0.0
    try:
        d = json.loads(cfg.get("mode_deduct") or "{}")
    except Exception:
        return 0.0
    if not isinstance(d, dict):
        return 0.0
    try:
        v = float(d.get(mode, 0) or 0)
    except Exception:
        return 0.0
    return min(max(v, 0.0), 0.9)


def effective_share(booster_row, cfg, mode=None):
    """结算分成：关闭平台扣点时陪玩全额到手；开启时按该陪玩分成（缺省用全店扣点），再按模式抽成二次扣除"""
    if not int(cfg.get("deduct_enabled", 1)):
        return 1.0
    if booster_row is not None and "share_rate" in booster_row.keys():
        base = float(booster_row["share_rate"])
    else:
        base = round(1 - float(cfg.get("deduct_rate", 0.2)), 4)
    if mode:
        base = base * (1 - mode_deduct_rate(cfg, mode))
    return round(min(max(base, 0.0), 1.0), 4)


# ---------------------------------------------------------------- 数据库
def conn():
    c = sqlite3.connect(DB_PATH, timeout=15)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    return c


SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  pwd TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL,
  nickname TEXT NOT NULL,
  avatar TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  balance REAL DEFAULT 0,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS boosters(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE NOT NULL,
  gender TEXT DEFAULT 'male',
  level TEXT DEFAULT '',
  game_id TEXT DEFAULT '',
  price REAL DEFAULT 30,
  modes TEXT DEFAULT '["aram"]',
  heroes TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  intro TEXT DEFAULT '',
  voice TEXT DEFAULT '',
  online INTEGER DEFAULT 0,
  selling INTEGER DEFAULT 1,
  rating REAL DEFAULT 5.0,
  order_count INTEGER DEFAULT 0,
  good_rate REAL DEFAULT 100,
  share_rate REAL DEFAULT 0.8,
  status TEXT DEFAULT 'pending',
  real_name TEXT DEFAULT '',
  id_card TEXT DEFAULT '',
  wechat TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  cert_level_img TEXT DEFAULT '',
  cert_id_img TEXT DEFAULT '',
  submitted_at TEXT DEFAULT '',
  reviewed_at TEXT DEFAULT '',
  review_note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT UNIQUE,
  boss_id INTEGER NOT NULL,
  booster_id INTEGER,
  mode TEXT NOT NULL,
  mode_name TEXT NOT NULL,
  hours REAL DEFAULT 1,
  amount REAL DEFAULT 0,
  status TEXT DEFAULT 'pending',
  note TEXT DEFAULT '',
  created_at TEXT,
  playing_at TEXT DEFAULT '',
  done_at TEXT DEFAULT '',
  settled_at TEXT DEFAULT '',
  settle_amount REAL DEFAULT 0,
  platform_fee REAL DEFAULT 0,
  rating INTEGER DEFAULT 0,
  review TEXT DEFAULT '',
  remark TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS wallet_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  remark TEXT DEFAULT '',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS settlements(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booster_id INTEGER NOT NULL,
  order_id INTEGER NOT NULL,
  order_no TEXT,
  amount REAL NOT NULL,
  platform_fee REAL NOT NULL,
  status TEXT DEFAULT 'paid',
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS voice_cards(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booster_id INTEGER UNIQUE NOT NULL,
  audio_url TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  voice_tags TEXT DEFAULT '',
  intro_line TEXT DEFAULT '',
  duration INTEGER DEFAULT 0,
  plays INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  status TEXT DEFAULT 'on',
  updated_at TEXT DEFAULT ''
);
"""


def add_balance(c, user_id, amount, log_type, remark):
    row = c.execute("SELECT balance FROM users WHERE id=?", (user_id,)).fetchone()
    bal = round((row["balance"] if row else 0) + amount, 2)
    c.execute("UPDATE users SET balance=? WHERE id=?", (bal, user_id))
    c.execute(
        "INSERT INTO wallet_logs(user_id,type,amount,balance_after,remark,created_at) VALUES(?,?,?,?,?,?)",
        (user_id, log_type, round(amount, 2), bal, remark, now_str()),
    )
    return bal


def seed():
    c = conn()
    with c:
        c.executescript(SCHEMA)
        for k, v in DEFAULT_SETTINGS.items():
            c.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))
        if c.execute("SELECT COUNT(*) n FROM users").fetchone()["n"] > 0:
            return
        # 店长
        salt = secrets.token_hex(8)
        c.execute(
            "INSERT INTO users(username,pwd,salt,role,nickname,avatar,phone,balance,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            ("manager", hashlib.pbkdf2_hmac("sha256", b"123456", bytes.fromhex(salt), 120000).hex(),
             salt, "manager", "林海", "/assets/p2.jpg", "13800000000", 0, now_str()),
        )
        # 老板
        salt = secrets.token_hex(8)
        c.execute(
            "INSERT INTO users(username,pwd,salt,role,nickname,avatar,phone,balance,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            ("boss1", hashlib.pbkdf2_hmac("sha256", b"123456", bytes.fromhex(salt), 120000).hex(),
             salt, "boss", "海鲸的老王", "/assets/p1.jpg", "13911112222", 800, now_str()),
        )
        c.execute(
            "INSERT INTO wallet_logs(user_id,type,amount,balance_after,remark,created_at) VALUES(?,?,?,?,?,?)",
            (2, "recharge", 800, 800, "新用户充值 800 元", now_str(-600)),
        )

        boosters = [
            # username, nickname, avatar, gender, level, price, modes, heroes, tags, intro, online, rating, orders, share, status
            ("booster1", "风启", "/assets/p1.jpg", "male", "王者 1200 点", 58,
             ["ranked", "flex"], "亚索 / 永恩 / 劫", "国服前排,五杀收割机,中野双修",
             "五年职业青训出身，国服王者中单。亚索永恩专精，排位冲分不谈感情，只谈星星。全程开麦指挥，带你从黑铁走到钻石。", 1, 4.9, 328, 0.8, "approved"),
            ("booster2", "夜刃", "/assets/p2.jpg", "male", "大师 680 点", 48,
             ["ranked", "flex", "aram"], "永恩 / 男刀 / 吸血鬼", "高分稳定,双排带飞,冷面杀手",
             "大师 680 点打野/中单，主打节奏雪球，五分钟必出两波击杀。话不多，但稳得一批。", 1, 4.8, 246, 0.8, "approved"),
            ("booster3", "阿哲", "/assets/p3.jpg", "male", "钻石Ⅰ", 32,
             ["normal", "aram", "hexaram"], "露露 / 猫咪 / 娜美", "温柔教学,细节讲解,新手友好",
             "钻石辅助，性格超有耐心，会一点点拆解你的操作问题，特别适合刚入坑的老板。", 1, 4.9, 187, 0.82, "approved"),
            ("booster4", "阿豹", "/assets/p4.jpg", "male", "宗师 900 点", 52,
             ["ranked"], "盲僧 / 狮子狗 / 赵信", "野区狂魔,三分钟反野,节奏大师",
             "宗师级打野，专门帮老板把对面野区打烂。喜欢快节奏，敢打敢冲，超神不收加价。", 1, 4.7, 211, 0.8, "approved"),
            ("booster5", "糖糖", "/assets/g1.jpg", "female", "铂金Ⅱ", 28,
             ["aram", "hexaram", "normal"], "琴女 / 星妈 / 娜美", "甜系陪伴,声音好听,氛围组",
             "声音偏甜，聊天不冷场，输赢都开心。乱斗和海克斯可以打到天亮，欢迎老板常驻。", 1, 5.0, 402, 0.85, "approved"),
            ("booster6", "冷月", "/assets/g2.jpg", "female", "大师 420 点", 45,
             ["ranked", "flex"], "阿卡丽 / 佐伊 / 妖姬", "冷艳高胜率,刺客专精,胜率 78%",
             "大师段位女刺客，不聊废话直接上分。操作细节拉满，喜欢看极限反杀的老板来找我。", 1, 4.8, 173, 0.8, "approved"),
            ("booster7", "小海", "/assets/g3.jpg", "female", "黄金Ⅰ", 25,
             ["aram", "normal"], "露露 / 迦娜 / 猫咪", "轻松陪玩,不喷人,娱乐为主",
             "主要做娱乐局，会喊会闹，专门负责让老板一晚上笑到肚子疼。", 1, 4.9, 356, 0.85, "approved"),
            ("booster8", "若樱", "/assets/g4.jpg", "female", "钻石Ⅲ", 38,
             ["flex", "hexaram", "ranked"], "薇恩 / 厄斐琉斯 / 卡莎", "ADC 专精,双排上分,走位教学",
             "钻石 ADC，补兵走位都能教，灵活组排可以拉朋友一起。稳扎稳打型选手。", 1, 4.7, 129, 0.82, "approved"),
            ("booster9", "阿七", "/assets/p3.jpg", "male", "钻石Ⅱ", 0,
             ["aram", "normal"], "亚索 / 男刀", "新人入驻,待审核",
             "刚来海鲸，钻石段位，主玩中单，希望老板多多关照。", 0, 5.0, 0, 0.8, "pending"),
        ]
        for i, (un, nick, av, gender, lvl, price, modes, heroes, tags, intro, online, rating, oc, share, status) in enumerate(boosters):
            salt = secrets.token_hex(8)
            c.execute(
                "INSERT INTO users(username,pwd,salt,role,nickname,avatar,phone,balance,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                (un, hashlib.pbkdf2_hmac("sha256", b"123456", bytes.fromhex(salt), 120000).hex(),
                 salt, "booster", nick, av, "1370000%04d" % i, 120 + i * 35, now_str(-3000)),
            )
            uid = c.execute("SELECT id FROM users WHERE username=?", (un,)).fetchone()["id"]
            c.execute(
                """INSERT INTO boosters(user_id,gender,level,game_id,price,modes,heroes,tags,intro,voice,online,selling,
                   rating,order_count,good_rate,share_rate,status,real_name,id_card,wechat,phone,
                   cert_level_img,cert_id_img,submitted_at,reviewed_at,review_note)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (uid, gender, lvl, "海鲸·%s#%d" % (nick, 1024 + i), price, json.dumps(modes, ensure_ascii=False),
                 heroes, tags, intro, "", online, 1, rating, oc, 98 + (i % 2), share, status,
                 nick + "（实名）", "2201**********" + str(1000 + i), un + "_wx", "1370000%04d" % i,
                 "", "",
                 now_str(-2000 + i * 10), now_str(-1900 + i * 10) if status == "approved" else "",
                 "资料齐全，段位截图已核验" if status == "approved" else ""),
            )

        # 示例订单
        demo_orders = [
            (2, 1, "ranked", 2, 139.2, "completed", -900, -890, -860, -860, 5, "风启哥太猛了，两把直接带我上钻石。"),
            (2, 5, "aram", 1, 23.8, "completed", -700, -690, -660, -660, 5, "糖糖声音好甜，乱斗一路笑。"),
            (2, 6, "flex", 1.5, 74.25, "done", -120, -110, -20, "", 0, ""),
            (2, 3, "normal", 1, 28.8, "playing", -30, -10, "", "", 0, ""),
            (2, 7, "hexaram", 1, 22.5, "pending", -5, "", "", "", 0, ""),
        ]
        for (boss, bid, mode, hours, amount, status, c_at, p_at, d_at, s_at, rating, review) in demo_orders:
            m = MODE_MAP[mode]
            c.execute(
                """INSERT INTO orders(order_no,boss_id,booster_id,mode,mode_name,hours,amount,status,note,created_at,
                   playing_at,done_at,settled_at,settle_amount,platform_fee,rating,review)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (gen_no(), boss, bid, mode, m["name"], hours, amount, status, "老板要求：全程开麦",
                 now_str(c_at), now_str(p_at) if p_at else "", now_str(d_at) if d_at else "",
                 now_str(s_at) if s_at else "", 0, 0, rating, review),
            )
            if status == "completed":
                oid = c.execute("SELECT id FROM orders ORDER BY id DESC LIMIT 1").fetchone()["id"]
                b = c.execute("SELECT user_id, share_rate FROM boosters WHERE id=?", (bid,)).fetchone()
                share = b["share_rate"]
                sa = round(amount * share, 2)
                fee = round(amount - sa, 2)
                c.execute("UPDATE orders SET settle_amount=?, platform_fee=? WHERE id=?", (sa, fee, oid))
                c.execute(
                    "INSERT INTO settlements(booster_id,order_id,order_no,amount,platform_fee,status,created_at) VALUES(?,?,?,?,?,?,?)",
                    (bid, oid, "HJ-DEMO", sa, fee, "paid", now_str(s_at)),
                )
                add_balance(c, b["user_id"], sa, "settle", "订单结算到账（分成 %d%%）" % round(share * 100))


def init_db():
    seed()
    c = conn()
    with c:
        # 老库补齐字段
        cols = [r["name"] for r in c.execute("PRAGMA table_info(voice_cards)").fetchall()]
        if "image_url" not in cols:
            c.execute("ALTER TABLE voice_cards ADD COLUMN image_url TEXT DEFAULT ''")
        # 让每位陪玩都有一张音卡（没有的补上，已有的不动）
        c.execute(
            """INSERT OR IGNORE INTO voice_cards(booster_id, voice_tags, intro_line, duration, status, updated_at)
               SELECT id,
                      CASE WHEN gender='female' THEN '少女音,甜妹,会哄人' ELSE '低音炮,技术流,稳住' END,
                      '点我听听声音，合不合得来，一句话就知道', 0, 'on', ''
               FROM boosters"""
        )
    c.close()


# ---------------------------------------------------------------- HTTP 工具
class ApiError(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.msg = msg
        self.code = code


def md5_pwd(pwd, salt):
    return hashlib.pbkdf2_hmac("sha256", pwd.encode("utf-8"), bytes.fromhex(salt), 120000).hex()


class Handler(BaseHTTPRequestHandler):
    server_version = "HaiJing/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    # ---------- 基础响应
    def send_json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        if not os.path.isfile(path):
            self.send_json({"ok": False, "msg": "文件不存在"}, 404)
            return
        ext = os.path.splitext(path)[1].lower()
        ctype = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".svg": "image/svg+xml",
            ".webp": "image/webp",
            ".ico": "image/x-icon",
            ".json": "application/json; charset=utf-8",
            ".gif": "image/gif",
            ".mp3": "audio/mpeg",
            ".wav": "audio/wav",
            ".m4a": "audio/mp4",
            ".ogg": "audio/ogg",
            ".aac": "audio/aac",
        }.get(ext, "application/octet-stream")
        with open(path, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "public, max-age=86400" if ext in (".jpg", ".png", ".webp", ".svg", ".ico") else "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError("请求体格式错误")

    def auth(self, role=None):
        header = self.headers.get("Authorization") or ""
        token = header.replace("Bearer ", "").strip()
        if not token:
            raise ApiError("请先登录", 401)
        c = conn()
        row = c.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?", (token,)
        ).fetchone()
        c.close()
        if not row:
            raise ApiError("登录已失效，请重新登录", 401)
        user = dict(row)
        if role and user["role"] != role and user["role"] != "manager":
            raise ApiError("没有权限执行该操作", 403)
        return user

    def optional_user(self):
        try:
            return self.auth()
        except ApiError:
            return None

    # ---------- 路由
    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def route(self, method):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        query = urllib.parse.parse_qs(parsed.query)
        try:
            if path.startswith("/api/"):
                data = self.read_json() if method == "POST" else {}
                result = self.dispatch(method, path, query, data)
                self.send_json({"ok": True, "data": result})
            else:
                if path in ("/", ""):
                    path = "/index.html"
                safe = os.path.normpath(path.lstrip("/")).replace("\\", "/")
                if safe.startswith(".."):
                    raise ApiError("非法路径", 403)
                self.send_file(os.path.join(WEB_DIR, safe))
        except ApiError as e:
            self.send_json({"ok": False, "msg": e.msg}, e.code)
        except Exception as e:  # noqa
            self.send_json({"ok": False, "msg": "服务异常：%s" % e}, 500)

    def dispatch(self, method, path, q, body):
        # 公开接口
        if path == "/api/modes":
            return MODES
        if path == "/api/settings":
            return self.get_settings()
        if path == "/api/public/stats":
            return self.public_stats()
        if path == "/api/login" and method == "POST":
            return self.login(body)
        if path == "/api/register" and method == "POST":
            return self.register(body)
        if path == "/api/boosters" and method == "GET":
            return self.list_boosters(q)
        m = re.match(r"^/api/boosters/(\d+)$", path)
        if m and method == "GET":
            return self.booster_detail(int(m.group(1)))

        # 登录用户接口
        if path == "/api/me":
            u = self.auth()
            return self.me(u)
        if path == "/api/logout" and method == "POST":
            token = (self.headers.get("Authorization") or "").replace("Bearer ", "").strip()
            c = conn()
            with c:
                c.execute("DELETE FROM sessions WHERE token=?", (token,))
            c.close()
            return {"ok": True}

        if path == "/api/orders" and method == "GET":
            return self.list_orders(self.auth(), q)
        if path == "/api/orders" and method == "POST":
            return self.create_order(self.auth(), body)
        m = re.match(r"^/api/orders/(\d+)/action$", path)
        if m and method == "POST":
            return self.order_action(self.auth(), int(m.group(1)), body)

        if path == "/api/wallet" and method == "GET":
            return self.wallet(self.auth())
        if path == "/api/wallet/recharge" and method == "POST":
            return self.recharge(self.auth(), body)
        if path == "/api/upload" and method == "POST":
            return self.upload(self.auth(), body)

        if path == "/api/voice-cards" and method == "GET":
            return self.list_voice_cards(q)
        m = re.match(r"^/api/voice-cards/(\d+)/(play|like)$", path)
        if m and method == "POST":
            return self.voice_card_action(int(m.group(1)), m.group(2))

        if path == "/api/booster/profile" and method == "GET":
            return self.booster_profile(self.auth())
        if path == "/api/booster/profile" and method == "POST":
            return self.update_booster_profile(self.auth(), body)
        if path == "/api/booster/cert" and method == "POST":
            return self.submit_cert(self.auth(), body)
        if path == "/api/booster/settlements":
            return self.booster_settlements(self.auth())
        if path == "/api/booster/voice-card" and method == "POST":
            return self.save_voice_card(self.auth(), body, self_serve=True)

        # 店长端
        if path.startswith("/api/admin/"):
            u = self.auth()
            if u["role"] != "manager":
                raise ApiError("仅店长可访问", 403)
            return self.admin_route(method, path, q, body, u)

        raise ApiError("接口不存在", 404)

    # ---------- 通用
    def get_settings(self):
        c = conn()
        rows = c.execute("SELECT key,value FROM settings").fetchall()
        c.close()
        s = {r["key"]: r["value"] for r in rows}
        s["share_rate"] = float(s.get("share_rate", 0.8))
        s["deduct_enabled"] = int(s.get("deduct_enabled", 1))
        s["deduct_rate"] = float(s.get("deduct_rate", 0.2))
        s["auto_settle"] = int(s.get("auto_settle", 1))
        return s

    def public_stats(self):
        c = conn()
        b = c.execute("SELECT COUNT(*) n FROM boosters WHERE status='approved'").fetchone()["n"]
        o = c.execute("SELECT COUNT(*) n FROM orders WHERE status IN ('completed','done')").fetchone()["n"]
        g = c.execute("SELECT AVG(rating) a FROM boosters WHERE status='approved'").fetchone()["a"] or 5
        c.close()
        return {"boosters": b, "orders": o, "rating": round(g, 2), "online": min(b, 8)}

    def me(self, u):
        c = conn()
        out = {"id": u["id"], "username": u["username"], "nickname": u["nickname"],
               "role": u["role"], "avatar": u["avatar"], "balance": u["balance"], "phone": u["phone"]}
        if u["role"] == "booster":
            b = c.execute("SELECT * FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
            if b:
                bd = self.build_booster(b)
                bd["real_name"] = b["real_name"]
                bd["id_card"] = b["id_card"]
                bd["wechat"] = b["wechat"]
                bd["phone"] = b["phone"]
                bd["game_id"] = b["game_id"]
                bd["cert_level_img"] = b["cert_level_img"]
                bd["cert_id_img"] = b["cert_id_img"]
                out["booster"] = bd
        c.close()
        full = self.get_settings()
        if u["role"] == "manager":
            out["settings"] = full
        else:
            # 分成 / 扣点 / 模式抽成属于店铺内部数据，只给店长看
            out["settings"] = {k: full.get(k) for k in ("store_name", "manager_name", "service_qq", "hotline", "announcement")
                               if full.get(k) is not None}
        return out

    # ---------- 登录注册
    def login(self, body):
        username = (body.get("username") or "").strip()
        pwd = body.get("password") or ""
        c = conn()
        row = c.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        if not row or md5_pwd(pwd, row["salt"]) != row["pwd"]:
            c.close()
            raise ApiError("账号或密码错误")
        portal = (body.get("portal") or "").strip()
        if portal in ("boss", "booster", "manager") and row["role"] != portal:
            c.close()
            label = {"boss": "老板", "booster": "陪玩", "manager": "店长"}[portal]
            real = {"boss": "老板", "booster": "陪玩", "manager": "店长"}.get(row["role"], row["role"])
            raise ApiError("这是%s账号，不能从%s端登录，请打开%s端入口" % (real, label, real))
        token = secrets.token_hex(20)
        with c:
            c.execute("INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)", (token, row["id"], now_str()))
        c.close()
        return {"token": token, "user": self.me(dict(row))}

    def register(self, body):
        username = (body.get("username") or "").strip()
        pwd = body.get("password") or ""
        role = body.get("role") or "boss"
        nickname = (body.get("nickname") or username).strip()
        if len(username) < 3:
            raise ApiError("账号至少 3 位")
        if len(pwd) < 6:
            raise ApiError("密码至少 6 位")
        if role not in ("boss", "booster"):
            raise ApiError("角色不合法")
        c = conn()
        if c.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone():
            c.close()
            raise ApiError("该账号已存在")
        salt = secrets.token_hex(8)
        avatar = "/assets/p1.jpg" if role == "booster" else "/assets/g1.jpg"
        with c:
            c.execute(
                "INSERT INTO users(username,pwd,salt,role,nickname,avatar,phone,balance,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
                (username, md5_pwd(pwd, salt), salt, role, nickname, avatar, "", 0, now_str()),
            )
            uid = c.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()["id"]
            if role == "booster":
                c.execute(
                    """INSERT INTO boosters(user_id,status,share_rate,price,modes,submitted_at)
                       VALUES(?,?,?,?,?,?)""",
                    (uid, "pending", float(DEFAULT_SETTINGS["share_rate"]), 30, json.dumps(["aram"]), ""),
                )
        token = secrets.token_hex(20)
        with c:
            c.execute("INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)", (token, uid, now_str()))
        row = c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        c.close()
        return {"token": token, "user": self.me(dict(row))}

    # ---------- 陪玩列表
    def build_booster(self, row):
        d = dict(row)
        d["modes"] = json.loads(d["modes"] or "[]")
        d["mode_names"] = [MODE_MAP[m]["name"] for m in d["modes"] if m in MODE_MAP]
        d["hero_list"] = [h.strip() for h in (d["heroes"] or "").split("/") if h.strip()]
        d["tag_list"] = [t.strip() for t in (d["tags"] or "").split(",") if t.strip()]
        d["certified"] = d["status"] == "approved"
        for k in ("id_card", "real_name", "wechat", "phone", "cert_level_img", "cert_id_img"):
            d.pop(k, None)
        return d

    def list_boosters(self, q):
        c = conn()
        sql = """SELECT b.*, u.nickname, u.avatar FROM boosters b JOIN users u ON u.id=b.user_id
                 WHERE b.status='approved' AND b.selling=1"""
        args = []
        mode = (q.get("mode") or [""])[0]
        gender = (q.get("gender") or [""])[0]
        kw = (q.get("q") or [""])[0]
        if gender in ("male", "female"):
            sql += " AND b.gender=?"
            args.append(gender)
        if kw:
            sql += " AND (u.nickname LIKE ? OR b.heroes LIKE ? OR b.tags LIKE ?)"
            args += ["%" + kw + "%"] * 3
        sort = (q.get("sort") or ["hot"])[0]
        sql += {"price_asc": " ORDER BY b.price ASC", "price_desc": " ORDER BY b.price DESC",
                "rating": " ORDER BY b.rating DESC", "hot": " ORDER BY b.online DESC, b.order_count DESC"}.get(
            sort, " ORDER BY b.online DESC, b.order_count DESC")
        rows = [self.build_booster(r) for r in c.execute(sql, args).fetchall()]
        if mode:
            rows = [r for r in rows if mode in r["modes"]]
        c.close()
        return rows

    def booster_detail(self, bid):
        c = conn()
        row = c.execute(
            "SELECT b.*, u.nickname, u.avatar FROM boosters b JOIN users u ON u.id=b.user_id WHERE b.id=?", (bid,)
        ).fetchone()
        if not row:
            c.close()
            raise ApiError("陪玩不存在", 404)
        d = self.build_booster(row)
        revs = c.execute(
            """SELECT o.order_no,o.rating,o.review,o.mode_name,o.created_at,u.nickname
               FROM orders o JOIN users u ON u.id=o.boss_id
               WHERE o.booster_id=? AND o.rating>0 ORDER BY o.id DESC LIMIT 6""", (bid,)).fetchall()
        d["reviews"] = [dict(r) for r in revs]
        c.close()
        return d

    # ---------- 音卡
    def list_voice_cards(self, q):
        c = conn()
        gender = (q.get("gender") or [""])[0]
        sql = """SELECT v.*, b.price, b.level, b.gender, b.modes, b.rating, b.order_count,
                        u.nickname, u.avatar
                 FROM voice_cards v JOIN boosters b ON b.id=v.booster_id
                 JOIN users u ON u.id=b.user_id
                 WHERE v.status='on' AND b.status='approved' AND b.selling=1"""
        args = []
        if gender in ("male", "female"):
            sql += " AND b.gender=?"
            args.append(gender)
        sql += " ORDER BY v.plays DESC, v.likes DESC, v.id ASC"
        rows = c.execute(sql, args).fetchall()
        c.close()
        out = []
        for r in rows:
            d = dict(r)
            d["tag_list"] = [t.strip() for t in (d.get("voice_tags") or "").split(",") if t.strip()]
            d["modes"] = json.loads(d.get("modes") or "[]")
            d["cover"] = d.get("image_url") or d.get("avatar") or ""
            d["has_audio"] = bool(d.get("audio_url"))
            out.append(d)
        return out

    def voice_card_action(self, bid, action):
        c = conn()
        if not c.execute("SELECT id FROM voice_cards WHERE booster_id=?", (bid,)).fetchone():
            c.close()
            raise ApiError("音卡不存在", 404)
        col = "plays" if action == "play" else "likes"
        with c:
            c.execute("UPDATE voice_cards SET %s=%s+1 WHERE booster_id=?" % (col, col), (bid,))
        n = c.execute("SELECT %s n FROM voice_cards WHERE booster_id=?" % col, (bid,)).fetchone()["n"]
        c.close()
        return {"ok": True, col: n}

    def save_voice_card(self, u, body, self_serve=False):
        c = conn()
        if self_serve:
            b = c.execute("SELECT id FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
            if not b:
                c.close()
                raise ApiError("你还不是陪玩，请先提交认证", 403)
            bid = b["id"]
        else:
            bid = int(body.get("booster_id") or 0)
        if not bid:
            c.close()
            raise ApiError("缺少陪玩 ID")
        if not c.execute("SELECT id FROM boosters WHERE id=?", (bid,)).fetchone():
            c.close()
            raise ApiError("陪玩不存在", 404)
        audio = (body.get("audio_url") or "").strip()
        image = (body.get("image_url") or "").strip()
        tags = (body.get("voice_tags") or "").strip()
        line = (body.get("intro_line") or "").strip()
        try:
            dur = int(float(body.get("duration") or 0))
        except Exception:
            dur = 0
        status = body.get("status") or "on"
        if status not in ("on", "off"):
            status = "on"
        with c:
            c.execute(
                """INSERT INTO voice_cards(booster_id,audio_url,image_url,voice_tags,intro_line,duration,status,updated_at)
                   VALUES(?,?,?,?,?,?,?,?)
                   ON CONFLICT(booster_id) DO UPDATE SET audio_url=?,image_url=?,voice_tags=?,intro_line=?,
                   duration=?,status=?,updated_at=?""",
                (bid, audio, image, tags, line, dur, status, now_str(),
                 audio, image, tags, line, dur, status, now_str()),
            )
        row = c.execute("SELECT * FROM voice_cards WHERE booster_id=?", (bid,)).fetchone()
        c.close()
        return dict(row)

    # ---------- 订单
    def order_out(self, r):
        d = dict(r)
        d["booster_name"] = d.pop("booster_name", "") or ""
        return d

    def list_orders(self, u, q):
        c = conn()
        status = (q.get("status") or [""])[0]
        base = """SELECT o.*, ub.nickname AS boss_name, ubo.nickname AS booster_name, ubo.avatar AS booster_avatar
                  FROM orders o
                  LEFT JOIN users ub ON ub.id=o.boss_id
                  LEFT JOIN boosters bb ON bb.id=o.booster_id
                  LEFT JOIN users ubo ON ubo.id=bb.user_id"""
        where, args = [], []
        if u["role"] == "booster":
            b = c.execute("SELECT id FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
            where.append("o.booster_id=?")
            args.append(b["id"] if b else -1)
        elif u["role"] == "boss":
            where.append("o.boss_id=?")
            args.append(u["id"])
        if status and status != "all":
            where.append("o.status=?")
            args.append(status)
        if where:
            base += " WHERE " + " AND ".join(where)
        base += " ORDER BY o.id DESC LIMIT 100"
        rows = [dict(r) for r in c.execute(base, args).fetchall()]
        c.close()
        return rows

    def create_order(self, u, body):
        if u["role"] != "boss":
            raise ApiError("仅老板账号可下单")
        bid = body.get("booster_id")
        mode = body.get("mode")
        try:
            hours = float(body.get("hours") or 1)
        except Exception:
            raise ApiError("时长不合法")
        if mode not in MODE_MAP:
            raise ApiError("请选择游戏模式")
        if hours <= 0 or hours > 12:
            raise ApiError("时长需在 0.5 - 12 小时之间")
        c = conn()
        b = c.execute("SELECT b.*, u.nickname FROM boosters b JOIN users u ON u.id=b.user_id WHERE b.id=?",
                      (bid,)).fetchone()
        if not b:
            c.close()
            raise ApiError("请选择陪玩")
        if b["status"] != "approved" or b["selling"] != 1:
            c.close()
            raise ApiError("该陪玩暂不可接单")
        if mode not in json.loads(b["modes"] or "[]"):
            c.close()
            raise ApiError("该陪玩暂不接此模式，请更换模式或陪玩")
        amount = round(b["price"] * MODE_MAP[mode]["factor"] * hours, 2)
        boss = c.execute("SELECT * FROM users WHERE id=?", (u["id"],)).fetchone()
        if boss["balance"] < amount:
            c.close()
            raise ApiError("余额不足，还差 ¥%.2f，请先充值" % (amount - boss["balance"]))
        auto = int(self.get_settings()["auto_settle"])
        playing = bool(b["online"]) and auto
        with c:
            add_balance(c, u["id"], -amount, "order_pay", "下单支付 · %s %.1f 小时" % (MODE_MAP[mode]["name"], hours))
            c.execute(
                """INSERT INTO orders(order_no,boss_id,booster_id,mode,mode_name,hours,amount,status,note,created_at,playing_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (gen_no(), u["id"], bid, mode, MODE_MAP[mode]["name"], hours, amount,
                 "playing" if playing else "pending", body.get("note") or "", now_str(),
                 now_str() if playing else ""),
            )
            oid = c.execute("SELECT id FROM orders ORDER BY id DESC LIMIT 1").fetchone()["id"]
            no = c.execute("SELECT order_no FROM orders WHERE id=?", (oid,)).fetchone()["order_no"]
        c.close()
        return {"order_id": oid, "order_no": no, "amount": amount,
                "status": "playing" if playing else "pending", "balance": round(boss["balance"] - amount, 2)}

    def order_action(self, u, oid, body):
        action = body.get("action")
        c = conn()
        o = c.execute("SELECT * FROM orders WHERE id=?", (oid,)).fetchone()
        if not o:
            c.close()
            raise ApiError("订单不存在", 404)
        b = c.execute("SELECT b.*, ub.id AS buid FROM boosters b JOIN users ub ON ub.id=b.user_id WHERE b.id=?",
                      (o["booster_id"],)).fetchone()
        is_boss = u["id"] == o["boss_id"]
        is_booster = b and u["id"] == b["buid"]
        is_manager = u["role"] == "manager"
        cfg = self.get_settings()

        if action == "accept":
            if not (is_booster or is_manager):
                raise ApiError("无权接单", 403)
            if o["status"] != "pending":
                raise ApiError("当前状态不可接单")
            with c:
                c.execute("UPDATE orders SET status='playing', playing_at=? WHERE id=?", (now_str(), oid))
            c.close()
            return {"status": "playing"}

        if action == "finish":
            if not (is_booster or is_manager):
                raise ApiError("无权操作", 403)
            if o["status"] not in ("playing", "pending"):
                raise ApiError("当前状态不可完成")
            cfg = self.get_settings()
            share = effective_share(b, cfg, o["mode"])
            sa = round(o["amount"] * share, 2)
            fee = round(o["amount"] - sa, 2)
            auto = int(cfg["auto_settle"])
            status = "completed" if auto else "done"
            with c:
                c.execute("UPDATE orders SET status=?, done_at=? WHERE id=?", (status, now_str(), oid))
                if auto and b:
                    c.execute("UPDATE orders SET settle_amount=?, platform_fee=?, settled_at=? WHERE id=?",
                              (sa, fee, now_str(), oid))
                    c.execute(
                        "INSERT INTO settlements(booster_id,order_id,order_no,amount,platform_fee,status,created_at) VALUES(?,?,?,?,?,?,?)",
                        (o["booster_id"], oid, o["order_no"], sa, fee, "unpaid", now_str()),
                    )
                    c.execute("UPDATE boosters SET order_count=order_count+1 WHERE id=?", (o["booster_id"],))
            c.close()
            return {"status": status, "settle_amount": sa if auto else 0, "share_rate": share}

        if action == "confirm":
            if not (is_boss or is_manager):
                raise ApiError("无权确认", 403)
            if o["status"] != "done":
                raise ApiError("当前状态不可确认")
            share = effective_share(b, cfg, o["mode"])
            sa = round(o["amount"] * share, 2)
            fee = round(o["amount"] - sa, 2)
            with c:
                c.execute("UPDATE orders SET status='completed', settle_amount=?, platform_fee=?, settled_at=? WHERE id=?",
                          (sa, fee, now_str(), oid))
                if b:
                    c.execute(
                        "INSERT INTO settlements(booster_id,order_id,order_no,amount,platform_fee,status,created_at) VALUES(?,?,?,?,?,?,?)",
                        (o["booster_id"], oid, o["order_no"], sa, fee, "unpaid", now_str()),
                    )
                    c.execute("UPDATE boosters SET order_count=order_count+1 WHERE id=?", (o["booster_id"],))
            c.close()
            return {"status": "completed", "settle_amount": sa, "share_rate": share}

        if action == "settle":
            if not is_manager:
                raise ApiError("仅店长可强制结算", 403)
            if o["status"] not in ("done", "completed"):
                raise ApiError("该订单无需结算")
            if o["settled_at"]:
                raise ApiError("该订单已核算，请勿重复结算")
            share = effective_share(b, cfg, o["mode"])
            if body.get("share_rate") is not None:
                try:
                    share = float(body["share_rate"])
                except Exception:
                    raise ApiError("分成参数不合法")
                if not (0.3 <= share <= 1):
                    raise ApiError("分成需在 30% - 100% 之间")
            sa = round(o["amount"] * share, 2)
            fee = round(o["amount"] - sa, 2)
            with c:
                c.execute("UPDATE orders SET status='completed', settle_amount=?, platform_fee=?, settled_at=? WHERE id=?",
                          (sa, fee, now_str(), oid))
                if b:
                    c.execute(
                        "INSERT INTO settlements(booster_id,order_id,order_no,amount,platform_fee,status,created_at) VALUES(?,?,?,?,?,?,?)",
                        (o["booster_id"], oid, o["order_no"], sa, fee, "unpaid", now_str()),
                    )
            c.close()
            return {"status": "completed", "settle_amount": sa, "share_rate": share}

        if action == "cancel":
            if not (is_boss or is_manager):
                raise ApiError("无权取消", 403)
            if o["status"] in ("completed", "cancelled"):
                raise ApiError("当前状态不可取消")
            with c:
                c.execute("UPDATE orders SET status='cancelled', remark=? WHERE id=?",
                          (body.get("remark") or "老板取消", oid))
                add_balance(c, o["boss_id"], o["amount"], "refund", "订单 %s 取消退款" % o["order_no"])
            c.close()
            return {"status": "cancelled"}

        if action == "rate":
            if not is_boss:
                raise ApiError("仅下单老板可评价", 403)
            rating = int(body.get("rating") or 5)
            if o["status"] not in ("completed", "done"):
                raise ApiError("订单完成后才能评价")
            with c:
                c.execute("UPDATE orders SET rating=?, review=? WHERE id=?",
                          (rating, body.get("review") or "", oid))
                if b:
                    avg = c.execute("SELECT AVG(rating) a FROM orders WHERE booster_id=? AND rating>0",
                                    (o["booster_id"],)).fetchone()["a"]
                    c.execute("UPDATE boosters SET rating=? WHERE id=?", (round(avg, 2), o["booster_id"]))
            c.close()
            return {"ok": True}

        raise ApiError("未知操作")

    # ---------- 钱包
    def wallet(self, u):
        c = conn()
        row = c.execute("SELECT balance FROM users WHERE id=?", (u["id"],)).fetchone()
        logs = c.execute("SELECT * FROM wallet_logs WHERE user_id=? ORDER BY id DESC LIMIT 40",
                         (u["id"],)).fetchall()
        income = c.execute("SELECT COALESCE(SUM(amount),0) s FROM wallet_logs WHERE user_id=? AND amount>0",
                           (u["id"],)).fetchone()["s"]
        c.close()
        return {"balance": row["balance"], "income": round(income, 2), "logs": [dict(r) for r in logs]}

    def recharge(self, u, body):
        try:
            amount = float(body.get("amount") or 0)
        except Exception:
            raise ApiError("金额不合法")
        if amount <= 0 or amount > 100000:
            raise ApiError("充值金额需在 1 - 100000 元")
        c = conn()
        with c:
            bal = add_balance(c, u["id"], amount, "recharge", "在线充值（模拟支付）")
        c.close()
        return {"balance": bal, "amount": amount}

    def upload(self, u, body):
        data = body.get("data") or ""
        name = body.get("name") or "file.png"
        if "," in data:
            data = data.split(",", 1)[1]
        try:
            raw = base64.b64decode(data)
        except Exception:
            raise ApiError("图片数据无效")
        if len(raw) > 6 * 1024 * 1024:
            raise ApiError("图片不能超过 6MB")
        ext = os.path.splitext(name)[1].lower()
        if ext not in (".png", ".jpg", ".jpeg", ".webp", ".gif",
                       ".mp3", ".wav", ".m4a", ".ogg", ".aac"):
            ext = ".png"
        fname = "%s_%s%s" % (u["id"], secrets.token_hex(6), ext)
        with open(os.path.join(UPLOAD_DIR, fname), "wb") as f:
            f.write(raw)
        return {"url": "/uploads/" + fname}

    # ---------- 陪玩中心
    def booster_profile(self, u):
        if u["role"] != "booster":
            raise ApiError("仅陪玩账号可访问", 403)
        c = conn()
        row = c.execute("SELECT * FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
        c.close()
        if not row:
            raise ApiError("陪玩资料不存在", 404)
        d = self.build_booster(row)
        d["real_name"] = row["real_name"]
        d["id_card"] = row["id_card"]
        d["wechat"] = row["wechat"]
        d["phone"] = row["phone"]
        d["game_id"] = row["game_id"]
        d["cert_level_img"] = row["cert_level_img"]
        d["cert_id_img"] = row["cert_id_img"]
        return d

    def update_booster_profile(self, u, body):
        if u["role"] != "booster":
            raise ApiError("仅陪玩账号可操作", 403)
        c = conn()
        b = c.execute("SELECT * FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
        if not b:
            c.close()
            raise ApiError("陪玩资料不存在", 404)
        fields, args = [], []
        for k in ("gender", "level", "intro", "heroes", "tags", "voice"):
            if k in body:
                fields.append("%s=?" % k)
                args.append(body[k])
        if "price" in body:
            fields.append("price=?")
            args.append(float(body["price"]))
        if "modes" in body and isinstance(body["modes"], list):
            fields.append("modes=?")
            args.append(json.dumps(body["modes"], ensure_ascii=False))
        if "online" in body:
            fields.append("online=?")
            args.append(1 if body["online"] else 0)
        if not fields:
            c.close()
            raise ApiError("没有需要更新的内容")
        args.append(b["id"])
        with c:
            c.execute("UPDATE boosters SET %s WHERE id=?" % ",".join(fields), args)
        c.close()
        return self.booster_profile(u)

    def submit_cert(self, u, body):
        if u["role"] != "booster":
            raise ApiError("仅陪玩账号可提交认证", 403)
        need = ["real_name", "id_card", "game_id", "wechat"]
        for k in need:
            if not (body.get(k) or "").strip():
                raise ApiError("请完整填写认证资料")
        c = conn()
        b = c.execute("SELECT * FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
        if not b:
            c.close()
            raise ApiError("陪玩资料不存在", 404)
        with c:
            c.execute(
                """UPDATE boosters SET real_name=?, id_card=?, wechat=?, phone=?, level=?, gender=?, game_id=?,
                   cert_level_img=?, cert_id_img=?, status='pending', submitted_at=?, review_note='' WHERE id=?""",
                (body["real_name"].strip(), body["id_card"].strip(), body["wechat"].strip(),
                 (body.get("phone") or "").strip(), body.get("level") or b["level"],
                 body.get("gender") or b["gender"], body["game_id"].strip(),
                 body.get("cert_level_img") or "",
                 body.get("cert_id_img") or "", now_str(), b["id"]),
            )
            c.execute("UPDATE users SET phone=? WHERE id=?", ((body.get("phone") or "").strip(), u["id"]))
        c.close()
        return {"status": "pending"}

    def booster_settlements(self, u):
        if u["role"] != "booster":
            raise ApiError("仅陪玩账号可访问", 403)
        c = conn()
        b = c.execute("SELECT id FROM boosters WHERE user_id=?", (u["id"],)).fetchone()
        rows = c.execute("SELECT s.*, o.mode_name FROM settlements s LEFT JOIN orders o ON o.id=s.order_id "
                         "WHERE s.booster_id=? ORDER BY s.id DESC LIMIT 50", (b["id"],)).fetchall()
        total = c.execute("SELECT COALESCE(SUM(amount),0) s FROM settlements WHERE booster_id=?",
                          (b["id"],)).fetchone()["s"]
        c.close()
        return {"total": round(total, 2), "list": [dict(r) for r in rows]}

    # ---------- 店长后台
    def admin_route(self, method, path, q, body, u):
        c = conn()
        try:
            if path == "/api/admin/stats":
                today = datetime.datetime.now().strftime("%Y-%m-%d")
                gmv = c.execute("SELECT COALESCE(SUM(amount),0) s FROM orders WHERE status IN ('completed','done','playing')").fetchone()["s"]
                fee = c.execute("SELECT COALESCE(SUM(platform_fee),0) s FROM orders WHERE status='completed'").fetchone()["s"]
                today_gmv = c.execute("SELECT COALESCE(SUM(amount),0) s FROM orders WHERE substr(created_at,1,10)=?",
                                      (today,)).fetchone()["s"]
                return {
                    "gmv": round(gmv, 2),
                    "fee": round(fee, 2),
                    "today_gmv": round(today_gmv, 2),
                    "orders": c.execute("SELECT COUNT(*) n FROM orders").fetchone()["n"],
                    "orders_today": c.execute("SELECT COUNT(*) n FROM orders WHERE substr(created_at,1,10)=?", (today,)).fetchone()["n"],
                    "pending_cert": c.execute("SELECT COUNT(*) n FROM boosters WHERE status='pending'").fetchone()["n"],
                    "boosters": c.execute("SELECT COUNT(*) n FROM boosters WHERE status='approved'").fetchone()["n"],
                    "online": c.execute("SELECT COUNT(*) n FROM boosters WHERE status='approved' AND online=1").fetchone()["n"],
                    "bosses": c.execute("SELECT COUNT(*) n FROM users WHERE role='boss'").fetchone()["n"],
                    "to_settle": c.execute("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM orders WHERE status='done'").fetchone()["n"],
                    "to_settle_amount": round(c.execute("SELECT COALESCE(SUM(amount),0) s FROM orders WHERE status='done'").fetchone()["s"], 2),
                    "manager": {"name": u["nickname"], "avatar": u["avatar"]},
                }
            if path == "/api/admin/boosters":
                status = (q.get("status") or [""])[0]
                sql = ("SELECT b.*, u.nickname, u.avatar, u.balance FROM boosters b JOIN users u ON u.id=b.user_id")
                args = []
                if status and status != "all":
                    sql += " WHERE b.status=?"
                    args.append(status)
                sql += " ORDER BY (b.status='pending') DESC, b.online DESC, b.id ASC"
                rows = []
                for r in c.execute(sql, args).fetchall():
                    d = self.build_booster(r)
                    d["real_name"] = r["real_name"]
                    d["id_card"] = r["id_card"]
                    d["wechat"] = r["wechat"]
                    d["game_id"] = r["game_id"]
                    d["balance"] = r["balance"]
                    rows.append(d)
                return rows
            m = re.match(r"^/api/admin/voice-cards/(\d+)$", path)
            if m and method == "POST":
                return self.save_voice_card(u, dict(body, booster_id=int(m.group(1))))
            m = re.match(r"^/api/admin/boosters/(\d+)/review$", path)
            if m and method == "POST":
                bid = int(m.group(1))
                status = body.get("status")
                if status not in ("approved", "rejected"):
                    raise ApiError("审核状态不合法")
                share = float(body.get("share_rate") or 0.8)
                price = float(body.get("price") or 0)
                with c:
                    c.execute("""UPDATE boosters SET status=?, share_rate=?, price=?, selling=?,
                                 reviewed_at=?, review_note=? WHERE id=?""",
                              (status, share, price, 1 if status == "approved" else 0,
                               now_str(), body.get("note") or ("审核通过，已上架" if status == "approved" else "资料不符合要求"), bid))
                c.close()
                return {"status": status}
            m = re.match(r"^/api/admin/boosters/(\d+)/toggle$", path)
            if m and method == "POST":
                bid = int(m.group(1))
                field = body.get("field") or "selling"
                if field not in ("selling", "online"):
                    raise ApiError("不支持的操作")
                cur = c.execute("SELECT %s v FROM boosters WHERE id=?" % field, (bid,)).fetchone()
                if not cur:
                    raise ApiError("陪玩不存在", 404)
                val = 0 if cur["v"] else 1
                with c:
                    c.execute("UPDATE boosters SET %s=? WHERE id=?" % field, (val, bid))
                c.close()
                return {field: val}
            if path == "/api/admin/orders":
                status = (q.get("status") or [""])[0]
                sql = """SELECT o.*, ub.nickname boss_name, ubo.nickname booster_name FROM orders o
                         LEFT JOIN users ub ON ub.id=o.boss_id
                         LEFT JOIN boosters bb ON bb.id=o.booster_id
                         LEFT JOIN users ubo ON ubo.id=bb.user_id"""
                args = []
                if status and status != "all":
                    sql += " WHERE o.status=?"
                    args.append(status)
                sql += " ORDER BY o.id DESC LIMIT 200"
                return [dict(r) for r in c.execute(sql, args).fetchall()]
            if path == "/api/admin/settle-all" and method == "POST":
                rows = c.execute("SELECT * FROM orders WHERE status='done'").fetchall()
                cfg = self.get_settings()
                total = 0
                with c:
                    for o in rows:
                        b = c.execute("SELECT * FROM boosters WHERE id=?", (o["booster_id"],)).fetchone()
                        if not b:
                            continue
                        share = effective_share(b, cfg, o["mode"])
                        sa = round(o["amount"] * share, 2)
                        fee = round(o["amount"] - sa, 2)
                        c.execute("UPDATE orders SET status='completed', settle_amount=?, platform_fee=?, settled_at=? WHERE id=?",
                                  (sa, fee, now_str(), o["id"]))
                        c.execute("INSERT INTO settlements(booster_id,order_id,order_no,amount,platform_fee,status,created_at) VALUES(?,?,?,?,?,?,?)",
                                  (b["id"], o["id"], o["order_no"], sa, fee, "unpaid", now_str()))
                        total += sa
                c.close()
                return {"count": len(rows), "amount": round(total, 2)}
            if path == "/api/admin/settlements":
                rows = c.execute("""SELECT s.*, u.nickname booster_name FROM settlements s
                                    JOIN boosters b ON b.id=s.booster_id JOIN users u ON u.id=b.user_id
                                    ORDER BY s.id DESC LIMIT 100""").fetchall()
                total = c.execute("SELECT COALESCE(SUM(amount),0) s FROM settlements").fetchone()["s"]
                return {"total": round(total, 2), "list": [dict(r) for r in rows]}
            if path == "/api/admin/logs":
                rows = c.execute("""SELECT l.*, u.nickname FROM wallet_logs l JOIN users u ON u.id=l.user_id
                                    ORDER BY l.id DESC LIMIT 100""").fetchall()
                return [dict(r) for r in rows]
            if path == "/api/admin/settings" and method == "POST":
                allow = {"store_name", "manager_name", "manager_title", "share_rate", "auto_settle", "announcement",
                         "service_qq", "hotline", "deduct_enabled", "deduct_rate", "mode_deduct"}
                with c:
                    for k, v in body.items():
                        if k in allow:
                            c.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=?",
                                      (k, str(v), str(v)))
                    c.execute("UPDATE users SET nickname=? WHERE id=?",
                              (body.get("manager_name") or u["nickname"], u["id"]))
                    # 扣点比例变化时，可一键同步到全部陪玩分成
                    if body.get("sync_all") and "deduct_rate" in body:
                        share = round(1 - float(body["deduct_rate"]), 4)
                        c.execute("UPDATE boosters SET share_rate=?", (share,))
                c.close()
                return self.get_settings()
            if path == "/api/admin/deduct":
                cfg = self.get_settings()
                if method == "POST":
                    with c:
                        for k in ("deduct_enabled", "deduct_rate"):
                            if k in body:
                                c.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=?",
                                          (k, str(body[k]), str(body[k])))
                        if body.get("sync_all"):
                            c.execute("UPDATE boosters SET share_rate=?",
                                      (round(1 - float(body.get("deduct_rate", cfg["deduct_rate"])), 4),))
                    cfg = self.get_settings()
                rows = c.execute("""SELECT b.id, b.share_rate, b.price, u.nickname FROM boosters b
                                    JOIN users u ON u.id=b.user_id
                                    WHERE b.status='approved' ORDER BY b.id""").fetchall()
                c.close()
                return {
                    "enabled": cfg["deduct_enabled"],
                    "rate": cfg["deduct_rate"],
                    "boosters": [{"id": r["id"], "nickname": r["nickname"], "price": r["price"],
                                  "share_rate": r["share_rate"]} for r in rows],
                }
            m = re.match(r"^/api/admin/boosters/(\d+)/share$", path)
            if m and method == "POST":
                bid = int(m.group(1))
                share = float(body.get("share_rate") or 0)
                if not (0.5 <= share <= 1):
                    raise ApiError("分成比例需在 50% - 100% 之间")
                with c:
                    c.execute("UPDATE boosters SET share_rate=? WHERE id=?", (round(share, 4), bid))
                c.close()
                return {"share_rate": share}
            m = re.match(r"^/api/admin/boosters/(\d+)/deduct$", path)
            if m and method == "POST":
                bid = int(m.group(1))
                rate = float(body.get("deduct_rate") or 0)
                if not (0 <= rate <= 0.5):
                    raise ApiError("扣点比例需在 0% - 50% 之间")
                with c:
                    c.execute("UPDATE boosters SET share_rate=? WHERE id=?", (round(1 - rate, 4), bid))
                c.close()
                return {"deduct_rate": rate, "share_rate": round(1 - rate, 4)}
            if path == "/api/admin/settle-board":
                cfg = self.get_settings()
                # 1) 待核算订单（陪玩已完成、还没算出应结金额）
                rows = c.execute("""SELECT o.*, ubo.nickname booster_name FROM orders o
                                    LEFT JOIN boosters bb ON bb.id=o.booster_id
                                    LEFT JOIN users ubo ON ubo.id=bb.user_id
                                    WHERE o.status='done' ORDER BY o.id DESC""").fetchall()
                items = []
                for o in rows:
                    b = c.execute("SELECT * FROM boosters WHERE id=?", (o["booster_id"],)).fetchone()
                    share = effective_share(b, cfg, o["mode"])
                    net = round(o["amount"] * share, 2)
                    items.append({"id": o["id"], "order_no": o["order_no"], "mode_name": o["mode_name"],
                                  "booster_name": o["booster_name"], "amount": o["amount"],
                                  "share_rate": share, "fee": round(o["amount"] - net, 2), "net": net,
                                  "created_at": o["created_at"]})
                # 2) 待打款结算单（已算出应结金额，店长线下转账）
                unpaid_rows = c.execute("""SELECT s.*, u.nickname booster_name FROM settlements s
                                           JOIN boosters b ON b.id=s.booster_id JOIN users u ON u.id=b.user_id
                                           WHERE s.status='unpaid' ORDER BY s.id DESC""").fetchall()
                groups = {}
                for s in unpaid_rows:
                    g = groups.setdefault(s["booster_id"], {
                        "booster_id": s["booster_id"], "booster_name": s["booster_name"],
                        "count": 0, "net": 0.0, "fee": 0.0, "ids": [], "orders": [],
                    })
                    g["count"] += 1
                    g["net"] = round(g["net"] + s["amount"], 2)
                    g["fee"] = round(g["fee"] + s["platform_fee"], 2)
                    g["ids"].append(s["id"])
                    g["orders"].append(s["order_no"])
                # 3) 已结清
                paid = c.execute("""SELECT s.*, u.nickname booster_name FROM settlements s
                                    JOIN boosters b ON b.id=s.booster_id JOIN users u ON u.id=b.user_id
                                    WHERE s.status='paid' ORDER BY s.id DESC LIMIT 60""").fetchall()
                c.close()
                unpaid_net = round(sum(g["net"] for g in groups.values()), 2)
                paid_net = round(sum(r["amount"] for r in paid), 2)
                return {"items": items,
                        "unsettled_amount": round(sum(i["amount"] for i in items), 2),
                        "unsettled_net": round(sum(i["net"] for i in items), 2),
                        "by_booster": sorted(groups.values(), key=lambda x: -x["net"]),
                        "unpaid_net": unpaid_net,
                        "paid_net": paid_net,
                        "paid": [dict(r) for r in paid],
                        "auto_settle": cfg["auto_settle"],
                        "deduct_enabled": cfg["deduct_enabled"],
                        "deduct_rate": cfg["deduct_rate"]}
            m = re.match(r"^/api/admin/settlements/pay-booster$", path)
            if m and method == "POST":
                bid = int(body.get("booster_id") or 0)
                with c:
                    c.execute("UPDATE settlements SET status='paid' WHERE booster_id=? AND status='unpaid'", (bid,))
                    n = c.execute("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM settlements WHERE booster_id=? AND status='paid'",
                                  (bid,)).fetchone()
                c.close()
                return {"marked": n["n"], "amount": round(n["s"], 2)}
            m = re.match(r"^/api/admin/settlements/(\d+)/pay$", path)
            if m and method == "POST":
                sid = int(m.group(1))
                with c:
                    c.execute("UPDATE settlements SET status='paid' WHERE id=?", (sid,))
                c.close()
                return {"ok": True}
        finally:
            try:
                c.close()
            except Exception:
                pass
        raise ApiError("接口不存在", 404)


def lan_ips():
    """列出本机可用的局域网 IPv4 地址，方便手机同网访问"""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and not ip.startswith("127."):
                ips.append(ip)
    except Exception:
        pass
    return ips


def main():
    init_db()
    port = int(os.environ.get("PORT", 8899))
    host = os.environ.get("HOST", "0.0.0.0")
    server = ThreadingHTTPServer((host, port), Handler)
    print("=" * 56)
    print("  海鲸电竞 · 英雄联盟陪练下单系统已启动")
    print("  本机访问: http://127.0.0.1:%d" % port)
    if host == "0.0.0.0":
        for ip in lan_ips():
            print("  局域网访问: http://%s:%d" % (ip, port))
    print("  数据文件: %s" % DB_PATH)
    print("  按 Ctrl+C 停止服务")
    print("=" * 56)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止")


if __name__ == "__main__":
    main()