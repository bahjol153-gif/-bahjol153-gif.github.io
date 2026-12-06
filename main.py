#!/usr/bin/env python3
"""dosju.top 真站复刻 — FastAPI + SQLite 全栈后端。

注册/登录用用户名+密码（bcrypt 哈希，永不明文存密码），无短信、无邀请码。
数据：2026-12-06 快照种子（2607 词条、1076 对话、50 用户）+ 用户新产生内容，
全部持久化在 SQLite（dosju.db）。免费托管上 DB 在重启/休眠后会重置为种子
快照（见 README），本地运行时持久保存。

启动：
    pip install -r requirements.txt
    uvicorn main:app --host 0.0.0.0 --port 8000
"""
import json
import os
import secrets
import sqlite3
import threading
import uuid
from datetime import datetime
from pathlib import Path

import bcrypt
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

BASE = Path(__file__).resolve().parent
SEED = BASE / "seed"
# 前端位置：本地 dosju-real/ 下是 ../frontend；Render 部署时是仓库根目录
_cands = [BASE.parent / "frontend", BASE.parent]
FRONTEND = next((p for p in _cands if (p / "index.html").exists()), BASE.parent / "frontend")
DB_PATH = Path(os.environ.get("DOSJU_DB", str(BASE / "dosju.db")))

app = FastAPI(title="dosju-real", version="1.0.0")

_lock = threading.Lock()
_conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
_conn.row_factory = sqlite3.Row
_conn.execute("PRAGMA journal_mode=WAL")
_conn.execute("PRAGMA foreign_keys=ON")


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def q(sql, args=(), one=False, commit=False):
    with _lock:
        cur = _conn.execute(sql, args)
        if commit:
            _conn.commit()
        if one:
            return cur.fetchone()
        return cur.fetchall()


def qdict(row):
    return dict(row) if row is not None else None


# ---------------- schema ----------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  uid TEXT PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT,
  nickname TEXT, region TEXT, avatar TEXT, member_type TEXT DEFAULT '',
  created_at TEXT, auth_type TEXT DEFAULT 'local');
CREATE TABLE IF NOT EXISTS tokens(
  token TEXT PRIMARY KEY, uid TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS scenes(
  id INTEGER PRIMARY KEY, name TEXT, icon TEXT, sort INTEGER, entry_count INTEGER);
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY, scene_id INTEGER, status TEXT, created_at TEXT,
  views INTEGER DEFAULT 0, uid TEXT, nickname TEXT, region TEXT,
  is_seed_post INTEGER DEFAULT 0, data TEXT);
CREATE TABLE IF NOT EXISTS dialogues(
  id INTEGER PRIMARY KEY, scene_id INTEGER, status TEXT, created_at TEXT,
  views INTEGER DEFAULT 0, uid TEXT, nickname TEXT, region TEXT,
  is_seed_post INTEGER DEFAULT 0, data TEXT);
CREATE TABLE IF NOT EXISTS dialogue_details(
  did INTEGER PRIMARY KEY, detail TEXT);
CREATE TABLE IF NOT EXISTS contributions(
  id INTEGER PRIMARY KEY, target_type TEXT, target_id INTEGER, line_index INTEGER,
  parent_id INTEGER, audio_url TEXT, lang TEXT, zh_text TEXT, kk_text TEXT,
  region TEXT, nickname TEXT, uid TEXT, likes INTEGER DEFAULT 0,
  dislikes INTEGER DEFAULT 0, reports INTEGER DEFAULT 0, credit INTEGER DEFAULT 100,
  status TEXT DEFAULT 'normal', created_at TEXT, plays INTEGER DEFAULT 0,
  duration REAL DEFAULT 0, script_type TEXT DEFAULT '', kind TEXT DEFAULT 'kk_text');
CREATE TABLE IF NOT EXISTS votes(
  contribution_id INTEGER, voter_uid TEXT, kind TEXT,
  PRIMARY KEY(contribution_id, voter_uid));
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY, target_type TEXT, target_id INTEGER, uid TEXT,
  nickname TEXT, region TEXT, text TEXT, status TEXT DEFAULT 'normal',
  created_at TEXT, likes INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS comment_votes(
  comment_id INTEGER, voter_uid TEXT, kind TEXT,
  PRIMARY KEY(comment_id, voter_uid));
CREATE TABLE IF NOT EXISTS favorites(
  uid TEXT, key TEXT, label TEXT, PRIMARY KEY(uid, key));
CREATE TABLE IF NOT EXISTS checkins(
  uid TEXT, day TEXT, PRIMARY KEY(uid, day));
