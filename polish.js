/* polish.js — 交互优化（加法，不改业务逻辑）。
   点赞即时反馈、骨架屏、回到顶部、空状态、图片懒加载、滚动阴影。
   全部防御式编写：任何一步出错都不影响原站功能。 */
(function () {
  "use strict";
  function safe(fn) { try { fn(); } catch (e) {} }

  /* 点赞：即时弹出动效 + 飘 +1（不改计数，计数仍以服务端返回为准） */
  document.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest(".vote-btn[data-kind='like']") : null;
    if (!btn) return;
    safe(function () {
      btn.classList.remove("polish-pop");
      void btn.offsetWidth;
      btn.classList.add("polish-pop");
      if (!btn.classList.contains("on-like")) {
        var r = btn.getBoundingClientRect();
        var plus = document.createElement("span");
        plus.className = "polish-float-plus";
        plus.textContent = "+1";
        plus.style.left = (r.left + r.width / 2 - 8) + "px";
        plus.style.top = (r.top - 6) + "px";
        document.body.appendChild(plus);
        setTimeout(function () { plus.remove(); }, 850);
      }
    });
  }, true);

  /* 骨架屏：首屏列表还是空的，先放 3 条占位，内容出来就撤掉 */
  function showSkeletons() {
    safe(function () {
      var host = document.querySelector("#listBox, .list, #list, .dialogue-list, .entry-list");
      if (!host || host.children.length) return;
      for (var i = 0; i < 3; i++) {
        var s = document.createElement("div");
        s.className = "polish-skeleton";
        host.appendChild(s);
      }
      var obs = new MutationObserver(function () {
        if (host.querySelector(":not(.polish-skeleton)")) {
          host.querySelectorAll(".polish-skeleton").forEach(function (n) { n.remove(); });
          obs.disconnect();
        }
      });
      obs.observe(host, { childList: true });
      setTimeout(function () {
        host.querySelectorAll(".polish-skeleton").forEach(function (n) { n.remove(); });
        obs.disconnect();
      }, 8000);
    });
  }

  /* 空状态：列表渲染后仍为空，补一句友好提示 */
  function emptyStates() {
    safe(function () {
      var host = document.querySelector("#listBox, .list, #list");
      if (!host) return;
      var obs = new MutationObserver(function () {
        var hasReal = host.querySelector(":not(.polish-skeleton):not(.polish-empty)");
        var hasEmpty = host.querySelector(".polish-empty");
        if (!hasReal && !hasEmpty && host.children.length === 0) {
          var d = document.createElement("div");
          d.className = "polish-empty";
          d.innerHTML = '<span class="polish-empty-emoji">🔵</span>这里还是空的<br>来发第一条吧';
          host.appendChild(d);
        } else if (hasReal && hasEmpty) {
          hasEmpty.remove();
        }
      });
      obs.observe(host, { childList: true });
    });
  }

  /* 回到顶部 + 筛选栏滚动阴影 + 图片懒加载 */
  function scrollFx() {
    safe(function () {
      var btn = document.createElement("button");
      btn.className = "polish-top-btn";
      btn.setAttribute("aria-label", "回到顶部");
      btn.textContent = "↑";
      btn.onclick = function () { window.scrollTo({ top: 0, behavior: "smooth" }); };
      document.body.appendChild(btn);
      var bar = document.querySelector(".filter-bar, .filter, .tabs, header");
      window.addEventListener("scroll", function () {
        var y = window.scrollY || 0;
        btn.classList.toggle("show", y > 600);
        if (bar) bar.classList.toggle("polish-scrolled", y > 8);
      }, { passive: true });
      document.querySelectorAll("img:not([loading])").forEach(function (img) {
        img.setAttribute("loading", "lazy");
      });
    });
  }

  function init() {
    showSkeletons();
    emptyStates();
    scrollFx();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
