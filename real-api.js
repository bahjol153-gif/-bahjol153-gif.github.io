/* real-api.js — 真站模式的 fetch 增强。
   仅在后端模式（window.DOSJU_BACKEND，由 /config.js 设置）下生效：
   给同源 /api 请求自动带上登录 token；未登录时写操作照常返回 401，
   前端原有的“登录已过期”提示会接住。
   静态托管（GitHub Pages）上 config.js 不存在，DOSJU_BACKEND 未设置，
   本文件什么都不做，静态模式原样工作。 */
(function () {
  if (!window.DOSJU_BACKEND) return;
  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var u;
    try { u = new URL(url, location.href); } catch (e) { return origFetch(input, init); }
    if (u.origin !== location.origin || u.pathname.indexOf("/api/") !== 0) {
      return origFetch(input, init);
    }
    var token = "";
    try { token = localStorage.getItem("chala_token") || ""; } catch (e) {}
    if (token) {
      init = init || {};
      init.headers = new Headers(init.headers || {});
      if (!init.headers.has("Authorization")) {
        init.headers.set("Authorization", "Bearer " + token);
      }
    }
    return origFetch(input, init);
  };

  /* 登录/注册：替换原站的短信登录弹窗（CHALA.openLogin）。
     用户名+密码，无短信、无邀请码。 */
  function openRealAuth() {
    if (document.querySelector(".real-auth-mask")) return;
    var mask = document.createElement("div");
    mask.className = "mask real-auth-mask";
    mask.innerHTML =
      '<div class="sheet real-auth-sheet">' +
      '<div class="sheet-title">登录 / 注册</div>' +
      '<div class="sheet-sub">用户名+密码，不用短信，不用邀请码</div>' +
      '<div class="real-auth-tabs">' +
      '<button class="active" data-mode="login">登录</button>' +
      '<button data-mode="register">注册</button></div>' +
      '<input id="raUser" class="real-auth-input" placeholder="用户名（3-20位字母/数字/下划线）" autocomplete="username">' +
      '<input id="raNick" class="real-auth-input" placeholder="昵称（可不填，默认用用户名）" style="display:none">' +
      '<input id="raPass" type="password" class="real-auth-input" placeholder="密码（至少6位）" autocomplete="current-password">' +
      '<div class="real-auth-err" id="raErr"></div>' +
      '<div class="sheet-actions">' +
      '<button class="btn gray" id="raCancel">取消</button>' +
      '<button class="btn" id="raOk">登录</button></div></div>';
    document.body.appendChild(mask);
    var mode = "login";
    var errEl = mask.querySelector("#raErr");
    var okBtn = mask.querySelector("#raOk");
    var nickEl = mask.querySelector("#raNick");
    mask.querySelectorAll(".real-auth-tabs button").forEach(function (b) {
      b.onclick = function () {
        mask.querySelectorAll(".real-auth-tabs button").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
        mode = b.dataset.mode;
        okBtn.textContent = mode === "login" ? "登录" : "注册并登录";
        nickEl.style.display = mode === "register" ? "" : "none";
        errEl.textContent = "";
      };
    });
    mask.querySelector("#raCancel").onclick = function () { mask.remove(); };
    mask.onclick = function (e) { if (e.target === mask) mask.remove(); };
    okBtn.onclick = async function () {
      var username = mask.querySelector("#raUser").value.trim();
      var password = mask.querySelector("#raPass").value;
      var nickname = nickEl.value.trim();
      if (!username || !password) { errEl.textContent = "请填写用户名和密码"; return; }
      okBtn.disabled = true;
      okBtn.textContent = mode === "login" ? "登录中…" : "注册中…";
      try {
        var r = await fetch(mode === "login" ? "/api/auth/login" : "/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: username, password: password, nickname: nickname })
        });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(d.detail || r.status);
        localStorage.setItem("chala_uid", d.uid);
        localStorage.setItem("chala_logged", "1");
        localStorage.setItem("chala_token", d.token);
        if (d.nickname) localStorage.setItem("chala_nickname", d.nickname);
        if (d.region) localStorage.setItem("chala_region", d.region);
        if (d.avatar) localStorage.setItem("chala_avatar", d.avatar);
        mask.remove();
        if (window.CHALA && CHALA.toast) CHALA.toast(mode === "login" ? "登录成功" : "注册成功，欢迎加入");
        setTimeout(function () { location.reload(); }, 350);
      } catch (e2) {
        okBtn.disabled = false;
        okBtn.textContent = mode === "login" ? "登录" : "注册并登录";
        errEl.textContent = e2.message || "失败，请重试";
      }
    };
  }

  function patch() {
    if (!window.CHALA) return;
    CHALA.openLogin = openRealAuth;
    var origDrop = CHALA.dropLogin;
    CHALA.dropLogin = async function () {
      try { localStorage.removeItem("chala_token"); } catch (e) {}
      if (origDrop) return origDrop.apply(CHALA, arguments);
      try { await fetch("/api/logout", { method: "POST" }); } catch (e) {}
      localStorage.removeItem("chala_logged");
      location.href = "index.html";
    };
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", patch);
  } else {
    patch();
  }
})();