CREATE TABLE IF NOT EXISTS coins(
  uid TEXT PRIMARY KEY, coins INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY AUTOINCREMENT, target_type TEXT, target_id INTEGER,
  uid TEXT, reason TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_contrib_target ON contributions(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_contrib_uid ON contributions(uid);
CREATE INDEX IF NOT EXISTS idx_entries_scene ON entries(scene_id);
CREATE INDEX IF NOT EXISTS idx_dialogues_scene ON dialogues(scene_id);
"""


def load_seed(name, default):
    try:
        with open(SEED / name, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def seed():
    for stmt in SCHEMA.split(";"):
        if stmt.strip():
            q(stmt)
    if q("SELECT COUNT(*) c FROM users", one=True)["c"]:
        return
    scenes = load_seed("scenes.json", [])
    for s in scenes:
        q("INSERT OR IGNORE INTO scenes VALUES (?,?,?,?,?)",
          (s.get("id"), s.get("name", ""), s.get("icon", ""), s.get("sort", 0),
           s.get("entry_count", 0)))
    entries = load_seed("entries.json", [])
    for e in entries:
        q("INSERT OR IGNORE INTO entries VALUES (?,?,?,?,?,?,?,?,?,?)",
          (e.get("id"), e.get("scene_id"), e.get("status", "normal"),
           e.get("created_at", ""), e.get("views", 0), e.get("uid", ""),
           e.get("nickname", ""), e.get("region", ""), 1 if e.get("is_seed_post") else 0,
           json.dumps(e, ensure_ascii=False)))
    dialogues = load_seed("dialogues.json", [])
    for d in dialogues:
        q("INSERT OR IGNORE INTO dialogues VALUES (?,?,?,?,?,?,?,?,?,?)",
          (d.get("id"), d.get("scene_id"), d.get("status", "normal"),
           d.get("created_at", ""), d.get("views", 0), d.get("uid", ""),
           d.get("nickname", ""), d.get("region", ""), 1 if d.get("is_seed_post") else 0,
           json.dumps(d, ensure_ascii=False)))
    details = load_seed("dialogue-details.json", {})
    kind_of_group = {"kk_texts": "kk_text", "kk_audios": "kk_audio",
                     "zh_texts": "zh_text", "zh_audios": "zh_audio"}
    for did, det in details.items():
        q("INSERT OR IGNORE INTO dialogue_details VALUES (?,?)",
          (int(did), json.dumps(det, ensure_ascii=False)))
        groups = det.get("groups") or []
        if isinstance(groups, dict):
            groups = [groups]
        for grp in groups:
            for gname, kind in kind_of_group.items():
                for c in grp.get(gname, []) or []:
                    q("""INSERT OR IGNORE INTO contributions
                         (id,target_type,target_id,line_index,parent_id,audio_url,lang,
                          zh_text,kk_text,region,nickname,uid,likes,dislikes,reports,
                          credit,status,created_at,plays,duration,script_type,kind)
                         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                      (c.get("id"), c.get("target_type", "dialogue_line"),
                       c.get("target_id", int(did)), c.get("line_index", 0),
                       c.get("parent_id"), c.get("audio_url", ""), c.get("lang", ""),
                       c.get("zh_text", ""), c.get("kk_text", ""), c.get("region", ""),
                       c.get("nickname", ""), c.get("uid", ""), c.get("likes", 0),
                       c.get("dislikes", 0), c.get("reports", 0), c.get("credit", 100),
                       c.get("status", "normal"), c.get("created_at", ""),
                       c.get("plays", 0), c.get("duration", 0) or 0,
                       c.get("script_type", ""), kind))
    users = load_seed("users-full.json", [])
    for u in users:
        q("""INSERT OR IGNORE INTO users
             (uid,username,password_hash,nickname,region,avatar,member_type,created_at,auth_type)
             VALUES (?,?,?,?,?,?,?,?, 'imported')""",
          (u.get("uid"), None, "", u.get("nickname", ""), u.get("region", ""),
           u.get("avatar", ""), u.get("member_type", ""), ""))
        q("INSERT OR IGNORE INTO coins VALUES (?,?)", (u.get("uid"), 0))
        for w in u.get("works") or []:
            if not w.get("id"):
                continue
            exists = q("SELECT 1 FROM contributions WHERE id=?", (w["id"],), one=True)
            if exists:
                continue
            kind = "kk_audio" if w.get("audio_url") else ("kk_text" if w.get("kk_text") else "zh_text")
            q("""INSERT OR IGNORE INTO contributions
                 (id,target_type,target_id,line_index,parent_id,audio_url,lang,
                  zh_text,kk_text,region,nickname,uid,likes,dislikes,reports,
                  credit,status,created_at,plays,duration,script_type,kind)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
              (w.get("id"), w.get("target_type", "dialogue_line"),
               w.get("target_id", 0), w.get("line_index", 0), None,
               w.get("audio_url", ""), w.get("lang", ""), w.get("zh_text", ""),
               w.get("kk_text", ""), w.get("region", ""), u.get("nickname", ""),
               u.get("uid", ""), w.get("likes", 0), 0, 0, w.get("credit", 100),
               "normal", w.get("created_at", ""), 0, 0, "", kind))
    with _lock:
        _conn.commit()


seed()


# ---------------- helpers ----------------
def err(status, detail):
    return JSONResponse({"detail": detail}, status_code=status)


def auth_user(request: Request):
    h = request.headers.get("authorization", "")
    token = h[7:] if h.lower().startswith("bearer ") else ""
    if not token:
        return None
    row = q("SELECT uid FROM tokens WHERE token=?", (token,), one=True)
    if not row:
        return None
    return qdict(q("SELECT * FROM users WHERE uid=?", (row["uid"],), one=True))


def require_auth(request: Request):
    u = auth_user(request)
    if not u:
        return None, err(401, "请先登录")
    return u, None


def hash_pw(pw: str) -> str:
    return bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt()).decode()


def check_pw(pw: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode("utf-8"), h.encode("utf-8"))
    except Exception:
        return False


def new_token(uid: str) -> str:
    t = secrets.token_urlsafe(32)
    q("INSERT INTO tokens VALUES (?,?,?)", (t, uid, now_str()), commit=True)
    return t


def public_profile(u: dict, with_works=False):
    total_likes = q("SELECT COALESCE(SUM(likes),0) s FROM contributions WHERE uid=? AND status='normal'",
                    (u["uid"],), one=True)["s"]
    voice_count = q("SELECT COUNT(*) c FROM contributions WHERE uid=? AND kind='kk_audio' AND status='normal'",
                    (u["uid"],), one=True)["c"]
    coins = q("SELECT coins FROM coins WHERE uid=?", (u["uid"],), one=True)
    d = {"uid": u["uid"], "nickname": u.get("nickname") or "", "region": u.get("region") or "",
         "avatar": u.get("avatar") or "", "member_type": u.get("member_type") or "",
         "member_until": 0, "redeemed_code": "", "total_likes": total_likes,
         "voice_count": voice_count, "coins": coins["coins"] if coins else 0}
    if with_works:
        rows = q("SELECT * FROM contributions WHERE uid=? AND status='normal' ORDER BY id DESC LIMIT 200",
                 (u["uid"],))
        d["works"] = [contrib_dict(r) for r in rows]
    return d


def contrib_dict(r, voter_uid=None):
    d = {"id": r["id"], "target_type": r["target_type"], "target_id": r["target_id"],
         "line_index": r["line_index"], "parent_id": r["parent_id"],
         "audio_url": r["audio_url"] or "", "lang": r["lang"] or "",
         "zh_text": r["zh_text"] or "", "kk_text": r["kk_text"] or "",
         "region": r["region"] or "", "nickname": r["nickname"] or "",
         "uid": r["uid"] or "", "likes": r["likes"], "dislikes": r["dislikes"],
         "reports": r["reports"], "credit": r["credit"], "status": r["status"],
         "created_at": r["created_at"] or "", "plays": r["plays"],
         "duration": r["duration"] or 0, "script_type": r["script_type"] or "",
         "liked_by_me": 0, "disliked_by_me": 0, "eff_likes": r["likes"]}
    if voter_uid:
        v = q("SELECT kind FROM votes WHERE contribution_id=? AND voter_uid=?",
              (r["id"], voter_uid), one=True)
        if v:
            d["liked_by_me"] = 1 if v["kind"] == "like" else 0
            d["disliked_by_me"] = 1 if v["kind"] == "dislike" else 0
    return d


def entry_dict(r):
    d = json.loads(r["data"])
    d["views"] = r["views"]
    d["status"] = r["status"]
    d["contrib_count"] = q("SELECT COUNT(*) c FROM contributions WHERE target_type='entry' AND target_id=? AND status='normal'",
                           (r["id"],), one=True)["c"]
    return d


def dialogue_dict(r):
    d = json.loads(r["data"])
    d["views"] = r["views"]
    d["status"] = r["status"]
    return d


def add_coins(uid, n):
    q("INSERT INTO coins VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET coins=coins+?",
      (uid, n, n), commit=True)


def get_coins(uid):
    row = q("SELECT coins FROM coins WHERE uid=?", (uid,), one=True)
    return row["coins"] if row else 0


async def form_or_json(request: Request):
    ctype = request.headers.get("content-type", "")
    if "application/json" in ctype:
        try:
            return await request.json()
        except Exception:
            return {}
    try:
        form = await request.form()
        return {k: v for k, v in form.items() if not hasattr(v, "read")}
    except Exception:
        return {}


def has_upload(request: Request):
    ctype = request.headers.get("content-type", "")
    return "multipart/form-data" in ctype


# ---------------- read endpoints ----------------
@app.get("/api/hello")
async def api_hello():
    return {"ok": True}


@app.post("/api/hello")
async def api_hello_post(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    if data.get("nickname") is not None:
        q("UPDATE users SET nickname=? WHERE uid=?", (data["nickname"], u["uid"]), commit=True)
    if data.get("region") is not None:
        q("UPDATE users SET region=? WHERE uid=?", (data["region"], u["uid"]), commit=True)
    if data.get("avatar") is not None:
        q("UPDATE users SET avatar=? WHERE uid=?", (data["avatar"], u["uid"]), commit=True)
    fresh = qdict(q("SELECT * FROM users WHERE uid=?", (u["uid"],), one=True))
    return public_profile(fresh)


@app.get("/api/session")
async def api_session(request: Request):
    u = auth_user(request)
    if u:
        return {"ok": True, "loggedIn": True, "uid": u["uid"], "member": False, "abGroup": "B"}
    return {"ok": True, "loggedIn": False, "uid": "", "member": False, "abGroup": "B"}


@app.get("/api/scenes")
async def api_scenes():
    return [qdict(r) for r in q("SELECT * FROM scenes ORDER BY sort")]


@app.get("/api/daily")
async def api_daily():
    return load_seed("daily.json", [])


@app.get("/api/leaderboard")
async def api_leaderboard():
    rows = q("""SELECT uid, nickname, COUNT(*) contrib_count, COALESCE(SUM(likes),0) total_likes
                FROM contributions WHERE status='normal' GROUP BY uid""")
    by_likes = []
    for r in rows:
        prof = q("SELECT avatar, region FROM users WHERE uid=?", (r["uid"],), one=True)
        by_likes.append({"uid": r["uid"], "nickname": r["nickname"] or "",
                         "region": (prof["region"] if prof else "") or "",
                         "avatar": (prof["avatar"] if prof else "") or "",
                         "total_likes": r["total_likes"], "contrib_count": r["contrib_count"],
                         "score": r["contrib_count"] + r["total_likes"] * 2})
    by_likes.sort(key=lambda x: -x["score"])
    vrows = q("""SELECT uid, nickname, COUNT(*) voice_count FROM contributions
                 WHERE status='normal' AND kind='kk_audio' GROUP BY uid""")
    by_voices = []
    for r in vrows:
        prof = q("SELECT avatar, region FROM users WHERE uid=?", (r["uid"],), one=True)
        by_voices.append({"uid": r["uid"], "nickname": r["nickname"] or "",
                          "region": (prof["region"] if prof else "") or "",
                          "avatar": (prof["avatar"] if prof else "") or "",
                          "voice_count": r["voice_count"]})
    by_voices.sort(key=lambda x: -x["voice_count"])
    return {"by_likes": by_likes[:40], "by_voices": by_voices[:40]}


@app.get("/api/users")
async def api_users():
    out = []
    for u in q("SELECT * FROM users"):
        p = public_profile(qdict(u))
        p["works_count"] = q("SELECT COUNT(*) c FROM contributions WHERE uid=? AND status='normal'",
                             (u["uid"],), one=True)["c"]
        out.append({k: p[k] for k in ("uid", "nickname", "region", "avatar", "total_likes",
                                      "voice_count", "works_count")})
    out.sort(key=lambda x: -x["total_likes"])
    return out


@app.get("/api/me")
async def api_me(uid: str = ""):
    if not uid:
        return JSONResponse({"detail": [{"type": "missing", "loc": ["query", "uid"],
                                        "msg": "Field required", "input": None}]}, status_code=422)
    u = q("SELECT * FROM users WHERE uid=?", (uid,), one=True)
    if u:
        return public_profile(qdict(u), with_works=True)
    nick = ""
    rows = q("SELECT nickname, region FROM contributions WHERE uid=? LIMIT 1", (uid,), one=True)
    if rows:
        nick, region = rows["nickname"], rows["region"]
    else:
        region = ""
    return {"uid": uid, "nickname": nick or "", "region": region or "", "avatar": "",
            "member_type": "", "member_until": 0, "redeemed_code": "", "total_likes": 0,
            "voice_count": 0, "works": []}


@app.get("/api/entries")
async def api_entries(limit: int = 5000, query: str = "", scene_id: str = ""):
    rows = q("SELECT * FROM entries WHERE status='normal' ORDER BY id")
    out = []
    for r in rows:
        if scene_id and str(r["scene_id"]) != str(scene_id):
            continue
        d = entry_dict(r)
        if query:
            if query.lower() not in (d.get("zh_text") or "").lower():
                continue
        out.append(d)
    return out[:max(limit, 0)]


@app.get("/api/dialogues")
async def api_dialogues(limit: int = 5000, query: str = "", scene_id: str = ""):
    rows = q("SELECT * FROM dialogues WHERE status='normal' ORDER BY id")
    out = []
    for r in rows:
        if scene_id and str(r["scene_id"]) != str(scene_id):
            continue
        d = dialogue_dict(r)
        if query:
            hay = (d.get("zh_title") or "") + " " + " ".join(
                (l.get("zh") or "") for l in (d.get("zh_lines") or []) if isinstance(l, dict))
            if query.lower() not in hay.lower():
                continue
        out.append(d)
    return out[:max(limit, 0)]


@app.get("/api/entries/{eid}")
async def api_entry_detail(eid: int, voter: str = ""):
    r = q("SELECT * FROM entries WHERE id=?", (eid,), one=True)
    if not r or r["status"] == "deleted":
        return err(404, "Not Found")
    q("UPDATE entries SET views=views+1 WHERE id=?", (eid,), commit=True)
    d = entry_dict(r)
    d["views"] = r["views"] + 1
    prof = q("SELECT nickname, region FROM users WHERE uid=?", (r["uid"],), one=True)
    d["author_nickname"] = (prof["nickname"] if prof else "") or r["nickname"] or ""
    d["author_region"] = (prof["region"] if prof else "") or r["region"] or ""
    contribs = q("""SELECT * FROM contributions WHERE target_type='entry' AND target_id=?
                    AND status='normal' ORDER BY likes DESC, id ASC""", (eid,))
    d["contributions"] = [contrib_dict(c, voter or None) for c in contribs]
    d["corrections"] = []
    d["examples"] = []
    d["marks"] = []
    d["related"] = []
    return d


@app.get("/api/dialogues/{did}")
async def api_dialogue_detail(did: int, voter: str = ""):
    r = q("SELECT * FROM dialogues WHERE id=?", (did,), one=True)
    if not r or r["status"] == "deleted":
        return err(404, "Not Found")
    q("UPDATE dialogues SET views=views+1 WHERE id=?", (did,), commit=True)
    d = dialogue_dict(r)
    d["views"] = r["views"] + 1
    stored = q("SELECT detail FROM dialogue_details WHERE did=?", (did,), one=True)
    base = json.loads(stored["detail"]) if stored else {}
    lines = d.get("zh_lines") or []
    contribs = q("""SELECT * FROM contributions WHERE target_type='dialogue_line'
                    AND target_id=? AND status='normal' ORDER BY likes DESC, id ASC""", (did,))
    max_line = max([c["line_index"] for c in contribs], default=-1)
    n_groups = max(len(lines), max_line + 1, 1)
    kind_key = {"kk_text": "kk_texts", "kk_audio": "kk_audios",
                "zh_text": "zh_texts", "zh_audio": "zh_audios"}
    groups = [{"zh_texts": [], "zh_audios": [], "kk_texts": [], "kk_audios": []}
              for _ in range(n_groups)]
    for c in contribs:
        li = c["line_index"] or 0
        if li < 0 or li >= n_groups:
            li = 0
        groups[li][kind_key.get(c["kind"], "kk_texts")].append(contrib_dict(c, voter or None))
    d["groups"] = groups
    for k in ("chain", "chainable", "corrections", "related", "examples"):
        d[k] = base.get(k, [] if k in ("chain", "corrections", "related", "examples") else d.get(k))
    return d


@app.get("/api/content/states")
async def api_content_states(entries: str = "", dialogues: str = "", contributions: str = ""):
    out = {"entries": {}, "dialogues": {}, "contributions": {}}
    for ids, table, key in ((entries, "entries", "entries"), (dialogues, "dialogues", "dialogues"),
                            (contributions, "contributions", "contributions")):
        for raw in (ids.split(",") if ids else []):
            try:
                i = int(raw)
            except ValueError:
                continue
            row = q(f"SELECT status FROM {table} WHERE id=?", (i,), one=True)
            out[key][str(i)] = row["status"] if row else "deleted"
    return out


@app.get("/api/checkins")
async def api_checkins_get(uid: str = ""):
    return checkins_payload(uid)


def checkins_payload(uid):
    today = datetime.now().strftime("%Y-%m-%d")
    month = today[:7]
    days = [r["day"] for r in q("SELECT day FROM checkins WHERE uid=? AND day LIKE ?",
                                (uid, month + "%"))]
    return {"days": days, "today": today in days, "coins": get_coins(uid)}


@app.get("/api/favorites")
async def api_favorites_get(uid: str = ""):
    rows = q("SELECT key, label FROM favorites WHERE uid=?", (uid,))
    return {"list": [{"key": r["key"], "label": r["label"]} for r in rows]}


@app.get("/api/hidden-for-me")
async def api_hidden():
    return {"list": []}


@app.get("/api/coins")
async def api_coins_get(uid: str = ""):
    return {"coins": get_coins(uid)}


@app.get("/api/me/likes")
async def api_me_likes():
    return []


@app.get("/api/notifications")
async def api_notifications():
    return []


@app.get("/api/comments")
async def api_comments_get(target_type: str = "", target_id: int = 0, viewer: str = ""):
    rows = q("""SELECT * FROM comments WHERE target_type=? AND target_id=? AND status='normal'
                ORDER BY id ASC""", (target_type, target_id))
    out = []
    for r in rows:
        d = qdict(r)
        d["liked_by_me"] = 0
        if viewer:
            v = q("SELECT kind FROM comment_votes WHERE comment_id=? AND voter_uid=?",
                  (r["id"], viewer), one=True)
            d["liked_by_me"] = 1 if v and v["kind"] == "like" else 0
        out.append(d)
    return out


@app.get("/api/audio/locks")
async def api_audio_locks():
    return {"voices": [], "total": 0}


@app.get("/api/my-uploads")
async def api_my_uploads(uid: str = ""):
    has_text = q("SELECT COUNT(*) c FROM contributions WHERE uid=? AND kind IN ('kk_text','zh_text') AND status='normal'",
                 (uid,), one=True)["c"] > 0
    return {"audio": False, "text": has_text, "textScripts": []}


@app.get("/api/audio/duration")
async def api_audio_duration():
    return err(404, "Not Found")


# ---------------- auth ----------------
@app.post("/api/auth/register")
async def api_register(request: Request):
    data = await form_or_json(request)
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    nickname = (data.get("nickname") or "").strip() or username
    region = (data.get("region") or "").strip()
    if len(username) < 3 or len(username) > 20 or not username.replace("_", "").isalnum():
        return err(400, "用户名需 3-20 位字母、数字或下划线")
    if len(password) < 6:
        return err(400, "密码至少 6 位")
    if q("SELECT 1 FROM users WHERE username=?", (username,), one=True):
        return err(400, "用户名已被注册")
    uid = str(uuid.uuid4())
    q("""INSERT INTO users (uid,username,password_hash,nickname,region,avatar,member_type,created_at,auth_type)
         VALUES (?,?,?,?,?,?,?,?, 'local')""",
      (uid, username, hash_pw(password), nickname, region, "", "", now_str()), commit=True)
    q("INSERT INTO coins VALUES (?,?)", (uid, 100), commit=True)
    token = new_token(uid)
    u = qdict(q("SELECT * FROM users WHERE uid=?", (uid,), one=True))
    d = public_profile(u)
    d.update({"username": username, "token": token, "member": False})
    return d


@app.post("/api/auth/login")
async def api_login(request: Request):
    data = await form_or_json(request)
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    row = q("SELECT * FROM users WHERE username=?", (username,), one=True)
    if not row or row["auth_type"] != "local" or not check_pw(password, row["password_hash"] or ""):
        return err(401, "用户名或密码错误")
    token = new_token(row["uid"])
    d = public_profile(qdict(row))
    d.update({"username": username, "token": token, "member": False})
    return d


@app.post("/api/auth/logout")
async def api_logout(request: Request):
    u = auth_user(request)
    if not u:
        return {"ok": True}
    h = request.headers.get("authorization", "")
    if h.lower().startswith("bearer "):
        q("DELETE FROM tokens WHERE token=?", (h[7:],), commit=True)
    return {"ok": True}


@app.get("/api/auth/me")
async def api_auth_me(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    return public_profile(u, with_works=True)


# ---------------- write endpoints ----------------
def next_id(table):
    row = q(f"SELECT COALESCE(MAX(id),0)+1 n FROM {table}", one=True)
    return row["n"]


@app.post("/api/entries")
async def api_create_entry(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    zh = (data.get("zh_text") or "").strip()
    if not zh:
        return err(400, "先写中文")
    scene_id = int(data.get("scene_id") or 0)
    scene = q("SELECT name FROM scenes WHERE id=?", (scene_id,), one=True)
    nid = next_id("entries")
    row = {"id": nid, "scene_id": scene_id, "zh_text": zh, "zh_note": data.get("zh_note", ""),
           "image_url": "", "status": "normal", "created_at": now_str(), "views": 0,
           "scene_name": scene["name"] if scene else "", "has_image": 0, "contrib_count": 0,
           "kk_count": 0, "kk_audio_count": 0, "rank_score": 0, "plays": 0,
           "target_type": "entry", "is_seed_post": False, "_bucket": 1, "_focus": False,
           "firstUnlocked": False}
    q("INSERT INTO entries VALUES (?,?,?,?,?,?,?,?,?,?)",
      (nid, scene_id, "normal", row["created_at"], 0, u["uid"],
       data.get("nickname") or u["nickname"], data.get("region") or u["region"], 0,
       json.dumps(row, ensure_ascii=False)), commit=True)
    add_coins(u["uid"], 1)
    return row


@app.post("/api/dialogues")
async def api_create_dialogue(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    raw_lines = data.get("zh_lines") or ""
    lines = []
    if isinstance(raw_lines, str):
        try:
            parsed = json.loads(raw_lines)
            if isinstance(parsed, list):
                lines = [{"role": "", "zh": s} if isinstance(s, str) else s for s in parsed]
        except Exception:
            lines = [{"role": "", "zh": raw_lines}] if raw_lines else []
    elif isinstance(raw_lines, list):
        lines = [{"role": "", "zh": s} if isinstance(s, str) else s for s in raw_lines]
    if not lines:
        return err(400, "先写中文")
    zh_title = (data.get("zh_title") or "").strip() or lines[0].get("zh", "")
    scene_id = int(data.get("scene_id") or 0)
    scene = q("SELECT name FROM scenes WHERE id=?", (scene_id,), one=True)
    nid = next_id("dialogues")
    row = {"id": nid, "scene_id": scene_id, "zh_title": zh_title, "zh_lines": lines,
           "nickname": data.get("nickname") or u["nickname"], "uid": u["uid"],
           "region": data.get("region") or u["region"], "status": "normal",
           "created_at": now_str(), "views": 0, "scene_name": scene["name"] if scene else "",
           "kk_count": 0, "kk_audio_count": 0, "rank_score": 0, "plays": 0,
           "target_type": "dialogue_line", "is_seed_post": False, "_author_help": 0,
           "_bucket": 1, "_focus": False, "firstUnlocked": False, "contributors": [],
           "line_count": len(lines), "chainable": False, "preview": zh_title}
    q("INSERT INTO dialogues VALUES (?,?,?,?,?,?,?,?,?,?)",
      (nid, scene_id, "normal", row["created_at"], 0, u["uid"],
       row["nickname"], row["region"], 0, json.dumps(row, ensure_ascii=False)), commit=True)
    q("INSERT INTO dialogue_details VALUES (?,?)",
      (nid, json.dumps({"id": nid, "groups": {"zh_texts": [], "zh_audios": [],
                                              "kk_texts": [], "kk_audios": []},
                        "chain": [], "corrections": [], "related": [], "examples": []},
                       ensure_ascii=False)), commit=True)
    add_coins(u["uid"], 1)
    return row


def insert_contribution(u, target_type, target_id, line_index, kind, kk_text, zh_text, region):
    nid = next_id("contributions")
    q("""INSERT INTO contributions
         (id,target_type,target_id,line_index,parent_id,audio_url,lang,zh_text,kk_text,
          region,nickname,uid,likes,dislikes,reports,credit,status,created_at,plays,
          duration,script_type,kind)
         VALUES (?,?,?,?,NULL,'','',?,?,?,?,?,0,0,0,100,'normal',?,0,0,'',?)""",
      (nid, target_type, target_id, line_index, zh_text or "", kk_text or "",
       region or u["region"], u["nickname"], u["uid"], now_str(), kind), commit=True)
    add_coins(u["uid"], 1)
    row = q("SELECT * FROM contributions WHERE id=?", (nid,), one=True)
    return contrib_dict(row)


@app.post("/api/entries/{eid}/text")
async def api_entry_text(eid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    if has_upload(request):
        return err(400, "暂不支持音频上传，请用文字投稿")
    data = await form_or_json(request)
    kk = (data.get("kk_text") or "").strip()
    zh = (data.get("zh_text") or "").strip()
    if not kk and not zh:
        return err(400, "请填写内容")
    if not q("SELECT 1 FROM entries WHERE id=?", (eid,), one=True):
        return err(404, "Not Found")
    kind = "kk_text" if kk else "zh_text"
    return insert_contribution(u, "entry", eid, 0, kind, kk, zh, data.get("region"))


@app.post("/api/dialogues/{did}/lines/{line_index}/contributions")
async def api_dialogue_contrib(did: int, line_index: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    if has_upload(request):
        return err(400, "暂不支持音频上传，请用文字投稿")
    data = await form_or_json(request)
    kk = (data.get("kk_text") or "").strip()
    zh = (data.get("zh_text") or "").strip()
    if not kk and not zh:
        return err(400, "请填写内容")
    if not q("SELECT 1 FROM dialogues WHERE id=?", (did,), one=True):
        return err(404, "Not Found")
    kind = (data.get("kind") or "").strip()
    if kind not in ("kk_text", "zh_text", "kk_audio", "zh_audio"):
        kind = "kk_text" if kk else "zh_text"
    if kind in ("kk_audio", "zh_audio"):
        return err(400, "暂不支持音频上传，请用文字投稿")
    return insert_contribution(u, "dialogue_line", did, line_index, kind, kk, zh,
                               data.get("region"))


@app.post("/api/entries/{eid}/audio")
async def api_entry_audio(eid: int):
    return err(400, "暂不支持音频上传，请用文字投稿")


@app.post("/api/contributions/{cid}/vote")
async def api_vote(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    kind = (data.get("kind") or "like").strip()
    if kind not in ("like", "dislike"):
        kind = "like"
    row = q("SELECT * FROM contributions WHERE id=?", (cid,), one=True)
    if not row:
        return err(404, "Not Found")
    cur = q("SELECT kind FROM votes WHERE contribution_id=? AND voter_uid=?",
            (cid, u["uid"]), one=True)
    if cur and cur["kind"] == kind:
        q("DELETE FROM votes WHERE contribution_id=? AND voter_uid=?", (cid, u["uid"]), commit=True)
        col = "likes" if kind == "like" else "dislikes"
        q(f"UPDATE contributions SET {col}=MAX(0,{col}-1) WHERE id=?", (cid,), commit=True)
        my_vote = ""
    else:
        q("INSERT INTO votes VALUES (?,?,?) ON CONFLICT(contribution_id,voter_uid) DO UPDATE SET kind=?",
          (cid, u["uid"], kind, kind), commit=True)
        if cur:
            old_col = "likes" if cur["kind"] == "like" else "dislikes"
            q(f"UPDATE contributions SET {old_col}=MAX(0,{old_col}-1) WHERE id=?", (cid,), commit=True)
        col = "likes" if kind == "like" else "dislikes"
        q(f"UPDATE contributions SET {col}={col}+1 WHERE id=?", (cid,), commit=True)
        my_vote = kind
    fresh = q("SELECT * FROM contributions WHERE id=?", (cid,), one=True)
    return {"id": cid, "likes": fresh["likes"], "dislikes": fresh["dislikes"],
            "my_vote": my_vote, "liked_by_me": 1 if my_vote == "like" else 0}


@app.post("/api/contributions/{cid}/like")
async def api_like(cid: int, request: Request):
    return await api_vote(cid, request)


@app.post("/api/comments")
async def api_comment_create(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    text = (data.get("text") or "").strip()
    if not text:
        return err(400, "请填写评论")
    nid = next_id("comments")
    q("""INSERT INTO comments VALUES (?,?,?,?,?,?,?,?,?,0)""",
      (nid, data.get("target_type", ""), int(data.get("target_id") or 0), u["uid"],
       u["nickname"], data.get("region") or u["region"], text, "normal", now_str()), commit=True)
    return qdict(q("SELECT * FROM comments WHERE id=?", (nid,), one=True))


@app.post("/api/comments/{cid}/vote")
async def api_comment_vote(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    kind = (data.get("kind") or "like").strip()
    row = q("SELECT * FROM comments WHERE id=?", (cid,), one=True)
    if not row:
        return err(404, "Not Found")
    cur = q("SELECT kind FROM comment_votes WHERE comment_id=? AND voter_uid=?",
            (cid, u["uid"]), one=True)
    if cur and cur["kind"] == kind:
        q("DELETE FROM comment_votes WHERE comment_id=? AND voter_uid=?", (cid, u["uid"]), commit=True)
        q("UPDATE comments SET likes=MAX(0,likes-1) WHERE id=?", (cid,), commit=True)
        my = ""
    else:
        q("INSERT INTO comment_votes VALUES (?,?,?) ON CONFLICT(comment_id,voter_uid) DO UPDATE SET kind=?",
          (cid, u["uid"], kind, kind), commit=True)
        q("UPDATE comments SET likes=likes+1 WHERE id=?", (cid,), commit=True)
        my = kind
    fresh = q("SELECT * FROM comments WHERE id=?", (cid,), one=True)
    return {"id": cid, "likes": fresh["likes"], "my_vote": my}


@app.delete("/api/comments/{cid}")
async def api_comment_delete(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    row = q("SELECT * FROM comments WHERE id=?", (cid,), one=True)
    if not row:
        return err(404, "Not Found")
    if row["uid"] != u["uid"]:
        return err(403, "只能删除自己的评论")
    q("UPDATE comments SET status='deleted' WHERE id=?", (cid,), commit=True)
    return {"ok": True}


@app.post("/api/content/self-delete")
async def api_self_delete(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    t, tid = data.get("target_type"), int(data.get("target_id") or 0)
    table = "entries" if t == "entry" else "dialogues" if t == "dialogue" else None
    if not table:
        return err(400, "类型错误")
    row = q(f"SELECT uid FROM {table} WHERE id=?", (tid,), one=True)
    if not row:
        return err(404, "Not Found")
    if row["uid"] != u["uid"]:
        return err(403, "只能删除自己的内容")
    q(f"UPDATE {table} SET status='deleted' WHERE id=?", (tid,), commit=True)
    return {"ok": True}


@app.post("/api/contributions/{cid}/self-delete")
async def api_contrib_delete(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    row = q("SELECT uid FROM contributions WHERE id=?", (cid,), one=True)
    if not row:
        return err(404, "Not Found")
    if row["uid"] != u["uid"]:
        return err(403, "只能删除自己的投稿")
    q("UPDATE contributions SET status='deleted' WHERE id=?", (cid,), commit=True)
    return {"ok": True}


@app.post("/api/content/report")
async def api_content_report(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    q("INSERT INTO reports (target_type,target_id,uid,reason,created_at) VALUES (?,?,?,?,?)",
      (data.get("target_type", ""), int(data.get("target_id") or 0), u["uid"],
       data.get("reason", ""), now_str()), commit=True)
    return {"ok": True}


@app.post("/api/contributions/{cid}/report")
async def api_contrib_report(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    q("UPDATE contributions SET reports=reports+1 WHERE id=?", (cid,), commit=True)
    q("INSERT INTO reports (target_type,target_id,uid,reason,created_at) VALUES ('contribution',?,?,?,?)",
      (cid, u["uid"], data.get("reason", ""), now_str()), commit=True)
    return {"ok": True}


@app.post("/api/comments/{cid}/report")
async def api_comment_report(cid: int, request: Request):
    u, e = require_auth(request)
    if e:
        return e
    q("INSERT INTO reports (target_type,target_id,uid,reason,created_at) VALUES ('comment',?,?,?,?)",
      (cid, u["uid"], "", now_str()), commit=True)
    return {"ok": True}


@app.post("/api/favorites/add")
async def api_fav_add(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    q("INSERT OR IGNORE INTO favorites VALUES (?,?,?)",
      (u["uid"], data.get("key", ""), data.get("label", "")), commit=True)
    return {"ok": True}


@app.post("/api/favorites/toggle")
async def api_fav_toggle(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    data = await form_or_json(request)
    key = data.get("key", "")
    cur = q("SELECT 1 FROM favorites WHERE uid=? AND key=?", (u["uid"], key), one=True)
    if cur:
        q("DELETE FROM favorites WHERE uid=? AND key=?", (u["uid"], key), commit=True)
        return {"ok": True, "favorited": False}
    q("INSERT INTO favorites VALUES (?,?,?)", (u["uid"], key, data.get("label", "")), commit=True)
    return {"ok": True, "favorited": True}


@app.post("/api/checkins")
async def api_checkin(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    today = datetime.now().strftime("%Y-%m-%d")
    is_new = q("SELECT 1 FROM checkins WHERE uid=? AND day=?", (u["uid"], today), one=True) is None
    q("INSERT OR IGNORE INTO checkins VALUES (?,?)", (u["uid"], today), commit=True)
    if is_new:
        add_coins(u["uid"], 2)
    return checkins_payload(u["uid"])


@app.post("/api/coins/unlock")
async def api_coins_unlock(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    return {"ok": True, "coins": get_coins(u["uid"])}


@app.post("/api/coins/reward-upload")
async def api_coins_reward(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    add_coins(u["uid"], 2)
    return {"ok": True, "coins": get_coins(u["uid"])}


@app.post("/api/coins/milestone")
async def api_coins_milestone(request: Request):
    u, e = require_auth(request)
    if e:
        return e
    return {"ok": True, "coins": get_coins(u["uid"])}


@app.post("/api/audio/url")
async def api_audio_url():
    return err(400, "音频功能暂未开放")


@app.post("/api/audio/play")
async def api_audio_play():
    return err(400, "音频功能暂未开放")


@app.post("/api/visitor")
async def api_visitor():
    return {"ok": True}


@app.post("/api/events")
async def api_events():
    return {"ok": True}


@app.post("/api/feedback")
async def api_feedback():
    return {"ok": True}


@app.post("/api/appeals")
async def api_appeals():
    return {"ok": True}


@app.post("/api/logout")
async def api_logout(request: Request):
    h = request.headers.get("authorization", "")
    if h.lower().startswith("bearer "):
        q("DELETE FROM tokens WHERE token=?", (h[7:],), commit=True)
    return {"ok": True}


@app.get("/api/admin/{rest:path}")
async def api_admin_block():
    return err(401, "后台令牌错误或已作废")


@app.post("/api/admin/{rest:path}")
async def api_admin_block_post():
    return err(401, "后台令牌错误或已作废")


# ---------------- frontend ----------------
@app.get("/config.js")
async def config_js():
    return PlainTextResponse("window.DOSJU_BACKEND=true;\n",
                             media_type="application/javascript")


@app.get("/")
async def index():
    return FileResponse(FRONTEND / "index.html")


@app.get("/{path:path}")
async def static_files(path: str):
    if path.startswith("api/"):
        return err(404, "Not Found")
    f = FRONTEND / path
    if f.is_file():
        return FileResponse(f)
    return err(404, "Not Found")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
