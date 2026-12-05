/* chala KZ H5 — 公共工具层 */
(function () {
  const CHALA = (window.CHALA = {});

  // ---------- 身份 / 登录 ----------
  const readCookie = (name) => {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  };
  // 游客 uid：localStorage 优先，其次长期 cookie（清 localStorage 后仍可找回）
  CHALA.uid = localStorage.getItem("chala_uid") || "";
  if (!CHALA.uid) {
    CHALA.uid = readCookie("chala_vid") || "";
    if (CHALA.uid) localStorage.setItem("chala_uid", CHALA.uid);
  }
  const isNewUser = !CHALA.uid;
  if (isNewUser) {
    CHALA.uid = (crypto.randomUUID && crypto.randomUUID()) ||
      "u" + Date.now() + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("chala_uid", CHALA.uid);
  }
  // 上报游客 uid：后端登记并写 1 年 cookie，未登录也有稳定身份
  try {
    const fd = new FormData();
    fd.append("uid", CHALA.uid);
    fetch("/api/visitor", { method: "POST", body: fd, keepalive: true })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.uid && d.uid !== CHALA.uid) {
          CHALA.uid = d.uid;
          localStorage.setItem("chala_uid", d.uid);
        }
      })
      .catch(() => {});
  } catch (_) {}
  CHALA.nickname = localStorage.getItem("chala_nickname") || "匿名";
  CHALA.region = localStorage.getItem("chala_region") || "其他";
  CHALA.loggedIn = () => localStorage.getItem("chala_logged") === "1";
  // 构建号：数据缓存按它隔离，新版本读不到旧结构；发版不碰登录态，也不强刷页面
  CHALA.BUILD = "20261204audiofix1";
  CHALA._sessionStale = false;
  CHALA.markSessionStale = function () { CHALA._sessionStale = true; };

  // ---------- 埋点：fire-and-forget，绝不阻塞业务 ----------
  // 统一 page 命名：一律带 .html，空路径/历史 "index" 归一到 "index.html"，保证漏斗 UV 口径一致
  CHALA.pageName = (location.pathname.split("/").pop() || "").split("?")[0] || "index.html";
  if (CHALA.pageName === "index") CHALA.pageName = "index.html";
  CHALA.track = function (event, extra) {
    try {
      const data = new URLSearchParams({
        event, uid: CHALA.uid, nickname: CHALA.nickname || "",
        page: CHALA.pageName,
        target_type: (extra && extra.target_type) || "",
        target_id: (extra && extra.target_id != null) ? String(extra.target_id) : "",
        extra: (extra && extra.detail) || "",
      });
      if (navigator.sendBeacon) navigator.sendBeacon("/api/events", data);
      else fetch("/api/events", { method: "POST", body: data }).catch(() => {});
    } catch (e) { /* 埋点失败不影响业务 */ }
  };
  window.addEventListener("DOMContentLoaded", () => CHALA.track("page_view"));

  // 头像包：透明底统一放大 SVG，Adventurer + Fun Emoji 各 24 张
  CHALA.avatarList = () => {
    const out = [];
    ["adventurer", "fun-emoji"].forEach((style) => {
      for (let i = 1; i <= 24; i++) {
        out.push("avatars/" + style + "-" + String(i).padStart(2, "0") + ".svg");
      }
    });
    return out;
  };
  CHALA.defaultAvatarList = () => CHALA.avatarList().slice(0, 24);
  // 头像包内容会更新，URL 带版本号强制浏览器刷新缓存（localStorage 仍存原始路径）
  CHALA.avatarVer = "20261128zr";
  CHALA.avatarURL = (src) => src ? `${src}?v=${CHALA.avatarVer}` : src;
  CHALA.avatarData = () => localStorage.getItem("chala_avatar") || "";
  const assignedAvatar = CHALA.avatarData();
  if (isNewUser || !assignedAvatar) {
    const list = CHALA.defaultAvatarList();
    localStorage.setItem("chala_avatar", list[Math.floor(Math.random() * list.length)]);
  }

  CHALA.syncProfile = function (d) {
    if (!d) return;
    if (d.nickname) { CHALA.nickname = d.nickname; localStorage.setItem("chala_nickname", d.nickname); }
    if (d.region) { CHALA.region = d.region; localStorage.setItem("chala_region", d.region); }
    if (d.avatar) localStorage.setItem("chala_avatar", d.avatar);
    CHALA.pendingNickname = d.pending_nickname || "";
    window.dispatchEvent(new CustomEvent("chala:profile", { detail: d }));
  };
  CHALA.hello = async function () {
    if (!CHALA.loggedIn()) return;
    try {
      // 头像随 hello 双向同步：本地值上行、服务端值下行覆盖（头像无需审核）
      const r = await fetch("/api/hello", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ uid: CHALA.uid, avatar: CHALA.avatarData() }),
      });
      if (r.ok) CHALA.syncProfile(await r.json());
    } catch (e) { /* offline */ }
  };
  CHALA.syncAvatar = async function (src) {
    if (!CHALA.loggedIn()) return;
    try {
      const r = await fetch("/api/hello", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ uid: CHALA.uid, avatar: src || "" }),
      });
      if (r.ok) CHALA.syncProfile(await r.json());
    } catch (e) { /* offline */ }
  };
  CHALA.submitProfile = async function (nickname, region) {
    if (!CHALA.loggedIn()) return null;
    try {
      const r = await fetch("/api/hello", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ uid: CHALA.uid, nickname: nickname || "", region: region || "" }),
      });
      if (!r.ok) return null;
      const d = await r.json();
      CHALA.syncProfile(d);
      CHALA.invalidateCache("/api/me");
      return d;
    } catch (e) { return null; }
  };

  // ---------- API ----------
  CHALA.get = async function (path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status);
    return r.json();
  };

  // ---------- 实时内容可见性：不进按日缓存，专门拦截下架/删除/仅我隐藏 ----------
  CHALA._stateWatchers = [];
  CHALA._stateCache = { key: "", data: null, exp: 0 };
  CHALA.watchContentStates = function (getTargets, cb) {
    CHALA._stateWatchers.push({ getTargets: getTargets, cb: cb });
  };
  CHALA.getContentStates = async function (targets, force) {
    const groups = { entries: [], dialogues: [], contributions: [] };
    const list = typeof targets === "function" ? targets() : (targets || []);
    list.forEach((t) => {
      const key = t.type === "entry" ? "entries" : t.type === "dialogue" ? "dialogues"
        : t.type === "contribution" ? "contributions" : "";
      if (key && t.id) groups[key].push(Number(t.id));
    });
    Object.keys(groups).forEach((k) => { groups[k] = [...new Set(groups[k])]; });
    const key = JSON.stringify(groups);
    if (!force && CHALA._stateCache.key === key && CHALA._stateCache.exp > Date.now()) {
      return CHALA._stateCache.data;
    }
    const p = new URLSearchParams();
    if (groups.entries.length) p.set("entries", groups.entries.join(","));
    if (groups.dialogues.length) p.set("dialogues", groups.dialogues.join(","));
    if (groups.contributions.length) p.set("contributions", groups.contributions.join(","));
    if (![...p.keys()].length) return { entries: {}, dialogues: {}, contributions: {} };
    const data = await CHALA.get("/api/content/states?" + p.toString());
    CHALA._stateCache = { key: key, data: data, exp: Date.now() + 3000 };
    return data;
  };
  CHALA._collectStateTargets = function () {
    const out = [];
    CHALA._stateWatchers.forEach((w) => {
      try {
        const list = typeof w.getTargets === "function" ? w.getTargets() : w.getTargets;
        (list || []).forEach((t) => out.push(t));
      } catch (_) {}
    });
    return out;
  };
  CHALA.refreshContentStates = async function () {
    const targets = CHALA._collectStateTargets();
    if (!targets.length) return null;
    try {
      const data = await CHALA.getContentStates(targets, true);
      CHALA._stateWatchers.forEach((w) => { try { w.cb(data); } catch (_) {} });
      return data;
    } catch (_) { return null; }
  };
  setInterval(() => { if (!document.hidden) CHALA.refreshContentStates(); }, 12000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) CHALA.refreshContentStates();
  });
  window.addEventListener("focus", () => CHALA.refreshContentStates());

  // ---------- 按日缓存：公开数据当日只取一次；用户私有数据仍走实时接口 ----------
  CHALA._dayStamp = function () {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  CHALA._dayPrefix = function () {
    return "chala_daycache_v3:" + CHALA.BUILD + ":" + CHALA._dayStamp() + ":" + (CHALA.uid || "guest") + ":";
  };
  CHALA._apiCache = new Map();
  CHALA._sig = function (v) {
    try { return JSON.stringify(v); } catch (_) { return String(v); }
  };
  CHALA.clearDayCache = function () {
    const prefix = CHALA._dayPrefix();
    const readyPrefix = "chala_day_ready_v3:" + CHALA.BUILD + ":";
    try {
      Object.keys(localStorage).filter((k) => k.indexOf(prefix) === 0 ||
        k.indexOf(readyPrefix) === 0)
        .forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  };
  CHALA.trimDailyData = function (key, data) {
    if (Array.isArray(data) && /^\/api\/(entries|dialogues)\?/.test(key)) {
      const entry = key.indexOf("/api/entries") === 0;
      return data.map((r) => {
        const first = (r.contributors || []).find((c) => c.audio_url) || {};
        const o = {
          id: r.id, scene_name: r.scene_name, kk_count: r.kk_count,
          kk_audio_count: r.kk_audio_count, rank_score: r.rank_score,
          _bucket: r._bucket, is_seed_post: r.is_seed_post, firstUnlocked: r.firstUnlocked,
          // 保留第一条有语音的贡献者 url/id：首页雷达按钮要靠它直接播放或判定进详情
          listenAudio: first.audio_url || "", listenCid: first.id || 0,
          contributors: (r.contributors || []).slice(0, 3).map((c) => ({
            uid: c.uid, nickname: c.nickname, region: c.region,
          })),
        };
        if (entry) o.zh_text = r.zh_text;
        else {
          o.zh_title = r.zh_title;
          o.zh_lines = (r.zh_lines || []).slice(0, 1).map((l) => ({ zh: l.zh }));
        }
        return o;
      });
    }
    if (key.indexOf("/api/leaderboard") === 0 && data && data.by_likes) {
      return { by_likes: data.by_likes.slice(0, 40).map((r) => ({
        uid: r.uid, nickname: r.nickname, region: r.region,
        total_likes: r.total_likes, contrib_count: r.contrib_count,
      })) };
    }
    return data;
  };
  CHALA._bulk = function (data) {
    return Array.isArray(data) && data.length > 200;
  };
  CHALA.storeDaily = function (key, data) {
    const payload = CHALA.trimDailyData(key, data);
    try {
      localStorage.setItem(CHALA._dayPrefix() + key,
        JSON.stringify({ day: CHALA._dayStamp(), uid: CHALA.uid || "guest", data: payload }));
    } catch (_) {}
    if (!CHALA._bulk(payload)) {
      CHALA._apiCache.set(key, { data: payload, sig: CHALA._sig(payload) });
    }
    return payload;
  };
  CHALA.peekDaily = function (key) {
    let raw = null;
    try { raw = localStorage.getItem(CHALA._dayPrefix() + key); } catch (_) {}
    if (!raw) return null;
    try {
      const box = JSON.parse(raw);
      if (box.day !== CHALA._dayStamp() || box.uid !== (CHALA.uid || "guest")) return null;
      if (!CHALA._bulk(box.data)) {
        CHALA._apiCache.set(key, { data: box.data, sig: CHALA._sig(box.data) });
      }
      return box.data;
    } catch (_) { return null; }
  };
  CHALA.dailyGet = function (key, onData, opts) {
    opts = opts || {};
    const hit = opts.force ? null : CHALA.peekDaily(key);
    if (hit != null) { try { onData(hit, true); } catch (_) {} return; }
    CHALA.get(key).then((data) => {
      const stored = CHALA.storeDaily(key, data);
      try { onData(stored, false); } catch (_) {}
    }).catch((e) => { if (!hit && opts.onError) opts.onError(e); });
  };
  CHALA.dailyGetMany = function (paths, onData, opts) {
    const key = paths.join("|");
    CHALA.dailyGet(key, onData, opts);
  };
  CHALA.prefetchDaily = function (key) {
    if (CHALA.peekDaily(key) != null) return;
    const run = () => CHALA.get(key).then((data) => CHALA.storeDaily(key, data)).catch(() => {});
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1200 });
    else setTimeout(run, 500);
  };
  CHALA.dailyLoad = function (key) {
    const hit = CHALA.peekDaily(key);
    if (hit != null) return Promise.resolve(hit);
    return CHALA.get(key).then((data) => CHALA.storeDaily(key, data));
  };
  CHALA.clearOldDayCaches = function () {
    const day = CHALA._dayStamp();
    const keepCache = "chala_daycache_v3:" + CHALA.BUILD + ":" + day + ":";
    const keepReady = "chala_day_ready_v3:" + CHALA.BUILD + ":" + day + ":";
    try {
      Object.keys(localStorage).filter((k) =>
        (k.indexOf("chala_daycache_v") === 0 && k.indexOf(keepCache) !== 0) ||
        (k.indexOf("chala_day_ready_v") === 0 && k.indexOf(keepReady) !== 0)
      ).forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  };
  CHALA.preloadDay = function (force) {
    const day = CHALA._dayStamp();
    const uid = CHALA.uid || "guest";
    const readyKey = "chala_day_ready_v3:" + CHALA.BUILD + ":" + day + ":" + uid;
    if (!force) {
      try { if (localStorage.getItem(readyKey) === "1") return; } catch (_) {}
    }
    const run = async () => {
      CHALA.clearOldDayCaches();
      const paths = ["/api/scenes", "/api/entries?limit=5000", "/api/dialogues?limit=5000",
        "/api/leaderboard", "/api/entries?limit=50"];
      const vals = await Promise.all(paths.map((p) => CHALA.dailyLoad(p).catch(() => null)));
      [vals[1], vals[2]].forEach((rows, idx) => {
        (rows || []).slice(0, 8).forEach((r) => {
          const tp = idx === 0 ? "entries" : "dialogues";
          CHALA.prefetchDaily(`/api/${tp}/${r.id}?voter=${encodeURIComponent(uid)}`);
        });
      });
      try { localStorage.setItem(readyKey, "1"); } catch (_) {}
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 800 });
    else setTimeout(run, 150);
  };
  CHALA._bootDay = CHALA._dayStamp();
  CHALA.ensureDay = function () {
    const day = CHALA._dayStamp();
    if (day === CHALA._bootDay) return;
    CHALA._bootDay = day;
    CHALA.preloadDay(true);
  };
  window.addEventListener("focus", CHALA.ensureDay);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) CHALA.ensureDay(); });
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest) CHALA.ensureDay();
  }, true);
  CHALA.preloadDay();
  try {
    const nav = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || null;
    if (nav && nav.type === "reload") CHALA.clearDayCache();
  } catch (_) {}
  CHALA.invalidateCache = function (prefix) {
    if (!prefix) { CHALA._apiCache.clear(); CHALA.clearDayCache(); return; }
    [...CHALA._apiCache.keys()].forEach((k) => {
      if (k.indexOf(prefix) === 0) CHALA._apiCache.delete(k);
    });
  };
  CHALA.cachedGet = function (path, onData, opts) {
    opts = opts || {};
    const hit = CHALA._apiCache.get(path);
    if (hit && !opts.force) {
      try { onData(hit.data, true); } catch (_) {}
    }
    fetch(path).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status);
      return r.json();
    }).then((data) => {
      const sig = CHALA._sig(data);
      if (hit && sig === hit.sig) return;
      CHALA._apiCache.set(path, { data: data, sig: sig });
      try { onData(data, false); } catch (_) {}
    }).catch((e) => {
      if (!hit && opts.onError) opts.onError(e);
    });
  };
  CHALA.cachedGetMany = function (paths, onData, opts) {
    opts = opts || {};
    const key = paths.join("|");
    const hit = CHALA._apiCache.get(key);
    if (hit && !opts.force) {
      try { onData(hit.data, true); } catch (_) {}
    }
    Promise.all(paths.map((p) => CHALA.get(p))).then((data) => {
      const sig = CHALA._sig(data);
      if (hit && sig === hit.sig) return;
      CHALA._apiCache.set(key, { data: data, sig: sig });
      try { onData(data, false); } catch (_) {}
    }).catch((e) => {
      if (!hit && opts.onError) opts.onError(e);
    });
  };
  CHALA.showVeil = function (text) {
    let el = document.getElementById("chalaVeil");
    if (!el) {
      el = document.createElement("div");
      el.id = "chalaVeil";
      el.className = "veil";
      document.body.appendChild(el);
    }
    el.innerHTML = '<div class="veil-inner"><div class="veil-spin"></div><div>'
      + CHALA.esc(text || "加载中…") + '</div></div>';
    el.classList.add("show");
    el.classList.remove("hide");
  };
  CHALA.hideVeil = function () {
    const el = document.getElementById("chalaVeil");
    if (!el) return;
    el.classList.add("hide");
    setTimeout(() => el.remove(), 320);
  };
  CHALA.postForm = async function (path, data) {
    const body = new URLSearchParams();
    Object.keys(data || {}).forEach((k) => {
      if (data[k] !== undefined && data[k] !== null) body.append(k, data[k]);
    });
    const r = await fetch(path, { method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    if (r.status === 401) {
      CHALA.markSessionStale();
      CHALA.toast("登录已过期，请重新登录");
      throw new Error("登录已过期，请重新登录");
    }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status);
    const out = await r.json();
    CHALA.invalidateCache();
    CHALA.refreshContentStates();
    return out;
  };
  CHALA.postFile = async function (path, fields, fileField, file) {
    const fd = new FormData();
    Object.keys(fields || {}).forEach((k) => {
      if (fields[k] !== undefined && fields[k] !== null) fd.append(k, fields[k]);
    });
    if (file) {
      let fname = file.name;
      if (!fname) {
        const t = String(file.type || "");
        const ext = t.indexOf("mp4") >= 0 ? "m4a" : t.indexOf("ogg") >= 0 ? "ogg"
          : t.indexOf("mpeg") >= 0 || t.indexOf("mp3") >= 0 ? "mp3" : "webm";
        fname = "rec." + ext;
      }
      fd.append(fileField, file, fname);
    }
    const r = await fetch(path, { method: "POST", body: fd });
    if (r.status === 401) {
      CHALA.markSessionStale();
      CHALA.toast("登录已过期，请重新登录");
      throw new Error("登录已过期，请重新登录");
    }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.status);
    const out = await r.json();
    CHALA.invalidateCache();
    CHALA.refreshContentStates();
    return out;
  };

  // ---------- toast / 弹窗 ----------
  let toastTimer = null;
  CHALA.toast = function (msg, ms) {
    let el = document.querySelector(".toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms || 1800);
  };
  CHALA.sheet = function (id, html, opts) {
    let mask = document.getElementById(id);
    if (!mask) {
      mask = document.createElement("div");
      mask.className = "mask"; mask.id = id;
      mask.innerHTML = `<div class="sheet"><div class="sheet-handle"></div>${html}</div>`;
      document.body.appendChild(mask);
      mask.addEventListener("click", (e) => {
        if (e.target === mask && mask.dataset.outsideClose !== "0") mask.classList.remove("show");
      });
    } else {
      mask.querySelector(".sheet").innerHTML = `<div class="sheet-handle"></div>` + html;
    }
    mask.dataset.outsideClose = opts && opts.outsideClose === false ? "0" : "1";
    mask.classList.add("show");
    return mask;
  };
  CHALA.closeSheet = (id) => {
    const m = document.getElementById(id);
    if (m) m.classList.remove("show");
  };
  CHALA.dialog = function (id, title, bodyHTML, okText, onOk) {
    let mask = document.getElementById(id);
    if (!mask) {
      mask = document.createElement("div");
      mask.className = "dialog-mask"; mask.id = id;
      document.body.appendChild(mask);
    }
    mask.innerHTML = `<div class="dialog-box">
      <div class="dialog-title">${title}</div>${bodyHTML || ""}
      <div class="dialog-actions">
        <button class="btn gray" data-act="cancel">取消</button>
        <button class="btn" data-act="ok">${okText || "确认"}</button>
      </div></div>`;
    mask.classList.add("show");
    mask.querySelector('[data-act="cancel"]').onclick = () => mask.classList.remove("show");
    mask.querySelector('[data-act="ok"]').onclick = () => {
      if (onOk && onOk(mask) === false) return;
      mask.classList.remove("show");
    };
    mask.onclick = (e) => { if (e.target === mask) mask.classList.remove("show"); };
    return mask;
  };

  // ---------- 录音 ----------
  CHALA.Recorder = function () { this.stream = null; this.mr = null; this.chunks = []; this.blob = null; this.startedAt = 0; };
  CHALA.Recorder.prototype.start = async function () {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.mr = new MediaRecorder(this.stream);
    this.mr.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.mr.start();
    this.startedAt = Date.now();
  };
  CHALA.Recorder.prototype.stop = function () {
    return new Promise((resolve) => {
      this.mr.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop());
        this.blob = new Blob(this.chunks, { type: this.mr.mimeType || "audio/webm" });
        this.blob._chalaDuration = Math.max(0.1, (Date.now() - this.startedAt) / 1000);
        resolve(this.blob);
      };
      this.mr.stop();
    });
  };
  const MIC_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  CHALA.micSVG = MIC_SVG;

  // 金币图标：默认带光晕+闪闪星；mini 版无光晕无闪星（用于按钮内联）
  let _coinSeq = 0;
  const coinBodySVG = () => `<svg class="body" viewBox="0 0 60 60">
    <circle cx="30" cy="30" r="26" fill="#FFD53E" stroke="#4A2B33" stroke-width="5"/>
    <circle cx="30" cy="30" r="18" fill="none" stroke="#C99A1E" stroke-width="3" stroke-dasharray="4 5"/>
    <path d="M30 19 l3.2 6.8 7.4 1 -5.4 5.2 1.4 7.4 -6.6 -3.6 -6.6 3.6 1.4 -7.4 -5.4 -5.2 7.4 -1z" fill="#FFF3C2" stroke="#C99A1E" stroke-width="2"/>
  </svg>`;
  CHALA.coinSVG = function (opts) {
    opts = opts || {};
    if (opts.mini) return `<span class="coin-mini">${coinBodySVG()}</span>`;
    const s = "cg" + (++_coinSeq);
    if (opts.gauge) return coinBodySVG();
    const halo = s + "Halo", bloom = s + "Bloom", dot = s + "Dot";
    const glow = opts.glow === false ? "" : `<svg class="coin-glow${opts.static ? " coin-static" : ""}" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <radialGradient id="${halo}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#FFF8CE" stop-opacity=".95"/>
          <stop offset="25%" stop-color="#FFDF6B" stop-opacity=".78"/>
          <stop offset="50%" stop-color="#FFD53E" stop-opacity=".55"/>
          <stop offset="75%" stop-color="#FFC42E" stop-opacity=".3"/>
          <stop offset="100%" stop-color="#FFC42E" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="${bloom}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#FFE486" stop-opacity=".5"/>
          <stop offset="100%" stop-color="#FFD53E" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="${dot}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
          <stop offset="30%" stop-color="#FFF6C2" stop-opacity=".95"/>
          <stop offset="100%" stop-color="#FFD53E" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle class="glow-halo" cx="60" cy="60" r="60" fill="url(#${halo})"/>
      ${opts.sparkle === false ? "" : `<g class="glow-sparks">
        <g class="sp"><circle cx="60" cy="14" r="13" fill="url(#${bloom})"/><circle cx="60" cy="14" r="5.5" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="89" cy="24" r="10" fill="url(#${bloom})"/><circle cx="89" cy="24" r="4" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="105" cy="55" r="14" fill="url(#${bloom})"/><circle cx="105" cy="55" r="6.2" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="92" cy="89" r="11" fill="url(#${bloom})"/><circle cx="92" cy="89" r="4.4" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="60" cy="106" r="12" fill="url(#${bloom})"/><circle cx="60" cy="106" r="5" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="27" cy="94" r="10" fill="url(#${bloom})"/><circle cx="27" cy="94" r="4" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="13" cy="57" r="13" fill="url(#${bloom})"/><circle cx="13" cy="57" r="5.6" fill="url(#${dot})"/></g>
        <g class="sp"><circle cx="29" cy="23" r="11" fill="url(#${bloom})"/><circle cx="29" cy="23" r="4.6" fill="url(#${dot})"/></g>
      </g>`}
    </svg>`;
    return glow + coinBodySVG();
  };
  const THANKS_COIN = () => CHALA.coinSVG();
  const UNLOCK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.9"/></svg>`;

  // 二选一意外退出兜底：金币在 settle 时已到账，刷新/杀后台后告知用户默认选了金币
  const PENDING_THANKS_KEY = "chala_pending_thanks";
  window.addEventListener("DOMContentLoaded", () => {
    try {
      const raw = localStorage.getItem(PENDING_THANKS_KEY);
      if (!raw) return;
      localStorage.removeItem(PENDING_THANKS_KEY);
      const p = JSON.parse(raw);
      if (p && Number(p.amount) > 0) setTimeout(() => CHALA.toast(`已默认为你领取金币 +${p.amount}`), 400);
    } catch (_) {}
  });

  CHALA.showThanksSheet = function (id, onOk, opts) {
    opts = opts || {};
    const noReward = opts.already || !(Number(opts.amount) > 0);
    const repeated = !!(opts.choice && opts.already);
    if (opts.choice && !repeated) {
      try { localStorage.setItem(PENDING_THANKS_KEY, JSON.stringify({ amount: opts.amount, ts: Date.now() })); } catch (_) {}
    }
    const amount = noReward ? `<div class="coin-amount">金币已领取</div>`
      : `<div class="coin-amount">金币+${opts.amount}</div>`;
    const unlockHit = `<span class="choice-unlock-hit-wrap"><span class="choice-unlock-hit">${UNLOCK_ICON}</span></span>`;
    const unlockPrice = opts.unlockPrice == null ? 1 : (Number(opts.unlockPrice) || 0);
    // 第 1 条已解锁→免费：只显示「解锁全帖」；否则显示「N🪙解锁全帖」
    const unlockLabel = unlockPrice > 0
      ? `${unlockPrice}${CHALA.coinSVG({ mini: true })}解锁全帖`
      : "解锁全帖";
    const choice = opts.choice && !repeated ? `<div class="choice-hero">
      <button class="choice-side choice-coin" data-take-coins aria-label="领取金币">
        <span class="coin-float">${CHALA.coinSVG()}</span>
        <span class="choice-side-label">金币+${opts.amount}</span>
      </button>
      <span class="choice-or">还是</span>
      <button class="choice-side choice-unlock" data-unlock-post aria-label="解锁全帖">
        ${unlockHit}
        <span class="choice-side-label choice-unlock-label">${unlockLabel}</span>
      </button>
    </div>` : "";
    const repeatedHTML = repeated ? `<div class="choice-hero single">
      <button class="choice-side" data-repeat-done aria-label="${opts.priorChoice === "unlock" ? "已解锁该帖" : "已领取"}">
        ${opts.priorChoice === "unlock" ? unlockHit : `<span class="coin-float">${CHALA.coinSVG()}</span>`}
        <span class="choice-side-label">${opts.priorChoice === "unlock" ? "已解锁该帖" : "已领取"}</span>
      </button>
    </div>` : "";
    const title = opts.title || (opts.choice && !repeated
      ? "谢谢你为哈萨克语学习社区<br>做出的贡献！你想要："
      : "谢谢你为哈萨克语学习社区<br>做出的贡献！");
    const mask = CHALA.sheet(id, `
      <div class="thanks-sheet">
        <div class="thanks-title">${title}</div>
        ${opts.choice ? "" : `<div class="coin">${THANKS_COIN()}</div>`}
        ${opts.choice ? "" : amount}
        ${choice}
        ${repeatedHTML}
        ${opts.choice ? "" : '<button class="btn thanks-ok" data-thanks-ok>收下</button>'}
      </div>`);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try { localStorage.removeItem(PENDING_THANKS_KEY); } catch (_) {}
      CHALA.closeSheet(id);
      if (onOk) onOk();
    };
    // 点击遮罩空白处关闭也触发 onOk（确保上传后无论怎么关弹窗都会刷新）
    mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
    const okBtn = mask.querySelector("[data-thanks-ok]");
    if (okBtn) okBtn.onclick = close;
    const take = mask.querySelector("[data-take-coins]");
    if (take) take.onclick = close;
    const repeatDone = mask.querySelector("[data-repeat-done]");
    if (repeatDone) repeatDone.onclick = close;
    const unlock = mask.querySelector("[data-unlock-post]");
    if (unlock) unlock.onclick = async () => {
      try {
        const res = await CHALA.postForm("/api/coins/unlock", {
          target_type: opts.targetType || "entry", target_id: opts.targetId || 0, action: "all_post",
        });
        CHALA.setCoins(res.coins);
        CHALA.toast(res.spent ? `已解锁全帖，消耗 ${res.spent} 金币` : "已免费解锁全帖");
        close();
      } catch (e) { CHALA.toast(e.message || "解锁失败"); }
    };
    return mask;
  };

  // 录音组件：可弹窗用，也可直接嵌在页面里（左右居中的大圆按钮）
  CHALA.mountRecorder = function (container, onCancel, onConfirm, withCancel, opts) {
    const secure = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    opts = opts || {};
    const ref = opts.refVoice || null;
    const refHTML = ref ? `<div class="rec-ref">
      <div class="rec-ref-label">可跟读</div>
      <div class="rec-preview-card">
        <div class="contrib-person">
          ${CHALA.avatarFor(ref.nickname || "匿名", 38, ref.uid)}
          <div class="contrib-name conv-name">${CHALA.esc(ref.nickname || "匿名")}</div>
        </div>
        <div class="contrib-card playable" data-audio="${CHALA.esc(ref.ref)}">
          <div class="audio-row">
            <div class="audio-meta">
              <button class="radar-play" data-audio="${CHALA.esc(ref.ref)}">${CHALA.radarSVG}<span class="voice-label">${(CHALA.audioSecondsCache && CHALA.audioSecondsCache[ref.ref]) || 1}"</span></button>
            </div>
          </div>
        </div>
      </div>
    </div>` : "";
    const myText = String(opts.myText || "");
    const myTextRTL = CHALA.isArabic(myText);
    const myTextHTML = myText ? `<div class="peer-note">
      <div class="peer-note-tip">录入语音请和你上传的文字一致</div>
      <div class="peer-text-bubble"${myTextRTL ? ' dir="rtl" style="text-align:right"' : ""}>${CHALA.esc(myText)}</div>
    </div>` : "";
    container.innerHTML = `
      <div class="rec-stage">
        <button class="rec-big">${MIC_SVG}<span>轻点开始录音</span></button>
      </div>
      ${myTextHTML}
      ${refHTML}
      <div class="rec-preview"></div>
      ${secure ? "" : `<div class="rec-insecure">手机浏览器录音需 HTTPS。<a class="https-link" href="https://${location.hostname}:8444${location.pathname}${location.search}">点此切换到 HTTPS</a> 并允许麦克风；也可直接选音频文件。</div>`}
      ${secure ? "" : `<input type="file" accept="audio/*" class="rec-file" style="width:100%;margin-top:10px">`}
      <div class="dialog-actions center">
        ${withCancel ? `<button class="btn gray" data-rec-cancel>取消</button>` : ""}
        <button class="btn" data-rec-ok disabled>确认</button>
      </div>`;
    const big = container.querySelector(".rec-big");
    const ok = container.querySelector("[data-rec-ok]");
    const cancel = container.querySelector("[data-rec-cancel]");
    const preview = container.querySelector(".rec-preview");
    const refBtn = container.querySelector(".rec-ref .radar-play");
    if (refBtn && ref) {
      refBtn.onclick = () => CHALA.playAudio(ref.ref, refBtn);
      CHALA.secondsLabel(ref.ref, refBtn.querySelector(".voice-label"));
    }
    const backBtn = document.querySelector(".back-btn");
    const backHref = backBtn ? backBtn.getAttribute("href") : null;
    const setBackDisabled = (on) => {
      if (!backBtn) return;
      backBtn.classList.toggle("disabled", on);
      if (on) backBtn.removeAttribute("href");
      else if (backHref !== null) backBtn.setAttribute("href", backHref);
    };
    setBackDisabled(false);
    const setRecording = (on) => { if (cancel) cancel.disabled = on; };
    let rec = null, blob = null, state = "idle";
    const showBlob = () => {
      const url = URL.createObjectURL(blob);
      preview.innerHTML = `<div class="rec-preview-label">你的语音</div>
      <div class="rec-preview-card">
        <div class="contrib-person">
          ${CHALA.avatarFor(CHALA.nickname, 38, CHALA.uid)}
          <div class="contrib-name conv-name">${CHALA.esc(CHALA.nickname)}</div>
          <div class="contrib-region">${CHALA.esc(CHALA.shortRegion(CHALA.region))}</div>
        </div>
        <div class="contrib-card playable" data-audio="${url}">
          <div class="audio-row">
            <div class="audio-meta">
              <button class="radar-play" data-audio="${url}">${CHALA.radarSVG}<span class="voice-label">1"</span></button>
            </div>
          </div>
        </div>
      </div>`;
      // 预览是本地 blob，不能走服务端签名播放（/api/audio/url 不认 blob: 引用）
      const radar = preview.querySelector(".radar-play");
      const localAudio = window._chalaRecPreviewAudio || (window._chalaRecPreviewAudio = new Audio());
      const playLocal = () => {
        if (!localAudio.paused && localAudio.dataset.recUrl === url) {
          localAudio.pause();
          radar.classList.remove("playing");
          return;
        }
        localAudio.src = url;
        localAudio.load();
        localAudio.dataset.recUrl = url;
        localAudio.play().then(() => {
          radar.classList.add("playing");
          localAudio.onended = () => radar.classList.remove("playing");
          localAudio.onerror = () => { radar.classList.remove("playing"); CHALA.toast("录音格式不被当前浏览器支持"); };
        }).catch((e) => CHALA.toast("播放失败：" + ((e && e.name) || "格式或文件过大")));
      };
      preview.querySelectorAll("[data-audio]").forEach((el) => {
        el.onclick = (e) => { e.stopPropagation(); playLocal(); };
      });
      if (blob._chalaDuration > 0) {
        radar.querySelector(".voice-label").textContent = Math.ceil(blob._chalaDuration) + '"';
      } else {
        CHALA.secondsLabel(url, radar.querySelector(".voice-label")).then((sec) => {
          if (sec > 0 && blob) blob._chalaDuration = sec;
        });
      }
      ok.disabled = false;
      big.innerHTML = MIC_SVG + "<span>轻点重新录音</span>";
    };
    big.onclick = async () => {
      if (!secure) { CHALA.toast("请用 HTTPS 打开或选择音频文件"); return; }
      if (state !== "recording") {
        rec = new CHALA.Recorder();
        setRecording(true);
        try { await rec.start(); } catch (e) { setRecording(false); setBackDisabled(false); CHALA.toast("麦克风未授权：" + e.message); return; }
        state = "recording";
        setBackDisabled(true);
        ok.disabled = true;
        big.classList.add("active");
        big.innerHTML = '<span class="rec-wave"><i></i><i></i><i></i><i></i><i></i></span><span>轻点完成录音</span>';
        return;
      }
      blob = await rec.stop();
      state = "recorded";
      setBackDisabled(false);
      setRecording(false);
      big.classList.remove("active");
      showBlob();
    };
    const fileInput = container.querySelector(".rec-file");
    if (fileInput) fileInput.onchange = () => {
      if (fileInput.files[0]) { blob = fileInput.files[0]; setRecording(false); showBlob(); }
    };
    if (cancel) cancel.onclick = () => {
      if (state === "recording") return;
      if (onCancel) onCancel();
    };
    ok.onclick = async () => {
      if (!blob || ok.disabled) return;
      const payload = blob;
      blob = null;
      ok.disabled = true;
      try { await onConfirm(payload); }
      catch (e) { blob = payload; ok.disabled = false; throw e; }
    };
  };
  CHALA.openRecordSheet = function (title, onConfirm, opts) {
    const mask = CHALA.sheet("recordSheet", `<div class="sheet-title">${title}</div><div id="recMount"></div>`, { outsideClose: false });
    CHALA.mountRecorder(mask.querySelector("#recMount"),
      () => CHALA.closeSheet("recordSheet"),
      (blob) => { CHALA.closeSheet("recordSheet"); onConfirm(blob); },
      true, opts);
  };
  CHALA.openTextSheet = function (title, onConfirm, opts) {
    opts = opts || {};
    const myVoice = opts.myVoice || null;
    const uploaded = new Set(opts.uploadedScripts || []);
    const voiceHTML = myVoice && myVoice.ref ? `<div class="peer-note">
      <div class="peer-note-tip">写入文字请和你上传的语音一致</div>
      <div class="rec-preview-card">
        <div class="contrib-person">
          ${CHALA.avatarFor(myVoice.nickname || CHALA.nickname || "匿名", 38, CHALA.uid)}
          <div class="contrib-name conv-name">${CHALA.esc(myVoice.nickname || CHALA.nickname || "匿名")}</div>
        </div>
        <div class="contrib-card playable" data-audio="${CHALA.esc(myVoice.ref)}">
          <div class="audio-row">
            <div class="audio-meta">
              <button class="radar-play peer-voice-play" data-audio="${CHALA.esc(myVoice.ref)}">${CHALA.radarSVG}<span class="voice-label">1"</span></button>
            </div>
          </div>
        </div>
      </div>
    </div>` : "";
    const mask = CHALA.sheet("textSheet", `
      <div class="sheet-title">${title}</div>
      ${voiceHTML}
      <textarea class="big-input" id="txtInput" placeholder="写下哈萨克文字"></textarea>
      <div class="script-pick" id="scriptPick">
        ${CHALA.SCRIPT_TABS.map((s) => `<button type="button" data-s="${s.key}">${s.label}</button>`).join("")}
      </div>
      <div class="script-pick-tip" id="scriptTip"></div>
      <div class="dialog-actions center">
        <button class="btn" id="txtOk">确认</button>
      </div>`);
    const myVoiceBtn = mask.querySelector(".peer-voice-play");
    if (myVoiceBtn) {
      myVoiceBtn.onclick = () => CHALA.playAudio(myVoice.ref, myVoiceBtn);
      CHALA.secondsLabel(myVoice.ref, myVoiceBtn.querySelector(".voice-label"));
    }
    const input = mask.querySelector("#txtInput");
    const tip = mask.querySelector("#scriptTip");
    let selected = "";
    const updateDir = () => {
      const rtl = selected === "arabic" || (!selected && CHALA.isArabic(input.value));
      input.style.direction = rtl ? "rtl" : "ltr";
      input.style.textAlign = rtl ? "right" : "left";
    };
    mask.querySelectorAll("#scriptPick button").forEach((btn) => {
      btn.onclick = () => {
        mask.querySelectorAll("#scriptPick button").forEach((b) => b.classList.remove("on"));
        btn.classList.add("on");
        selected = btn.dataset.s;
        tip.textContent = uploaded.has(selected)
          ? "这是你传过的文字类型，若选择，则覆盖此前同类型内容" : "";
        updateDir();
      };
    });
    input.oninput = updateDir;
    mask.querySelector("#txtOk").onclick = () => {
      const v = input.value.trim();
      if (!v) { CHALA.toast("内容不能为空"); return; }
      if (!selected) { CHALA.toast("请选择文字类型"); return; }
      const detected = CHALA.scriptOf(v);
      if (detected && detected !== selected) { CHALA.toast("文字内容与所选类型不符，请重新选择"); return; }
      CHALA.closeSheet("textSheet");
      onConfirm(v, selected);
    };
  };

  // ---------- 求助弹窗（来求助） ----------
  CHALA.openAskSheet = function () {
    const mask = CHALA.sheet("askCreateSheet", `
      <div class="sheet-title">我想学一个词，来求助</div>
      <div class="seg" id="askSeg"><button data-t="entry" class="active">词语</button><button data-t="dialogue">句子</button></div>
      <div class="field"><label>中文</label><input id="askZH" placeholder="写下你想学的词或句子"></div>
      <div class="field"><label>场景</label><select id="askScene"><option value="0">未分类</option></select></div>
      <div class="dialog-actions">
        <button class="btn gray" id="askCancel">取消</button>
        <button class="btn" id="askOk">发布求助</button>
      </div>`);
    let type = "entry";
    mask.querySelectorAll("#askSeg button").forEach((b) => {
      b.onclick = () => {
        mask.querySelectorAll("#askSeg button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        type = b.dataset.t;
      };
    });
    CHALA.get("/api/scenes").then((scenes) => {
      scenes.forEach((s) => {
        const o = document.createElement("option");
        o.value = s.id; o.textContent = s.name;
        mask.querySelector("#askScene").appendChild(o);
      });
    });
    mask.querySelector("#askCancel").onclick = () => CHALA.closeSheet("askCreateSheet");
    mask.querySelector("#askOk").onclick = async () => {
      const zh = mask.querySelector("#askZH").value.trim();
      if (!zh) { CHALA.toast("先写中文"); return; }
      const base = { scene_id: mask.querySelector("#askScene").value,
        uid: CHALA.uid, nickname: CHALA.nickname, region: CHALA.region, reward_kind: "ask" };
      try {
        let newId;
        if (type === "entry") newId = (await CHALA.postForm("/api/entries", { ...base, zh_text: zh })).id;
        else newId = (await CHALA.postForm("/api/dialogues", { ...base, zh_lines: JSON.stringify([zh]), zh_title: zh })).id;
        CHALA.closeSheet("askCreateSheet");
        await CHALA.loadCoins();
        const detail = (type === "entry" ? "entry.html?id=" : "dialogue.html?id=") + newId;
        CHALA.showThanksSheet("askThanksSheet", () => { location.href = detail; }, { amount: 1 });
      } catch (e) { CHALA.toast("发布失败：" + e.message); }
    };
  };

  // ---------- 登录 ----------
  CHALA.loginDraft = function () {
    let d = {};
    try { d = JSON.parse(sessionStorage.getItem("chalaLoginDraft") || "{}") || {}; } catch (_) {}
    try {
      const q = new URLSearchParams(location.search);
      ["phone", "code", "invite"].forEach((k) => { if (q.has(k)) d[k] = q.get(k) || ""; });
      if (q.get("agree") === "1") d.agree = true;
    } catch (_) {}
    return d;
  };
  CHALA.saveLoginDraft = function (d) {
    const s = JSON.stringify(d || {});
    try { sessionStorage.setItem("chalaLoginDraft", s); } catch (_) {}
    try { localStorage.setItem("chalaLoginDraft", s); } catch (_) {}
  };
  CHALA.clearLoginDraft = function () {
    try { sessionStorage.removeItem("chalaLoginDraft"); } catch (_) {}
    try { localStorage.removeItem("chalaLoginDraft"); } catch (_) {}
  };
  CHALA.openLogin = function () {
    const oldMask = document.getElementById("loginMask");
    if (oldMask) { oldMask.classList.add("show"); return oldMask; }
    const mask = document.createElement("div");
    mask.className = "dialog-mask login-mask";
    mask.id = "loginMask";
    mask.innerHTML = `<div class="dialog-box">
      <div class="dialog-title">登录 chalaKZ</div>
      <div class="field"><label>手机号</label>
        <div class="login-phone-row"><input id="lgPhone" placeholder="11 位手机号" inputmode="numeric" maxlength="11"><button class="btn code-btn" id="lgSend">发送验证码</button></div>
      </div>
      <div class="field"><label>验证码</label><input id="lgCode" placeholder="5 分钟内有效" inputmode="numeric" maxlength="6"></div>
      <div class="field"><label>邀请码</label><input id="lgInvite" placeholder="首次注册时填写"></div>
      <label class="login-agree"><input type="checkbox" id="lgAgree"><span>我已阅读并同意 <a href="agreement.html?from=login">《用户协议》</a>、<a href="agreement.html?from=login">《隐私政策》</a> 及 <a href="agreement.html?from=login">《数据与内容授权条款》</a></span></label>
      <div class="dialog-actions">
        <button class="btn gray" id="lgCancel">取消</button>
        <button class="btn" id="lgOk">登录 / 注册</button>
      </div></div>`;
    document.body.appendChild(mask);
    mask.classList.add("show");
    const phoneEl = mask.querySelector("#lgPhone");
    const codeEl = mask.querySelector("#lgCode");
    const inviteEl = mask.querySelector("#lgInvite");
    const agreeEl = mask.querySelector("#lgAgree");
    const sendBtn = mask.querySelector("#lgSend");
    const okBtn = mask.querySelector("#lgOk");
    const draft = CHALA.loginDraft();
    phoneEl.value = draft.phone || "";
    codeEl.value = draft.code || "";
    inviteEl.value = draft.invite || "";
    agreeEl.checked = !!draft.agree;
    [phoneEl, codeEl, inviteEl].forEach((el) => {
      el.oninput = () => CHALA.saveLoginDraft({
        phone: phoneEl.value, code: codeEl.value,
        invite: inviteEl.value, agree: agreeEl.checked,
      });
    });
    agreeEl.onchange = () => CHALA.saveLoginDraft({
      phone: phoneEl.value, code: codeEl.value,
      invite: inviteEl.value, agree: agreeEl.checked,
    });
    const phoneOk = () => /^\d{11}$/.test(phoneEl.value.trim());
    mask.querySelector("#lgCancel").onclick = () => mask.remove();
    mask.querySelectorAll('a[href^="agreement.html"]').forEach((a) => {
      a.onclick = () => CHALA.saveLoginDraft({
        phone: phoneEl.value, code: codeEl.value,
        invite: inviteEl.value, agree: agreeEl.checked,
      });
    });
    let countdown = null;
    sendBtn.onclick = async () => {
      if (!agreeEl.checked) { CHALA.toast("请先阅读并同意协议"); return; }
      if (!phoneOk()) { CHALA.toast("请输入 11 位手机号"); return; }
      sendBtn.disabled = true;
      sendBtn.textContent = "发送中…";
      try {
        const smsRes = await CHALA.postForm("/api/sms/send", { phone: phoneEl.value.trim() });
        if (smsRes && smsRes.testCode) CHALA.toast("测试验证码：" + smsRes.testCode, 6000);
        else CHALA.toast("验证码已发送");
        let left = 60;
        sendBtn.textContent = left + "s 后重发";
        countdown = setInterval(() => {
          left--;
          if (left <= 0) { clearInterval(countdown); sendBtn.disabled = false; sendBtn.textContent = "重新发送"; }
          else sendBtn.textContent = left + "s 后重发";
        }, 1000);
      } catch (e) {
        sendBtn.disabled = false;
        sendBtn.textContent = "发送验证码";
        CHALA.toast("发送失败：" + e.message);
      }
    };
    okBtn.onclick = async () => {
      if (!agreeEl.checked) { CHALA.toast("请先阅读并同意协议"); return; }
      const invite = inviteEl.value.trim();
      const xy = /^[XY]/i.test(invite);
      const code = codeEl.value.trim();
      if (xy) {
        if (!invite) { CHALA.toast("请输入邀请码"); return; }
      } else {
        if (!phoneOk()) { CHALA.toast("请输入 11 位手机号"); return; }
        if (!code) { CHALA.toast("请输入验证码"); return; }
      }
      okBtn.disabled = true;
      okBtn.textContent = "登录中…";
      try {
        const r = xy
          ? await CHALA.postForm("/api/xy/login", { code: invite })
          : await CHALA.postForm("/api/sms/verify", {
              phone: phoneEl.value.trim(), code: code, uid: CHALA.uid, invite: invite,
            });
        CHALA.uid = r.uid;
        localStorage.setItem("chala_uid", r.uid);
        localStorage.setItem("chala_logged", "1");
        localStorage.setItem("chala_phone", r.phone);
        if (r.nickname) { CHALA.nickname = r.nickname; localStorage.setItem("chala_nickname", r.nickname); }
        if (r.region) { CHALA.region = r.region; localStorage.setItem("chala_region", r.region); }
        // 账号头像为准：有则覆盖本地随机头像，无则把本地头像上行
        if (r.avatar) localStorage.setItem("chala_avatar", r.avatar);
        else CHALA.syncAvatar(CHALA.avatarData());
        CHALA.clearLoginDraft();
        CHALA.toast("登录成功");
        location.reload();
      } catch (e) {
        okBtn.disabled = false;
        okBtn.textContent = "登录 / 注册";
        CHALA.toast("登录失败：" + e.message);
      }
    };
    mask.onclick = (e) => { if (e.target === mask) { if (countdown) clearInterval(countdown); mask.remove(); } };
  };
  CHALA.initLoginGuard = function () {
    if (CHALA.loggedIn() && !window._sessionChecked) {
      window._sessionChecked = true;
      CHALA.get("/api/session").then((s) => {
        if (s && s.loggedIn === false) CHALA.markSessionStale();
      }).catch(() => {});
    }
    if (CHALA.qs("from") === "login" && !CHALA.loggedIn()) {
      CHALA.saveLoginDraft(CHALA.loginDraft());
      try { history.replaceState({}, "", location.pathname); } catch (_) {}
      setTimeout(() => CHALA.openLogin(), 120);
    }
    try {
      if (sessionStorage.getItem("chala_login_dropped") === "1") {
        sessionStorage.removeItem("chala_login_dropped");
        CHALA.markSessionStale();
      }
    } catch (_) {}
    if (window._loginGuardOn) return;
    window._loginGuardOn = true;
    document.addEventListener("click", (e) => {
      if (CHALA.loggedIn()) return;
      const t = e.target;
      if (t.closest(".login-mask, .login-btn, .mask, .dialog-mask")) return;
      if (t.closest("[data-alphabet-soon]")) return; // 敬请期待提示，不拦登录
      if (t.closest("#gearBtn")) return; // 设置入口（退出/注销）未登录也可用
      if (t.closest(".tabbar a")) return; // 仅社区/贡献者可点
      e.preventDefault(); e.stopPropagation();
      CHALA.openLogin();
    }, true);
  };

  // ---------- 投票 / 举报 ----------
  const THUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M7 10v10H4V10h3z"/><path d="M7 10l4-7c1.2 0 2 .9 2 2l-1 5h6c1.4 0 2.4 1.3 2 2.7l-2 7.3H7"/></svg>';
  const WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.2 20.5h19.6L12 3z"/><path d="M12 9.5v5M12 17.3h.01"/></svg>';
  const BROKEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5 4.6 13a4.9 4.9 0 0 1 0-7 5 5 0 0 1 7 0l.4.4.4-.4a5 5 0 0 1 7 0 4.9 4.9 0 0 1 0 7L12 20.5Z"/><path d="m12.8 6.2-2.1 4.3 3 .9-2.6 4.1 1.4 2.6"/></svg>';
  const RADAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/><path class="r1" d="M10.5 8.5a5 5 0 0 1 0 7"/><path class="r2" d="M14.5 5.5a9 9 0 0 1 0 13"/></svg>';
  CHALA.thumbSVG = THUMB;
  CHALA.warnSVG = WARN;
  CHALA.brokenSVG = BROKEN;
  CHALA.radarSVG = RADAR;
  CHALA.updateContribListHeight = function () {
    const list = document.getElementById("contribList");
    if (!list) return;
    const wraps = [...list.querySelectorAll(":scope > .contrib-wrap")];
    const opened = [...list.querySelectorAll(".correction-list:not([hidden])")];
    opened.forEach((el) => el.setAttribute("hidden", ""));
    list.style.maxHeight = "none";
    // 测一条头部高度（头像+名字+地区）作为基准；无数据时用默认 87px
    let rowH = 87;
    if (wraps.length) {
      const el = wraps[0];
      const person = el.querySelector(".contrib-person");
      const top = el.getBoundingClientRect().top;
      if (person) rowH = person.getBoundingClientRect().bottom - top + 8;
    }
    // 无论 0~n 条，固定占据 4 条的空间
    const h = Math.ceil(rowH * 4);
    list.style.height = h + "px";
    list.style.maxHeight = h + "px";
    opened.forEach((el) => el.removeAttribute("hidden"));
  };
  CHALA.voteRowHTML = function (c) {
    const likeOn = c.liked_by_me ? " on-like" : "";
    return `<div class="vote-row outside">
      <button class="vote-btn${likeOn}" data-cid="${c.id}" data-kind="like">${THUMB}<span class="cnt">${c.likes}</span></button>
      <button class="vote-btn more heart-btn" data-cid="${c.id}" data-kind="more" aria-label="心碎（自己的删除 / 他人的举报）">${BROKEN}</button>
    </div>`;
  };
  CHALA.vote = async function (cid, kind, btn) {
    try {
      CHALA.track("vote", { target_type: "contribution", target_id: cid, detail: kind });
      const res = await CHALA.postForm(`/api/contributions/${cid}/vote`, { voter: CHALA.uid, kind });
      const row = btn.closest(".vote-row");
      const likeBtn = row.querySelector('[data-kind="like"]');
      if (likeBtn) {
        likeBtn.querySelector(".cnt").textContent = res.likes;
        likeBtn.classList.toggle("on-like", res.my_vote === "like");
      }
      return res;
    } catch (e) { CHALA.toast("操作失败：" + e.message); }
  };
  CHALA.openActionSheet = function (title, items) {
    const mask = CHALA.sheet("actionSheet", `
      <div class="sheet-title">${CHALA.esc(title)}</div>
      <div class="action-list">
        ${items.map((it, i) => `<button class="action-item" data-i="${i}">${CHALA.esc(it.label)}</button>`).join("")}
        <button class="action-item cancel" data-cancel>取消</button>
      </div>`);
    mask.querySelectorAll(".action-item[data-i]").forEach((b) => {
      b.onclick = () => {
        CHALA.closeSheet("actionSheet");
        const it = items[Number(b.dataset.i)];
        if (it && it.onClick) it.onClick();
      };
    });
    mask.querySelector("[data-cancel]").onclick = () => CHALA.closeSheet("actionSheet");
    return mask;
  };
  const REPORT_CATS = [
    ["spam", "水贴/乱答"], ["pronounce", "发音不标准"],
    ["political", "涉政/分裂"], ["abuse", "广告/辱骂"],
  ];
  CHALA.openReportDialog = function (targetType, targetId) {
    // 兼容旧调用：只传 cid 时视为 contribution
    if (targetId === undefined) { targetId = targetType; targetType = "contribution"; }
    const mask = CHALA.sheet("reportDialog", `
      <div class="sheet-title">举报这条内容</div>
      <div class="report-cats">
        ${REPORT_CATS.map(([k, label]) => `<button type="button" class="report-cat" data-cat="${k}">${label}</button>`).join("")}
      </div>
      <textarea class="big-input" id="reportText" placeholder="补充说明（选填）"></textarea>
      <input type="file" id="reportImage" accept="image/*" class="rec-file" style="width:100%;margin-top:10px">
      <div class="dialog-actions center">
        <button class="btn" id="reportOk">提交举报</button>
      </div>`);
    let cat = "";
    mask.querySelectorAll(".report-cat").forEach((b) => {
      b.onclick = () => {
        cat = b.dataset.cat;
        mask.querySelectorAll(".report-cat").forEach((x) => x.classList.toggle("on", x === b));
      };
    });
    mask.querySelector("#reportOk").onclick = async () => {
      if (!cat) { CHALA.toast("请先选择举报原因"); return; }
      const reason = (mask.querySelector("#reportText").value || "").trim();
      const file = mask.querySelector("#reportImage").files[0];
      const base = { reason, category: cat, uid: CHALA.uid, nickname: CHALA.nickname };
      try {
        if (targetType === "contribution") {
          await CHALA.postFile(`/api/contributions/${targetId}/report`, base, "image", file || null);
        } else if (targetType === "comment") {
          await CHALA.postFile(`/api/comments/${targetId}/report`, base, "image", file || null);
        } else {
          await CHALA.postFile("/api/content/report",
            { ...base, target_type: targetType, target_id: targetId }, "image", file || null);
        }
        CHALA.closeSheet("reportDialog");
        CHALA.toast("已提交审核");
        setTimeout(() => {
          // 举报帖子后可能已返回主界面，直接回首页；其余刷新详情页
          if (targetType === "entry" || targetType === "dialogue") location.href = "index.html";
          else location.reload();
        }, 600);
      } catch (e) { CHALA.toast("提交失败：" + e.message); }
    };
    return mask;
  };
  CHALA.bindVotes = function (root, opts) {
    (root || document).querySelectorAll(".vote-btn[data-kind='like']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await CHALA.vote(btn.dataset.cid, "like", btn);
      });
    });
    (root || document).querySelectorAll(".vote-btn[data-kind='more']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = btn.dataset.cid;
        const item = btn.closest(".contrib-item");
        const mine = item && item.dataset.mine === "1";
        const onDelete = opts && opts.onDelete;
        if (mine && onDelete) {
          onDelete(cid);
        } else {
          CHALA.openReportDialog("contribution", cid);
        }
      });
    });
  };

  // ---------- 用户数据（收藏/签到：服务端权威，localStorage 仅离线缓存） ----------
  const FAV_KEY = () => "chala_favs_" + CHALA.uid;
  CHALA._favCache = [];
  CHALA._checkinCache = { ok: true, month: [], days: [], points: 0 };
  const localFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY()) || "[]"); } catch (e) { return []; } };
  const localDays = () => {
    const key = `chala_checkin_${CHALA.uid}_${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) { return []; }
  };
  const postForm = (url, fields) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  }).then((r) => (r.ok ? r.json() : null));

  CHALA.loadUserData = async function () {
    if (!CHALA.uid) return;
    try {
      const q = "uid=" + encodeURIComponent(CHALA.uid);
      const [fr, cr] = await Promise.all([
        fetch("/api/favorites?" + q).then((r) => r.json()),
        fetch("/api/checkins?" + q).then((r) => r.json()),
      ]);
      CHALA._favCache = fr.list || [];
      CHALA._checkinCache = cr;
      // 把旧版 localStorage 数据补迁到服务端（幂等）
      const fkeys = new Set(CHALA._favCache.map((f) => f.key));
      let dirty = false;
      for (const f of localFavs()) {
        const key = typeof f === "string" ? f : f.key;
        const label = typeof f === "string" ? "已收藏的内容" : (f.label || "已收藏的内容");
        if (key && !fkeys.has(key)) {
          await postForm("/api/favorites/add", { uid: CHALA.uid, key, label });
          fkeys.add(key); dirty = true;
        }
      }
      const dset = new Set(cr.days || []);
      const prefix = new Date().getFullYear() + "-" + String(new Date().getMonth() + 1).padStart(2, "0") + "-";
      for (const d of localDays()) {
        const day = prefix + String(d).padStart(2, "0");
        if (!dset.has(day)) {
          await postForm("/api/checkins", { uid: CHALA.uid, day });
          dset.add(day); dirty = true;
        }
      }
      if (dirty) {
        const [fr2, cr2] = await Promise.all([
          fetch("/api/favorites?" + q).then((r) => r.json()),
          fetch("/api/checkins?" + q).then((r) => r.json()),
        ]);
        CHALA._favCache = fr2.list || [];
        CHALA._checkinCache = cr2;
      }
      localStorage.setItem(FAV_KEY(), JSON.stringify(CHALA._favCache));
      window.dispatchEvent(new CustomEvent("chala:userdata"));
    } catch (e) {}
  };

  // ---------- 金币：余额只从服务端读，本地只做展示缓存 ----------
  CHALA._coinCache = { coins: 0, level: 1, gaugeMax: 30, freeUsed: 0, freeLimit: 3,
                       milestonesClaimed: [], policies: {}, ledger: [] };
  CHALA.coins = () => CHALA._coinCache.coins || 0;
  CHALA.setCoins = function (n) {
    if (typeof n !== "number" || !isFinite(n)) return;
    const prev = CHALA._coinCache.coins;
    CHALA._coinCache.coins = n;
    CHALA.paintGauge();
    if (prev !== n) window.dispatchEvent(new CustomEvent("chala:coins", { detail: { coins: n, prev } }));
  };
  CHALA.loadCoins = async function () {
    if (!CHALA.uid) return;
    try {
      const d = await CHALA.get(`/api/coins?uid=${encodeURIComponent(CHALA.uid)}`);
      if (d && typeof d.coins === "number") {
        CHALA._coinCache = d;
        CHALA.paintGauge();
        window.dispatchEvent(new CustomEvent("chala:coins", { detail: { coins: d.coins } }));
      }
    } catch (e) {}
  };
  CHALA.paintGauge = function () {
    const txt = document.getElementById("coinGaugeText");
    if (txt) txt.textContent = "剩余" + CHALA.coins() + "金币";
    const bar = document.getElementById("coinGaugeFill");
    if (!bar) return;
    const max = Math.max(1, Number(CHALA._coinCache.gaugeMax) || 30);
    const pct = Math.max(0, Math.min(100, CHALA.coins() / max * 100));
    bar.style.width = pct + "%";
    const coin = document.getElementById("cgCoin");
    if (coin) {
      const trackWidth = bar.parentElement.getBoundingClientRect().width;
      if (trackWidth > 0) {
        const half = coin.getBoundingClientRect().width / 2 || 8.5;
        const x = Math.max(half, Math.min(trackWidth - half, trackWidth * pct / 100));
        coin.style.left = x + "px";
      } else {
        coin.style.left = pct + "%";
      }
    }
  };
  CHALA.openCoinGuide = function (back) {
    location.href = "coin-guide.html" + (back ? "?back=" + encodeURIComponent(back) : "");
  };

  CHALA.isFav = (kind, id) => CHALA._favCache.some((f) => f.key === kind + ":" + id);
  CHALA.toggleFav = async function (kind, id, label) {
    const key = kind + ":" + id;
    const d = await postForm("/api/favorites/toggle", {
      uid: CHALA.uid, key, label: label || "已收藏的内容",
    });
    if (d) {
      CHALA._favCache = d.list || [];
      localStorage.setItem(FAV_KEY(), JSON.stringify(CHALA._favCache));
    }
    CHALA.track(d && d.on ? "fav_add" : "fav_remove", { target_type: kind, target_id: id });
    return !!(d && d.on);
  };

  // ---------- tabbar（社区 / 贡献者 / 中间加号扇出） ----------
  const TAB_ICONS = {
    study: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 3H17a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-6l-5 3v-3h-1a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z"/></svg>',
    board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 21h8M12 17v4M6 3h12v6a6 6 0 0 1-12 0z"/><path d="M18 5h3a3 3 0 0 1-3 4M6 5H3a3 3 0 0 0 3 4"/></svg>',
  };
  CHALA.renderTabbar = function (active) {
    const bar = document.createElement("nav");
    bar.className = "tabbar";
    const items = [
      { key: "study", text: "社区", href: "index.html" },
      { key: "board", text: "贡献者", href: "board.html" },
    ];
    const side = (it) => `<a href="${it.href}" class="${it.key === active ? "active" : ""}">
      ${TAB_ICONS[it.key]}<span>${it.text}</span></a>`;
    bar.innerHTML = side(items[0]) + `
      <div class="tab-add" id="tabAddWrap">
        <button class="tab-add-btn" id="tabAdd">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        </button>
        <div class="radial-menu" id="fanMenu">
          <button class="menu-item left" data-go="create.html?type=know&reward=know"><span class="mi-top">我知道一个词</span><br><span class="mi-sub">来补充</span><span class="mi-coin">${CHALA.coinSVG({ mini: true })}+6</span></button>
          <button class="menu-item right" data-action="ask"><span class="mi-top">我想学一个词</span><br><span class="mi-sub">来求助</span><span class="mi-coin">${CHALA.coinSVG({ mini: true })}+1</span></button>
        </div>
      </div>` + side(items[1]);
    document.body.appendChild(bar);
    const mask = document.createElement("div");
    mask.className = "tab-mask"; mask.id = "tabMask";
    document.body.appendChild(mask);
    const addBtn = bar.querySelector("#tabAdd");
    const fan = bar.querySelector("#fanMenu");
    const closeMenu = () => {
      fan.classList.remove("show"); mask.classList.remove("show"); addBtn.classList.remove("open");
    };
    addBtn.onclick = (e) => {
      e.stopPropagation();
      if (fan.classList.contains("show")) { closeMenu(); return; }
      fan.classList.add("show"); mask.classList.add("show");
    };
    mask.onclick = (e) => { e.preventDefault(); e.stopPropagation(); closeMenu(); };
    bar.addEventListener("click", (e) => {
      if (!fan.classList.contains("show")) return;
      if (e.target.closest("#tabAdd") || e.target.closest(".menu-item")) return;
      e.preventDefault(); e.stopPropagation(); closeMenu();
    }, true);
    fan.querySelectorAll(".menu-item").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        if (b.dataset.action === "ask") { closeMenu(); CHALA.openAskSheet(); }
        else location.href = b.dataset.go;
      };
    });
    document.addEventListener("click", (e) => {
      if (!bar.contains(e.target) && e.target !== mask) closeMenu();
    });
  };

  // ---------- header ----------
  CHALA.notifyKey = () => "chala_notify_read_" + CHALA.uid;
  CHALA.hasUnread = () => localStorage.getItem(CHALA.notifyKey()) !== "1";
  CHALA.markNotifyRead = () => localStorage.setItem(CHALA.notifyKey(), "1");

  CHALA.renderHeader = function (back, homeAvatar, withCheckin, backHref) {
    const logged = CHALA.loggedIn();
    let left;
    if (!logged) left = `<button class="login-btn" id="loginBtn">登录</button>`;
    else if (back) left = `<a class="back-btn" href="${backHref || "index.html"}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4 7 12l8 8"/></svg></a>`;
    else if (homeAvatar) left = `<a class="me-avatar${CHALA.avatarData() ? " has-avatar" : ""}" href="me.html" title="我的">
      ${CHALA.myAvatarHTML(36)}${CHALA.hasUnread() ? '<i class="red-dot"></i>' : ""}</a>`;
    else left = "";
    const checkin = withCheckin && logged ? `<button class="checkin-btn" id="checkinBtn">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg>
      <span>签到</span></button>` : "";
    document.getElementById("header").innerHTML = `
      <div class="header-left">${left}${checkin}</div>
      <div class="header-right">
        <a class="brand" href="index.html"><span class="brand-name">chala</span><span class="keycap">KZ</span></a>
      </div>
      <div class="coin-gauge" id="coinGauge">
        <div class="cg-track">
          <div class="cg-fill" id="coinGaugeFill"></div>
          <div class="cg-coin" id="cgCoin">${CHALA.coinSVG({ gauge: true })}</div>
        </div>
      </div>
      <div class="coin-remain" id="coinGaugeText">剩余${CHALA.coins()}金币</div>`;
    CHALA.paintGauge();
    if (withCheckin && logged) document.getElementById("checkinBtn").onclick = CHALA.openCheckin;
    if (!logged) document.getElementById("loginBtn").onclick = CHALA.openLogin;
  };

  CHALA.openAvatarSheet = function (onPick) {
    const current = CHALA.avatarData();
    const mask = CHALA.sheet("avatarSheet", `
      <div class="sheet-title">选择头像</div>
      <div class="avatar-grid">${CHALA.avatarList().map((src) => `
        <button class="avatar-opt${src === current ? " on" : ""}" data-src="${src}">
          <img src="${CHALA.avatarURL(src)}" alt="头像">
        </button>`).join("")}</div>
      <p class="avatar-credit">头像插画基于 <a href="https://www.dicebear.com/styles/adventurer" target="_blank" rel="noopener">Adventurer</a> by Lisa Wischofsky 与 <a href="https://www.dicebear.com/styles/fun-emoji" target="_blank" rel="noopener">Fun Emoji</a> by Davis Uche，经 <a href="https://www.dicebear.com/" target="_blank" rel="noopener">DiceBear</a> 改编，采用 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> 授权。</p>`);
    mask.querySelectorAll(".avatar-opt").forEach((b) => {
      b.onclick = () => {
        localStorage.setItem("chala_avatar", b.dataset.src);
        CHALA.syncAvatar(b.dataset.src);
        mask.querySelectorAll(".avatar-opt").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        CHALA.closeSheet("avatarSheet");
        if (onPick) onPick();
      };
    });
  };

  CHALA.myAvatarHTML = function (size) {
    const img = CHALA.avatarData();
    if (img) return `<img src="${CHALA.avatarURL(img)}" style="width:${size}px;height:${size}px;display:block">`;
    return CHALA.esc(String(CHALA.nickname || "匿").charAt(0));
  };
  CHALA.displayRegion = function (r) {
    const s = String(r || "").trim();
    return (!s || s === "其他") ? "新疆" : s;
  };
  CHALA.REGION_OK = ["阿勒泰", "塔城", "伊犁", "乌鲁木齐", "克拉玛依", "昌吉", "吐鲁番", "哈密",
    "喀什", "石河子", "博尔塔拉", "和田", "阿克苏", "克州", "巴州"];
  CHALA.shortRegion = function (r) {
    const s = String(r || "").trim();
    if (!s || s === "其他") return "新疆";
    const m = s.match(/^(?:新疆|内蒙古|广西|西藏|宁夏|香港|澳门)(?:维吾尔自治区|壮族自治区|回族自治区|特别行政区)?[·\s]*(.+)$/);
    if (m && m[1]) {
      const tail = m[1].trim();
      // 只认合法地名；历史脏数据里“新疆·抓饭君”这类昵称不再外显
      if (CHALA.REGION_OK.indexOf(tail) >= 0) return tail;
      return s.indexOf("·") >= 0 ? "新疆" : s;
    }
    return s;
  };

  // ---------- 签到（服务端） ----------
  CHALA.checkinKey = () => `chala_checkin_${CHALA.uid}_${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  CHALA.checkinDays = () => CHALA._checkinCache.days || [];
  CHALA.checkinMonthDays = () => CHALA._checkinCache.month || [];
  CHALA.checkinPoints = () => CHALA._checkinCache.points || 0;
  CHALA.openCheckin = function () {
    const now = new Date();
    const year = now.getFullYear(), month = now.getMonth() + 1;
    const total = new Date(year, month, 0).getDate();
    const today = now.getDate();
    const firstDay = new Date(year, month - 1, 1).getDay();
    const render = () => {
      const days = CHALA.checkinDays();
      const monthDays = CHALA.checkinMonthDays();
      const points = CHALA.checkinPoints();
      const pct = Math.round(days.length / total * 100);
      const cells = Array.from({ length: firstDay }, () => "<div></div>").join("") +
        Array.from({ length: total }, (_, i) => {
          const day = i + 1;
          return `<div class="cal-day${monthDays.includes(day) ? " on" : ""}${day === today ? " today" : ""}">${day}</div>`;
        }).join("");
      const claimed = CHALA._coinCache.milestonesClaimed || [];
      const milestones = [7, 14, 21, 30].map((n) => {
        const reached = days.length >= n;
        const got = claimed.indexOf(n) >= 0;
        return `<button class="ci-node${reached ? " reached" : ""}${got ? " got" : ""}" data-day="${n}"
          style="left:${n / 30 * 100}%">
          <span class="ci-node-coin">${CHALA.coinSVG({ glow: false })}</span>
          <span class="ci-node-label">${n}天</span></button>`;
      }).join("");
      const mask = CHALA.sheet("checkinSheet", `
        <button class="ci-guide" id="ciGuide">如何获取金币？</button>
        <div class="sheet-title">每日签到 · ${month}月</div>
        <div class="ci-stat">已累计签到 <b>${days.length}</b> 天</div>
        <div class="ci-milestone-track">
          <div class="ci-bar"><div class="ci-bar-fill" style="width:${pct}%"></div></div>
          ${milestones}
        </div>
        <div class="ci-week"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
        <div class="ci-grid">${cells}</div>
        <button class="btn block" id="ciDo" ${monthDays.includes(today) ? "disabled" : ""}>
          ${monthDays.includes(today) ? "今日已签到 ✓" : "签到 +1 金币"}</button>`);
      mask.querySelector("#ciGuide").onclick = () => CHALA.openCoinGuide("checkin");
      mask.querySelectorAll(".ci-node").forEach((node) => {
        node.onclick = async () => {
          const n = Number(node.dataset.day);
          const amount = (CHALA._coinCache.policies || {})["signin_" + n] || 0;
          if (days.length < n) { CHALA.toast(`累计签到${n}天送${amount}金币`); return; }
          if ((CHALA._coinCache.milestonesClaimed || []).indexOf(n) >= 0) {
            CHALA.toast("该奖励已领取"); return;
          }
          try {
            const res = await CHALA.postForm("/api/coins/milestone", { days: n });
            CHALA._coinCache.milestonesClaimed = res.milestonesClaimed || [];
            CHALA.setCoins(res.coins);
            CHALA.showThanksSheet("coinMilestoneSheet", null,
              { title: `恭喜获得${res.amount}金币`, amount: res.amount });
            render();
          } catch (e) { CHALA.toast(e.message || "领取失败"); }
        };
      });
      const btn = mask.querySelector("#ciDo");
      if (btn) btn.onclick = async () => {
        btn.disabled = true;
        const day = `${year}-${String(month).padStart(2, "0")}-${String(today).padStart(2, "0")}`;
        const d = await postForm("/api/checkins", { uid: CHALA.uid, day });
        if (d) {
          CHALA._checkinCache = d;
          CHALA.toast("签到成功，+1 金币");
        } else {
          btn.disabled = false;
          CHALA.toast("签到失败，请重试");
        }
        render();
      };
    };
    CHALA.loadCoins().then(render);
  };

  // ---------- 长文本折叠 ----------
  CHALA.clampTitles = function (root) {
    (root || document).querySelectorAll(".clamp2, .clamp3").forEach((el) => {
      if (el.dataset.clampReady) return;
      el.dataset.clampReady = "1";
      if (el.scrollHeight <= el.clientHeight + 2) return;
      const btn = document.createElement("button");
      btn.className = "expand-btn";
      btn.textContent = "展开";
      btn.onclick = () => {
        const expanded = el.classList.toggle("expanded");
        btn.textContent = expanded ? "收起" : "展开";
      };
      el.after(btn);
    });
  };

  // ---------- 音频时长标签：把语音条标签替换为录音秒数（正整数） ----------
  const AUDIO_SEC_KEY = "chala_audio_seconds";
  CHALA.audioSecondsCache = (() => {
    try { return JSON.parse(localStorage.getItem(AUDIO_SEC_KEY) || "{}"); }
    catch (_) { return {}; }
  })();
  const saveAudioSecCache = () => {
    try { localStorage.setItem(AUDIO_SEC_KEY, JSON.stringify(CHALA.audioSecondsCache)); }
    catch (_) {}
  };
  CHALA.secondsLabel = async function (ref, labelEl) {
    if (!labelEl || !ref) return;
    const key = String(ref);
    const isBlob = key.indexOf("blob:") === 0;
    const setText = (n) => { labelEl.textContent = Math.max(1, Math.ceil(n)) + '"'; };
    if (!isBlob && CHALA.audioSecondsCache[key] != null) { setText(CHALA.audioSecondsCache[key]); return Number(CHALA.audioSecondsCache[key]); }
    try {
      let src = key, revoke = false;
      if (!isBlob) {
        // 时长用免鉴权接口直接取流，浏览器原生解析；无需登录/签名
        const dr = await fetch("/api/audio/duration?ref=" + encodeURIComponent(key));
        if (!dr.ok) return;
        src = URL.createObjectURL(await dr.blob());
        revoke = true;
      }
      const sec = await new Promise((resolve) => {
        const a = new Audio();
        let done = false, timer = null;
        const finish = (v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (revoke) URL.revokeObjectURL(src);
          resolve(v);
        };
        timer = setTimeout(() => finish(1), 5000);
        a.preload = "metadata";
        a.onloadedmetadata = () => finish(a.duration && isFinite(a.duration) ? a.duration : 1);
        a.onerror = () => finish(1);
        a.src = src;
      });
      const n = Math.max(1, Math.ceil(sec));
      if (!isBlob) { CHALA.audioSecondsCache[key] = n; saveAudioSecCache(); }
      setText(n);
      return sec;
    } catch (_) { return 0; }
  };

  // 登录态失效：真的退出到登录入口，不留「有头像但听不了」的假登录态
  CHALA.dropLogin = async function () {
    try { await CHALA.postForm("/api/logout", {}); } catch (_) {}
    CHALA.clearDayCache();
    try { document.cookie = "chala_sid=; Max-Age=0; path=/"; } catch (_) {}
    localStorage.removeItem("chala_logged");
    localStorage.removeItem("chala_phone");
    try {
      sessionStorage.removeItem("chala_index_tabs");
      sessionStorage.removeItem("chala_login_dropped");
    } catch (_) {}
    location.href = "index.html?from=login";
  };

  // ---------- 音频播放：只传文件引用，真实播放地址走短时效签名 ----------
  CHALA.audioTicketCache = {};
  CHALA.audioTicket = async function (ref, silent, retried) {
    const cached = CHALA.audioTicketCache[ref];
    if (cached && cached.exp > Date.now() + 5000) return cached;
    const makeBody = () => new URLSearchParams({ ref: String(ref || "") });
    let r = await fetch("/api/audio/url", { method: "POST", body: makeBody() });
    if (r.status === 401 && !retried) {
      CHALA.markSessionStale();
      // URLSearchParams 被 fetch 消费后不可复用，必须重建，否则重试发空 body 必失败
      r = await fetch("/api/audio/url", { method: "POST", body: makeBody() });
    }
    if (r.status === 401) {
      CHALA.markSessionStale();
      if (!silent) CHALA.toast("登录已过期，请重新登录");
      throw new Error("登录已过期，请重新登录");
    }
    if (!r.ok) {
      let msg = "播放失败";
      try { msg = (await r.json()).detail || msg; } catch (_) {}
      const locked = /解锁/.test(msg);
      const err = new Error(msg);
      err.locked = locked;
      if (!silent || !locked) CHALA.toast(msg);
      throw err;
    }
    const d = await r.json();
    d._expMs = Date.now() + Math.max(1, d.expiresIn || 60) * 1000;
    CHALA.audioTicketCache[ref] = d;
    return d;
  };
  CHALA._clearPlaying = function () {
    document.querySelectorAll(".radar-play.playing, .listen-btn.playing").forEach((el) => el.classList.remove("playing"));
  };
  // 手机端（iOS Safari / 微信）自动播放策略：必须在用户点击的同步栈里让该 audio 元素播一次，
  // 否则 await 拿完票据后再 play() 会被拒绝，弹「播放失败」。电脑/平板策略宽松所以没事。
  CHALA._SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
  CHALA._unlockPlayback = function (player) {
    if (player.dataset.chalaUnlocked === "1") return;
    try {
      player.muted = true;
      player.src = CHALA._SILENT_WAV;
      const p = player.play();
      if (p && p.catch) p.catch(() => {});
      player.dataset.chalaUnlocked = "1";
    } catch (_) {}
  };
  CHALA.playAudio = async function (ref, btn, opts) {
    opts = opts || {};
    let player = window._chalaAudio || (window._chalaAudio = new Audio());
    player.loop = false;
    if (!player.paused && player.dataset.chalaRef === String(ref)) {
      player.pause();
      CHALA._clearPlaying();
      return;
    }
    // 必须在第一个 await 之前同步调用，保住「用户点击」上下文
    CHALA._unlockPlayback(player);
    const gen = (window._chalaAudioGen = (window._chalaAudioGen || 0) + 1);
    player.pause();
    try {
      const t = await CHALA.audioTicket(ref, opts.silent);
      const cid = btn && (btn.dataset.cid || (btn.closest && btn.closest("[data-cid]") || {}).dataset?.cid) || 0;
      const body = new URLSearchParams({ fid: t.fid, uid: t.uid, exp: String(t.exp), sig: t.sig, cid: String(cid) });
      const r = await fetch(t.play || "/api/audio/play", { method: "POST", body });
      if (!r.ok) {
        delete CHALA.audioTicketCache[ref];
        let msg = "播放失败";
        try { msg = (await r.json()).detail || msg; } catch (_) {}
        if (/解锁/.test(msg) && opts.onLocked) { opts.onLocked(); return; }
        CHALA.toast(msg);
        return;
      }
      const blob = await r.blob();
      if (gen !== window._chalaAudioGen) return;
      if (player._chalaBlobUrl) URL.revokeObjectURL(player._chalaBlobUrl);
      player._chalaBlobUrl = URL.createObjectURL(blob);
      CHALA._clearPlaying();
      player.dataset.chalaRef = String(ref);
      player.muted = false;
      player.src = player._chalaBlobUrl;
      player.loop = false;
      player.onended = () => CHALA._clearPlaying();
      player.onerror = () => CHALA._clearPlaying();
      // 解锁阶段的静音 play() 可能还没结束，这里用 src 切换打断它；重试一次应对手机端偶发拒绝
      player.play().catch(() => {
        const retry = player.play();
        if (retry && retry.catch) retry.catch(() => { CHALA._clearPlaying(); CHALA.toast("播放失败"); });
      });
      // 统一共同 key：unlock 与 play 都记 contribution id，便于算「解锁→播放」
      if (cid) CHALA.track("audio_play", { target_type: "contribution", target_id: cid });
      if (btn && btn.classList) btn.classList.add("playing");
    } catch (e) {
      CHALA._clearPlaying();
      if (e && e.locked && opts.onLocked) { opts.onLocked(); return; }
      CHALA.toast("播放失败：" + (e && e.message ? e.message : "请重试"));
    }
  };
  CHALA.bindPlays = function (root) {
    (root || document).querySelectorAll("[data-audio]").forEach((btn) => {
      btn.onclick = () => CHALA.playAudio(btn.dataset.audio, btn);
    });
  };

  CHALA.avatarHTML = function (name, size, uid) {
    const n = String(name || "匿").trim();
    const key = String(uid || n);
    const list = CHALA.defaultAvatarList();
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    const src = list[hash % list.length];
    return `<img class="av" src="${CHALA.avatarURL(src)}" alt="${CHALA.esc(n)}" style="width:${size}px;height:${size}px;display:block">`;
  };
  CHALA.avatarFor = function (name, size, uid) {
    if ((uid && uid === CHALA.uid || name === CHALA.nickname) && CHALA.avatarData()) {
      return `<img class="av" src="${CHALA.avatarURL(CHALA.avatarData())}" style="width:${size}px;height:${size}px;display:block">`;
    }
    return CHALA.avatarHTML(name, size, uid);
  };

  // ---------- 翻页机制（详情页用；回社区才重置） ----------
  const VISIT_KEY = "chala_visit_cycle";
  CHALA.resetVisits = () => sessionStorage.removeItem(VISIT_KEY);
  CHALA.markVisit = function (key) {
    let list = [];
    try { list = JSON.parse(sessionStorage.getItem(VISIT_KEY) || "[]"); } catch (e) {}
    if (!list.includes(key)) list.push(key);
    sessionStorage.setItem(VISIT_KEY, JSON.stringify(list));
  };
  CHALA.nextUnvisited = function (candidates) {
    let list = [];
    try { list = JSON.parse(sessionStorage.getItem(VISIT_KEY) || "[]"); } catch (e) {}
    return candidates.find((c) => !list.includes(c.key)) || null;
  };
  CHALA.bindNextHint = function (candidates) {
    if (!candidates.length) return;
    const hint = document.createElement("button");
    hint.className = "next-hint";
    hint.innerHTML = '<span>松开进入<br>下一页</span>';
    document.body.appendChild(hint);
    const go = () => {
      const next = CHALA.nextUnvisited(candidates);
      if (next) { CHALA.markVisit(next.key); location.href = next.href; }
      else CHALA.toast("没有更多内容了");
    };
    hint.onclick = go;
    let sy = 0;
    document.addEventListener("touchstart", (e) => { sy = e.touches[0].clientY; }, { passive: true });
    document.addEventListener("touchend", (e) => {
      if (sy - e.changedTouches[0].clientY > 90) go();
    }, { passive: true });
  };

  CHALA.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  };
  // 文字体系：阿拉伯字母 RTL 右对齐；西里尔/拉丁 LTR 左对齐。
  CHALA.isArabic = (s) => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(s || ""));
  CHALA.applyScriptDir = function (root) {
    (root || document).querySelectorAll(".audio-text, .card-title, .alpha-main, .big-input").forEach((el) => {
      const text = el.value != null ? el.value : (el.textContent || "");
      const rtl = CHALA.isArabic(text);
      el.style.direction = rtl ? "rtl" : "ltr";
      el.style.textAlign = rtl ? "right" : "left";
    });
  };
  // ---------- 发布前规范确认（每用户首次触发） ----------
  CHALA.PUBLIC_GUIDE_KEY = () => "chala_publish_guide_v3_" + (CHALA.uid || "anon");
  CHALA.guardPublish = function (action) {
    let agreed = false;
    try { agreed = localStorage.getItem(CHALA.PUBLIC_GUIDE_KEY()) === "1"; } catch (_) {}
    if (agreed) { action(); return; }
    if (document.getElementById("publicGuideSheet")) return;
    CHALA.sheet("publicGuideSheet", `
      <div class="sheet-title">社区发言规范</div>
      <div class="dialog-desc" style="line-height:1.7">
        欢迎来到 chala KZ 社区！为共同维护良好的学习氛围，请你在发布内容前了解：<br>
        · 请认真作答、规范发音，帮助他人真正学到哈萨克语；<br>
        · 请勿发布水贴、乱答、广告、辱骂或涉政分裂等违规内容；<br>
        · 内容若被多名用户举报，将被下架、扣除金币，情节严重者账号会被封禁；<br>
        · 你的内容会经过审核，感谢你与我们一同维护社区秩序。
      </div>
      <div class="dialog-actions center">
        <button class="btn" id="publicGuideOk">我已了解，继续</button>
      </div>`, { outsideClose: false });
    document.querySelector("#publicGuideOk").onclick = () => {
      try { localStorage.setItem(CHALA.PUBLIC_GUIDE_KEY(), "1"); } catch (_) {}
      CHALA.closeSheet("publicGuideSheet");
      setTimeout(() => action(), 0);
    };
  };

  // ---------- 文字体系：阿拉伯 / 西里尔 / 拉丁 ----------
  CHALA.SCRIPT_TABS = [
    { key: "arabic", label: "阿拉伯字母" },
    { key: "cyrillic", label: "西里尔字母" },
    { key: "latin", label: "拉丁字母" },
  ];
  CHALA.scriptOf = function (s) {
    const text = String(s || "");
    const ar = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
    const cy = /[\u0400-\u052F\u2DE0-\u2DFF\uA640-\uA69F]/.test(text);
    const la = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF\u2C60-\u2C7F\uA720-\uA7FF]/.test(text);
    const hits = [ar, cy, la].filter(Boolean);
    return hits.length === 1 ? ["arabic", "cyrillic", "latin"][[ar, cy, la].indexOf(true)] : "";
  };

  // ---------- 禁言：被多名用户举报后只可浏览、申诉 ----------
  CHALA.isMuted = () => !!(CHALA._coinCache && CHALA._coinCache.muted);

  CHALA.openAppealSheet = function () {
    if (document.getElementById("appealSheet")) return;
    const f = CHALA.sheet("appealSheet", `
      <div class="sheet-title">你被多名用户举报，请申诉</div>
      <textarea id="apText" class="big-input" placeholder="写下你的申诉理由"></textarea>
      <input type="file" id="apImage" accept="image/*" class="rec-file" style="width:100%;margin-top:10px">
      <div class="row">
        <button class="btn gray" id="apCancel">取消</button>
        <button class="btn" id="apOk">提交申诉</button>
      </div>
    `, { outsideClose: false });
    f.querySelector("#apCancel").onclick = () => CHALA.closeSheet("appealSheet");
    f.querySelector("#apOk").onclick = async () => {
      const text = f.querySelector("#apText").value.trim();
      const file = f.querySelector("#apImage").files[0];
      if (!text && !file) { CHALA.toast("请填写申诉理由或选择图片"); return; }
      try {
        await CHALA.postFile("/api/appeals",
          { uid: CHALA.uid, nickname: CHALA.nickname, reason: text }, "image", file || null);
        CHALA.closeSheet("appealSheet");
        CHALA.toast("申诉已提交，请等待管理员处理");
      } catch (e) { CHALA.toast("提交失败：" + e.message); }
    };
  };

  // 禁言用户的点击范围：
  // - 详情页：所有按钮/语音条/链接都不可点（"我的"页面除外）
  // - 社区/贡献者页：底部加号、签到、"我来录/听语音"不可点，其余可点
  CHALA.initMuteGuard = function () {
    if (window._muteGuardOn) return;
    window._muteGuardOn = true;
    const PAGE = (function () {
      const p = location.pathname.split("/").pop() || "index.html";
      if (p.indexOf("entry.html") === 0 || p.indexOf("dialogue.html") === 0) return "detail";
      if (p.indexOf("me.html") === 0) return "me";
      if (p.indexOf("board.html") === 0) return "board";
      return "community";
    })();
    if (PAGE === "me") return;
    const blocked = (t) => {
      if (PAGE === "detail") {
        // 详情页：保留返回/导航/我的入口，其余按钮和语音条全部拦截
        if (t.closest(".login-mask, #appealSheet, .toast, .tabbar a, .tab-add, #tabAdd, .tab-mask, .header-left a, .header-left .fav-btn, .back-btn, #gearBtn")) return false;
        return !!(t.closest("button, a, [data-audio], .radar-play, .vote-btn, .listen-btn, .action-list, .sheet, .contrib-card"));
      }
      // 社区/贡献者：底部加号 + 签到 + 我来录/听语音
      if (t.closest("#tabAdd, #checkinBtn, [data-ask], .ask-btn, [data-listen], .listen-btn")) return true;
      return false;
    };
    document.addEventListener("click", (e) => {
      if (!CHALA.isMuted()) return;
      if (e.target.closest("#appealSheet, .login-mask, .toast")) return;
      if (!blocked(e.target)) return;
      e.preventDefault(); e.stopPropagation();
      CHALA.openAppealSheet();
    }, true);
  };

  // 发布链路按钮首次点击先弹规范确认，确认后重放原点击
  CHALA.initPublishGuard = function () {
    if (window._publishGuardOn) return;
    window._publishGuardOn = true;
    let agreed = false;
    try { agreed = localStorage.getItem(CHALA.PUBLIC_GUIDE_KEY()) === "1"; } catch (_) {}
    if (agreed) return;
    const p = location.pathname.split("/").pop() || "index.html";
    const detail = p.indexOf("entry.html") === 0 || p.indexOf("dialogue.html") === 0;
    const community = p.indexOf("index.html") === 0 || p.indexOf("board.html") === 0;
    document.addEventListener("click", (e) => {
      if (!CHALA.loggedIn() || CHALA.isMuted()) return;
      // 已同意过规范：本拦截器彻底不再介入
      let agreedNow = false;
      try { agreedNow = localStorage.getItem(CHALA.PUBLIC_GUIDE_KEY()) === "1"; } catch (_) {}
      if (agreedNow) return;
      // 弹窗内部（含确认按钮）一律放行
      if (e.target.closest("#publicGuideSheet, .login-mask, .toast, .mask, .dialog-mask")) return;
      // 刚点过"我已了解"的重放期：全部放行，避免重复拦截/无限循环
      if (window._replayUntil && Date.now() < window._replayUntil) return;
      let hit = null;
      if (community) {
        hit = e.target.closest("#tabAdd, .menu-item, [data-ask], .ask-btn, [data-listen], .listen-btn");
      } else if (detail) {
        hit = e.target.closest("#btnRec, #btnText, #cmInput, .cm-send, .cm-submit");
      }
      if (!hit) return;
      e.preventDefault(); e.stopPropagation();
      CHALA.guardPublish(() => {
        // 重放：开一个短暂放行窗口，再点击真正绑定 onclick 的元素
        window._replayUntil = Date.now() + 800;
        setTimeout(() => { if (hit && hit.click) hit.click(); }, 0);
      });
    }, true);
  };

  // 对举报人不可见的内容
  CHALA._hiddenForMe = { contribution: [], entry: [], dialogue: [], comment: [] };
  CHALA.isHiddenForMe = function (type, id) {
    const list = CHALA._hiddenForMe[type] || [];
    return list.some((x) => String(x) === String(id));
  };
  CHALA.loadHiddenForMe = async function () {
    if (!CHALA.loggedIn()) return;
    try {
      CHALA._hiddenForMe = await CHALA.get("/api/hidden-for-me") || CHALA._hiddenForMe;
    } catch (_) {}
  };

  CHALA.qs = (k) => new URLSearchParams(location.search).get(k);
  CHALA.loadUserData();
  CHALA.loadHiddenForMe();
  CHALA.loadCoins().then(() => { CHALA.initMuteGuard(); CHALA.initPublishGuard(); });
  CHALA.initMuteGuard();
  CHALA.initPublishGuard();
  if (CHALA.qs("openCheckin") === "1" && CHALA.loggedIn()) {
    setTimeout(() => CHALA.openCheckin(), 250);
  }
})();
