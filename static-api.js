/* static-api.js — fetch shim: serves the dosju.top clone's read-only API
   from static JSON files so the site works on any static host (GitHub Pages).
   Loaded before app.js in every page. Read-only: writes answer like the
   logged-out live site (401 "请先登录", except hello/visitor/events which
   return {ok:true}). */
(function () {
  /* 真站模式：后端已接管 /api，直接放行，不装静态拦截器。
     静态托管上 window.DOSJU_BACKEND 未设置，照常走静态 JSON。 */
  if (window.DOSJU_BACKEND) return;
  var origFetch = window.fetch.bind(window);
  var cache = {};

  function getJSON(rel) {
    if (!cache[rel]) {
      cache[rel] = origFetch(rel).then(function (r) { return r.json(); });
    }
    return cache[rel];
  }
  function jsonResp(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
  function errResp(status, detail) {
    return jsonResp({ detail: detail || "Not Found" }, status);
  }

  function entryDetail(e, prof) {
    return {
      id: e.id, zh_text: e.zh_text || "", zh_note: e.zh_note || "",
      scene_id: e.scene_id || 0, scene_name: e.scene_name || "",
      status: e.status || "normal", created_at: e.created_at || "",
      views: e.views || 0, image_url: e.image_url || "",
      uid: e.uid || "", author_nickname: (prof && prof.nickname) || "",
      author_region: (prof && prof.region) || "",
      contributions: [], corrections: [], examples: [], marks: [], related: []
    };
  }
  function profileFor(uid, dialogues, leaderboard) {
    var prof = { nickname: "", region: "", total_likes: 0, voice_count: 0 };
    var i, row;
    if (dialogues) {
      for (i = 0; i < dialogues.length; i++) {
        if (dialogues[i].uid === uid) {
          prof.nickname = dialogues[i].nickname || "";
          prof.region = dialogues[i].region || "";
          break;
        }
      }
    }
    if (leaderboard && leaderboard.by_likes) {
      for (i = 0; i < leaderboard.by_likes.length; i++) {
        row = leaderboard.by_likes[i];
        if (row.uid === uid) {
          prof.nickname = row.nickname || prof.nickname;
          prof.region = row.region || prof.region;
          prof.total_likes = row.total_likes || 0;
          break;
        }
      }
    }
    return prof;
  }

  function routeGet(path, q) {
    if (path === "/api/scenes") return getJSON("api/scenes.json").then(jsonResp);
    if (path === "/api/leaderboard") return getJSON("api/leaderboard.json").then(jsonResp);
    if (path === "/api/session") return getJSON("api/session.json").then(jsonResp);
    if (path === "/api/daily") return getJSON("api/daily.json").then(jsonResp);
    if (path === "/api/users") {
      return getJSON("api/users-full.json").then(function (users) {
        return jsonResp(users.map(function (u) {
          return { uid: u.uid, nickname: u.nickname || "", region: u.region || "",
            avatar: u.avatar || "", total_likes: u.total_likes || 0,
            voice_count: u.voice_count || 0, works_count: (u.works || []).length };
        }));
      });
    }
    if (path === "/api/content/states") return Promise.resolve(jsonResp({ entries: {}, dialogues: {}, contributions: {} }));
    if (path === "/api/checkins") return Promise.resolve(jsonResp({ days: [], today: false, coins: 0 }));
    if (path === "/api/favorites") return Promise.resolve(jsonResp({ list: [] }));
    if (path === "/api/hidden-for-me") return Promise.resolve(jsonResp({ list: [] }));
    if (path === "/api/coins") return Promise.resolve(jsonResp({ coins: 0 }));
    if (path === "/api/me/likes") return Promise.resolve(jsonResp([]));
    if (path === "/api/notifications") return Promise.resolve(jsonResp([]));
    if (path === "/api/comments" || path === "/api/comments/mentions" || path === "/api/comments/unread-targets")
      return Promise.resolve(jsonResp([]));
    if (path === "/api/audio/locks") return Promise.resolve(jsonResp({ voices: [], total: 0 }));
    if (path === "/api/my-uploads") return Promise.resolve(jsonResp({ audio: false, text: false, textScripts: [] }));
    if (path === "/api/audio/duration") return Promise.resolve(errResp(404, "Not Found"));
    if (path === "/api/me") {
      var uid = q.get("uid");
      if (!uid) return Promise.resolve(jsonResp({ detail: [{ type: "missing", loc: ["query", "uid"], msg: "Field required", input: null }] }, 422));
      return Promise.all([getJSON("api/users-full.json"), getJSON("api/dialogues.json"), getJSON("api/leaderboard.json")])
        .then(function (parts) {
          var users = parts[0];
          for (var i = 0; i < users.length; i++) if (users[i].uid === uid) return jsonResp(users[i]);
          var prof = profileFor(uid, parts[1], parts[2]);
          return jsonResp({ nickname: prof.nickname, region: prof.region, avatar: "", member_type: "",
            member_until: 0, redeemed_code: "", total_likes: prof.total_likes,
            voice_count: prof.voice_count, works: [] });
        });
    }
    if (path === "/api/entries" || path === "/api/dialogues") {
      var isEntry = path === "/api/entries";
      var limit = parseInt(q.get("limit") || "5000", 10) || 5000;
      var query = q.get("q") || "";
      var scene = q.get("scene_id");
      return getJSON(isEntry ? "api/entries.json" : "api/dialogues.json").then(function (rows) {
        var out = rows;
        if (scene) out = out.filter(function (r) { return String(r.scene_id) === String(scene); });
        if (query) {
          var needle = query.toLowerCase();
          out = out.filter(function (r) {
            var hay = isEntry ? (r.zh_text || "") :
              ((r.zh_title || "") + " " + (r.zh_lines || []).map(function (l) { return l.zh || ""; }).join(" "));
            return hay.toLowerCase().indexOf(needle) !== -1;
          });
        }
        return jsonResp(out.slice(0, limit));
      });
    }
    var m = path.match(/^\/api\/(entries|dialogues)\/(\d+)$/);
    if (m) {
      var kind = m[1], id = parseInt(m[2], 10);
      if (kind === "dialogues") {
        return getJSON("api/dialogue-details.json").then(function (b) {
          var d = b[String(id)];
          if (!d) return errResp(404, "Not Found");
          return jsonResp(d);
        });
      }
      return Promise.all([getJSON("api/entries.json"), getJSON("api/dialogues.json"), getJSON("api/leaderboard.json")])
        .then(function (parts) {
          var entries = parts[0];
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].id === id) {
              var prof = profileFor(entries[i].uid, parts[1], parts[2]);
              return jsonResp(entryDetail(entries[i], prof));
            }
          }
          return errResp(404, "Not Found");
        });
    }
    if (path.indexOf("/api/admin/") === 0) return Promise.resolve(jsonResp({ detail: "后台令牌错误或已作废" }, 401));
    if (path.indexOf("/api/") === 0) return Promise.resolve(errResp(404, "Not Found"));
    return null;
  }

  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var method = (init && init.method) || (typeof input !== "string" && input && input.method) || "GET";
    var u;
    try { u = new URL(url, location.href); } catch (e) { return origFetch(input, init); }
    if (u.origin !== location.origin) return origFetch(input, init);
    var path = u.pathname;
    if (method.toUpperCase() !== "GET") {
      if (path === "/api/hello") return Promise.resolve(jsonResp({ ok: true, uid: "", nickname: "", region: "", avatar: "", member: false, coins: 0, total_likes: 0 }));
      if (path === "/api/visitor" || path === "/api/events" || path === "/api/favorites/add" ||
          path === "/api/favorites/toggle" || path === "/api/checkins")
        return Promise.resolve(jsonResp({ ok: true }));
      if (path.indexOf("/api/") === 0) return Promise.resolve(jsonResp({ detail: "请先登录" }, 401));
      return origFetch(input, init);
    }
    var routed = routeGet(path, u.searchParams);
    return routed || origFetch(input, init);
  };
})();
