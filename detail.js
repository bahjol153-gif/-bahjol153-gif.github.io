/* 词/句详情统一渲染（chala KZ H5）—— v2：知识区 + 评论区 */
(function () {
  const CHALA = window.CHALA;

  const personHTML = (c) => {
    const mine = c.uid === CHALA.uid || (!c.uid && c.nickname === CHALA.nickname);
    const name = mine ? CHALA.nickname : c.nickname;
    const region = mine ? CHALA.region : c.region;
    const shown = Array.from(name || "").length > 4 ? Array.from(name).slice(0, 4).join("") + "…" : name;
    return `<div class="contrib-person">
      ${CHALA.avatarFor(name, 38, c.uid)}
      <div class="contrib-name conv-name" title="${CHALA.esc(name)}">${CHALA.esc(shown)}</div>
      <div class="contrib-region">${CHALA.esc(CHALA.shortRegion(region))}</div>
    </div>`;
  };

  const RADAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><path class="r1" d="M9.5 8.5a5 5 0 0 1 0 7"/><path class="r2" d="M13.5 5.5a9 9 0 0 1 0 13"/></svg>';
  const LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
  const voiceBar = (c, lock) => {
    const locked = !!(lock && lock.locked);
    const firstLocked = !!(lock && lock.rank === 1 && locked);
    const attrs = `data-audio="${CHALA.esc(c.audio_url)}" data-cid="${c.id}"${locked ? ` data-lock-cid="${c.id}"` : ""}${firstLocked ? ' data-unlock-first="' + c.id + '"' : ""}`;
    const tail = !locked ? "" : firstLocked
      ? `<button type="button" class="voice-lock-label">解锁${CHALA.coinSVG({ mini: true })}</button>`
      : `<span class="voice-lock-icon">${LOCK_SVG}</span>`;
    return `<button class="radar-play${locked ? " voice-bar-locked" : ""}${firstLocked ? " voice-bar-first" : ""}" ${attrs}>
      ${RADAR_SVG}<span class="voice-label">${(Number(c.duration) > 0 ? Math.ceil(c.duration) : ((CHALA.audioSecondsCache && CHALA.audioSecondsCache[c.audio_url]) || 1)) + '"'}</span>
    </button>${tail}`;
  };

  // 知识区条目（已删除楼中楼层级）；文字内容始终全开，只有语音条可能上锁
  const contribHTML = (c, flashId, lock) => {
    const isVoice = !!c.audio_url;
    const body = isVoice ? voiceBar(c, lock)
      : `<div class="audio-text clamp2">${CHALA.esc(c.kk_text || c.zh_text || "")}</div>`;
    const flash = String(flashId || "") === String(c.id) ? " flash-row" : "";
    const mine = c.uid === CHALA.uid || (!c.uid && c.nickname === CHALA.nickname);
    return `<div class="contrib-wrap">
      <div class="contrib-item${flash}" data-type="${isVoice ? "voice" : "text"}" data-cid="${c.id}" data-mine="${mine ? "1" : "0"}" data-locked="${(isVoice && lock && lock.locked) ? "1" : "0"}" data-duration="${Number(c.duration) > 0 ? c.duration : ""}">
        ${personHTML(c)}
        <div class="contrib-main">
          <div class="contrib-card${(isVoice && lock && lock.locked) ? " voice-card-locked" : ""}">
            <div class="audio-row"><div class="audio-meta" style="display:flex;align-items:center;gap:8px">${body}</div></div>
          </div>
          ${c.status === 'pending' ? '<div class="cm-pending">（仅你可见，审核中）</div>' : ""}
          ${CHALA.voteRowHTML(c)}
        </div>
      </div>
    </div>`;
  };

  // 昵称截断：与知识区一致（超 4 字符取前 4 + …）
  const shortNick = (name) => {
    const arr = Array.from(name || "匿名");
    return arr.length > 4 ? arr.slice(0, 4).join("") + "…" : arr.join("");
  };
  // 楼中楼递归渲染：@作者回复@被回复者：正文
  const replyHTML = (r) => {
    const nick = CHALA.esc(shortNick(r.nickname));
    const to = CHALA.esc(shortNick(r.reply_to_nick || ""));
    const prefix = to ? `<span class="cm-mention">@${nick}</span>回复<span class="cm-mention">@${to}</span>：` : `<span class="cm-mention">@${nick}</span>：`;
    return `<div class="cm-reply-item" data-cid="${r.id}" data-nick="${CHALA.esc(r.nickname || "匿名")}">
      <div class="cm-reply-line"><span class="cm-reply-text clamp3">${prefix}${CHALA.esc(r.text || "")}</span>
        <button class="cm-reply-btn" data-cm-reply="${r.id}" aria-label="回复">回复</button>
      </div>
    </div>`;
  };
  // 评论项：空心爱心点赞 / 心碎举报
  const HEART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 5.6a5.4 5.4 0 0 0-7.6 0L12 6.8l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-7.8a5.4 5.4 0 0 0 0-7.6z"/></svg>';
  const BROKEN_SVG = CHALA.brokenSVG;
  const commentHTML = (c) => {
    const date = String(c.created_at || "").slice(5, 10) || "刚刚";
    const mentions = String(c.mentions || "").split(",").filter(Boolean);
    let text = CHALA.esc(c.text || "");
    mentions.forEach((m) => { text = text.replace("@" + CHALA.esc(m), '<span class="cm-mention">@' + CHALA.esc(m) + '</span>'); });
    const self = c.uid === CHALA.uid;
    return `<div class="cm-item${c.status !== 'normal' ? ' cm-self-only' : ''}" data-cid="${c.id}" data-mine="${self ? '1' : '0'}">
      ${CHALA.avatarFor(c.nickname, 38, c.uid)}
      <div class="cm-body">
        <div class="cm-nick">${CHALA.esc(c.nickname || "匿名")}</div>
        <div class="cm-text clamp3">${text}${c.status !== 'normal' ? ' <span class="cm-pending">（仅你可见）</span>' : ''}</div>
        <div class="cm-meta">
          <span>${CHALA.esc(date)}</span><span>${CHALA.esc(CHALA.shortRegion(c.region))}</span>
          <span class="cm-actions">
            <button class="cm-reply" data-cm-act="reply" aria-label="回复">回复</button>
            <button class="cm-like${c.liked_by_me ? ' on' : ''}" data-cm-act="like">${HEART_SVG}<b>${c.likes || 0}</b></button>
            <button class="cm-heart${c.hearted_by_me ? ' on' : ''}" data-cm-act="heart" aria-label="心碎/举报">${BROKEN_SVG}</button>
          </span>
        </div>
        ${(c.replies && c.replies.length) ? `<div class="cm-replies">${c.replies.map(replyHTML).join("")}</div>` : ""}
      </div>
    </div>`;
  };

  function renderDetailShell(kind, id) {
    const main = document.getElementById("main");
    if (!main) return;
    main.classList.add("detail-page");
    const backHref = CHALA.qs("from") === "me"
      ? `me.html?tab=${CHALA.qs("tab") || "works"}` : "index.html";
    CHALA.renderHeader(true, false, false, backHref);
    main.innerHTML = `<div class="page-head-actions">
      <button class="fav-btn page-fav" disabled></button>
    </div>
      <h1 class="hero-title clamp2">加载中…</h1>
      <div class="contrib-tabs" id="contribTabs">
        <button data-t="voice">语音</button><button data-t="text">文字</button>
      </div>
      <div class="script-tabs" id="scriptTabs">
        <button data-s="arabic">阿拉伯字母</button>
        <button data-s="cyrillic">西里尔字母</button>
        <button data-s="latin">拉丁字母</button>
      </div>
      <div id="contribList"><div class="muted">内容加载中…</div></div>
      <section class="comment-section" id="commentSection">
        <div class="cm-title" id="cmTitle">评论 <span class="cm-count" id="cmCount"></span></div>
        <div class="cm-list" id="cmList"><div class="muted">加载评论中…</div></div>
      </section>`;
    CHALA.hideVeil();
  }

  CHALA.renderDetail = function (kind, id) {
    CHALA.initLoginGuard();
    const path = `/api/${kind === "entry" ? "entries" : "dialogues"}/${id}?voter=${CHALA.uid}`;
    const cached = CHALA.peekDaily(path);
    const hit = cached ? { data: cached, sig: CHALA._sig(cached) } : CHALA._apiCache.get(path);
    const started = location.href;
    renderDetailShell(kind, id);
    if (hit) renderDetailData(kind, id, hit.data);
    CHALA.dailyGet(path, (d) => {
      if (location.href !== started) return;
      renderDetailData(kind, id, d);
    }, { onError: () => {
      CHALA.hideVeil();
      document.getElementById("main").innerHTML = `<div class="muted">内容不存在</div>`;
    } });
  };

  async function renderDetailData(kind, id, d) {
    const main = document.getElementById("main");
    main.classList.add("detail-page");
    const fav = { kind, id };
    const backHref = CHALA.qs("from") === "me"
      ? `me.html?tab=${CHALA.qs("tab") || "works"}` : "index.html";
    CHALA.renderHeader(true, false, false, backHref);
    CHALA.markVisit(kind + ":" + id);

    let contributions = [];
    if (kind === "entry") {
      contributions = (d.contributions || []).map((c) => ({ ...c, voice: !!c.audio_url }));
    } else {
      (d.groups || []).forEach((g) => {
        (g.kk_audios || []).forEach((c) => contributions.push({ ...c, voice: true }));
        (g.zh_audios || []).forEach((c) => contributions.push({ ...c, voice: true }));
        (g.kk_texts || []).forEach((c) => contributions.push({ ...c, voice: false }));
        (g.zh_texts || []).forEach((c) => contributions.push({ ...c, voice: false }));
      });
    }
    const title = kind === "entry" ? d.zh_text
      : ((d.zh_lines && d.zh_lines[0] && d.zh_lines[0].zh) || d.zh_title);
    const isOwner = !!d.uid && String(d.uid) === String(CHALA.uid);
    let emptyPost = contributions.length === 0;
    // 帖主：仅空帖显示心碎（删除帖子）；非空帖不显示。非帖主：心碎即举报
    const reportBtnHTML = (!isOwner || emptyPost)
      ? `<button class="fav-btn page-report" title="${isOwner ? '删除空帖' : '举报帖子'}">${CHALA.warnSVG}</button>` : "";
    let html = `<div class="page-head-actions">
      ${reportBtnHTML}
      <button class="fav-btn page-fav${CHALA.isFav(fav.kind, fav.id) ? " on" : ""}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.7l6.2-.9z"/></svg></button>
    </div>
      <h1 class="hero-title clamp2">${CHALA.esc(title)}</h1>
      <div class="contrib-tabs" id="contribTabs">
        <button data-t="voice">语音</button>
        <button data-t="text">文字</button>
      </div>
      <div class="script-tabs" id="scriptTabs">
        <button data-s="arabic">阿拉伯字母</button>
        <button data-s="cyrillic">西里尔字母</button>
        <button data-s="latin">拉丁字母</button>
      </div>
      <div id="contribList"><div class="muted">内容加载中…</div></div>
      <section class="comment-section" id="commentSection">
        <div class="cm-title" id="cmTitle">评论 <span class="cm-count" id="cmCount"></span></div>
        <div class="cm-list" id="cmList"><div class="muted">加载评论中…</div></div>
      </section>`;
    main.innerHTML = html;
    CHALA.hideVeil();

    // 私有数据与实时状态并行补全；任一失败都不影响已经显示的 UI
    const [lockState, myUploads, states] = await Promise.all([
      CHALA.get(`/api/audio/locks?target_type=${kind}&target_id=${id}`).catch(() => null),
      CHALA.get(`/api/my-uploads?target_type=${kind}&target_id=${id}&uid=${encodeURIComponent(CHALA.uid)}`)
        .catch(() => ({ audio: false, text: false, textScripts: [] })),
      CHALA.getContentStates([
        { type: kind, id: Number(id) },
        ...contributions.map((c) => ({ type: "contribution", id: c.id })),
      ], true).catch(() => null),
    ]);
    const voiceByCid = new Map(((lockState && lockState.voices) || []).map((v) => [String(v.cid), v]));
    const voiceCount = (lockState && lockState.total) || 0;
    if (states) {
      const targetMap = kind === "entry" ? states.entries : states.dialogues;
      if (targetMap[String(id)] && targetMap[String(id)].visible === false) {
        main.innerHTML = `<div class="muted" style="padding:40px 16px;text-align:center">内容已下架或不存在</div>`;
        return;
      }
      const contribStates = states.contributions || {};
      contributions = contributions.filter((c) => (contribStates[String(c.id)] || {}).visible !== false);
    }
    // 语音按后端「地区打散+质量优先」的 rank 排；文字按有效赞（扣自赞）降序，与详情页 SQL 一致
    contributions.sort((a, b) => {
      const ar = voiceByCid.get(String(a.id)), br = voiceByCid.get(String(b.id));
      if (a.voice && b.voice && ar && br) return (ar.rank || 0) - (br.rank || 0);
      if (a.voice !== b.voice) return a.voice ? -1 : 1;
      const ae = Number(a.eff_likes != null ? a.eff_likes : a.likes) || 0;
      const be = Number(b.eff_likes != null ? b.eff_likes : b.likes) || 0;
      return be - ae || a.id - b.id;
    });

    emptyPost = contributions.length === 0;
    const favBtn = main.querySelector(".page-fav");
    favBtn.onclick = async () => {
      const on = await CHALA.toggleFav(fav.kind, fav.id, title);
      favBtn.classList.toggle("on", on);
      CHALA.toast(on ? "已收藏" : "已取消收藏");
    };
    window.addEventListener("chala:userdata", () => {
      favBtn.classList.toggle("on", CHALA.isFav(fav.kind, fav.id));
    });
    const reportBtn = main.querySelector(".page-report");
    if (reportBtn) reportBtn.onclick = () => {
      if (isOwner && emptyPost) {
        CHALA.dialog("delPostDialog", "删除这个空帖？",
          '<div class="dialog-desc">删除后不再展示，也无法恢复。</div>', "删除", async () => {
            try {
              await CHALA.postForm("/api/content/self-delete", { target_type: kind, target_id: id });
              CHALA.toast("已删除");
              location.href = "index.html";
            } catch (e) { CHALA.toast("删除失败：" + e.message); }
          });
      } else {
        CHALA.openReportDialog(kind, id);
      }
    };

    const flashId = CHALA.qs("flash");
    const listBox = document.getElementById("contribList");
    const watchKey = kind + ":" + id;
    window._detailStateWatched = window._detailStateWatched || {};
    if (!window._detailStateWatched[watchKey]) {
      window._detailStateWatched[watchKey] = true;
      CHALA.watchContentStates(
        () => [
          { type: kind, id: Number(id) },
          ...[...listBox.querySelectorAll(".contrib-item[data-cid]")]
            .map((el) => ({ type: "contribution", id: Number(el.dataset.cid) })),
        ],
        (states) => {
          const targetMap = kind === "entry" ? states.entries : states.dialogues;
          if (targetMap[String(id)] && targetMap[String(id)].visible === false) {
            location.reload();
            return;
          }
          listBox.querySelectorAll(".contrib-item[data-cid]").forEach((el) => {
            const s = (states.contributions || {})[el.dataset.cid];
            if (s && s.visible === false) (el.closest(".contrib-wrap") || el).remove();
          });
        }
      );
    }
    let refreshLocks = async () => {};
    // 解锁成功后立即把本地锁状态翻成已解锁，不等网络回包——金币图标先消失
    const markUnlockedLocal = (cid, all) => {
      const ids = all
        ? [...voiceByCid.keys()]
        : [String(cid)];
      ids.forEach((k) => { const v = voiceByCid.get(k); if (v) v.unlocked = true; });
      if (!all && lockState) lockState.firstUnlocked = true;
      if (all && lockState) {
        lockState.firstUnlocked = true;
        (lockState.voices || []).forEach((v) => { v.unlocked = true; });
      }
      renderContribs();
    };
    // 解锁成功后重定位语音条并即刻播放：refreshLocks 会重建 DOM，旧 btn 引用失效
    const playUnlocked = (cid) => {
      const btn = listBox.querySelector(`.contrib-item[data-cid="${cid}"] .radar-play[data-audio]`);
      if (btn) CHALA.playAudio(btn.dataset.audio, btn);
      else CHALA.toast("已解锁，请点语音条播放");
    };
    const hasVoice = contributions.some((c) => c.voice);
    const hasText = contributions.some((c) => !c.voice && CHALA.SCRIPT_TABS.some((s) => s.key === c.script_type));
    let contribTab = (!hasVoice && hasText) ? "text" : "voice";
    let scriptTab = "arabic";
    const scriptTabs = document.getElementById("scriptTabs");
    const renderContribTabs = () => {
      document.querySelectorAll("#contribTabs button").forEach((b) => {
        b.classList.toggle("on", b.dataset.t === contribTab);
      });
      scriptTabs.classList.toggle("on", contribTab === "text");
      document.querySelectorAll("#scriptTabs button").forEach((b) => {
        b.classList.toggle("on", b.dataset.s === scriptTab);
      });
    };
    const renderContribs = () => {
      const rows = contributions.filter((c) => {
        if ((contribTab === "voice") !== !!c.voice) return false;
        if (contribTab === "voice") return true;
        return c.script_type === scriptTab;
      });
      const emptyScript = (CHALA.SCRIPT_TABS.find((s) => s.key === scriptTab) || {}).label || "文字";
      listBox.innerHTML = rows.length
        ? rows.map((c) => {
            const v = voiceByCid.get(String(c.id));
            return contribHTML(c, flashId, v && {
              ...v, locked: !v.unlocked,
              price: v.rank === 1 ? (lockState && lockState.firstPrice) : (lockState && lockState.restPrice),
            });
          }).join("")
        : `<div class="muted">${contribTab === "voice" ? "还没有语音" : "还没有" + emptyScript + "文字"}，点下方按钮补一条吧</div>`;
      listBox.scrollTop = 0;
      CHALA.applyScriptDir(listBox);
      CHALA.bindPlays(listBox);
      // 后台 refreshLocks 会重建 DOM：若当前音频仍在播，把 playing 补回新按钮，别让雷达动画断掉
      const playingRef = window._chalaAudio && !window._chalaAudio.paused && window._chalaAudio.dataset.chalaRef;
      if (playingRef) {
        const live = [...listBox.querySelectorAll('.radar-play[data-audio]')]
          .find((b) => b.dataset.audio === playingRef);
        if (live) live.classList.add("playing");
      }
      CHALA.bindVotes(listBox, {
        onDelete: (cid) => {
          CHALA.dialog("delContribDialog", "删除这条内容？",
            '<div class="dialog-desc">删除后不再展示，音频文件会保留。</div>',
            "删除", async () => {
              try {
                await CHALA.postForm(`/api/contributions/${cid}/self-delete`, {});
                CHALA.toast("已删除");
                CHALA.renderDetail(kind, id);
              } catch (e) { CHALA.toast("删除失败"); }
            });
        },
      });
      CHALA.clampTitles(listBox);
      listBox.querySelectorAll(".contrib-item[data-locked='1'] .vote-btn[data-kind='like']").forEach((btn) => {
        if (btn._lockGuard) return;
        btn._lockGuard = true;
        btn.addEventListener("click", (e) => {
          e.preventDefault(); e.stopPropagation();
          CHALA.toast("该语音未解锁");
        }, true);
      });
      listBox.querySelectorAll(".contrib-item[data-locked='1'] .radar-play[data-audio]").forEach((btn) => {
        btn.onclick = (e) => { e.preventDefault(); };
      });
      // 已解锁语音条：整张气泡可点播放（雷达按钮由 bindPlays 绑定，这里只补卡片其余区域）
      listBox.querySelectorAll(".contrib-item[data-type='voice'][data-locked='0'] .contrib-card:not(.voice-card-locked)").forEach((card) => {
        const btn = card.querySelector(".radar-play[data-audio]");
        if (!btn) return;
        card.onclick = (e) => {
          if (e.target.closest(".radar-play, .vote-btn, button")) return;
          e.preventDefault(); e.stopPropagation();
          CHALA.playAudio(btn.dataset.audio, btn);
        };
      });
      listBox.querySelectorAll(".contrib-item[data-type='voice'] .radar-play[data-audio]").forEach((btn) => {
        if (btn.closest(".contrib-item")?.dataset.duration) return;
        CHALA.secondsLabel(btn.dataset.audio, btn.querySelector(".voice-label"));
      });
      // 真锁：整张语音卡可点——首条直接解锁，其余先提示/弹确认
      listBox.querySelectorAll(".voice-card-locked").forEach((card) => {
        const btn = card.querySelector(".radar-play[data-lock-cid]");
        const cid = btn && Number(btn.dataset.lockCid);
        const isFirst = !!(btn && btn.hasAttribute("data-unlock-first"));
        card.onclick = async (e) => {
          e.preventDefault(); e.stopPropagation();
          if (isFirst) {
            try {
              const res = await CHALA.postForm("/api/coins/unlock", {
                target_type: kind, target_id: id, cid, action: "first",
              });
              CHALA.setCoins(res.coins);
              markUnlockedLocal(cid, false);
              playUnlocked(cid);
              CHALA.toast(res.spent ? `已解锁，金币-${res.spent}` : "已免费解锁", 2000);
              refreshLocks();
            } catch (err) { CHALA.toast(err.message || "解锁失败"); }
            return;
          }
          const v = voiceByCid.get(String(cid));
          if (!v || v.rank === 1) return;
          if (!lockState || !lockState.firstUnlocked) { CHALA.toast("请先解锁第一个语音条"); return; }
          const price = lockState && lockState.restPrice != null ? lockState.restPrice : 1;
          CHALA.dialog("unlockRestDialog", `确认消耗${price}金币解锁剩余全部语音吗`,
            '<div class="dialog-desc">解锁后本帖其余语音可自由收听。</div>', "确认", async () => {
              try {
                const res = await CHALA.postForm("/api/coins/unlock", {
                  target_type: kind, target_id: id, action: "all",
                });
                CHALA.setCoins(res.coins);
                markUnlockedLocal(cid, true);
                playUnlocked(cid);
                CHALA.toast(res.spent ? `已解锁，金币-${res.spent}` : "已免费解锁");
                refreshLocks();
              } catch (err) { CHALA.toast(err.message || "解锁失败"); }
            });
        };
      });
      CHALA.updateContribListHeight();
    };
    if (flashId) {
      const fc = contributions.find((c) => String(c.id) === String(flashId));
      if (fc) {
        contribTab = fc.voice ? "voice" : "text";
        if (fc.script_type) scriptTab = fc.script_type;
      }
    } else if (contribTab === "text") {
      const first = contributions.find((c) => !c.voice && CHALA.SCRIPT_TABS.some((s) => s.key === c.script_type));
      if (first) scriptTab = first.script_type;
    }
    renderContribTabs();
    renderContribs();
    document.querySelectorAll("#contribTabs button").forEach((b) => {
      b.onclick = () => {
        if (contribTab === b.dataset.t) return;
        contribTab = b.dataset.t;
        renderContribTabs();
        renderContribs();
      };
    });
    document.querySelectorAll("#scriptTabs button").forEach((b) => {
      b.onclick = () => {
        if (scriptTab === b.dataset.s) return;
        scriptTab = b.dataset.s;
        renderContribTabs();
        renderContribs();
      };
    });
    if (flashId) {
      const row = listBox.querySelector(".flash-row");
      if (row) setTimeout(() => row.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
    }

    // ---------- 评论区 ----------
    const cmList = document.getElementById("cmList");
    const cmCount = document.getElementById("cmCount");
    let comments = [];
    let mentionsPool = [];
    const loadComments = () => {
      CHALA.get(`/api/comments?target_type=${kind}&target_id=${id}&viewer=${encodeURIComponent(CHALA.uid)}`)
        .then((rows) => {
          comments = rows;
          cmCount.textContent = rows.length ? "(" + rows.length + ")" : "";
          cmList.innerHTML = rows.length ? rows.map(commentHTML).join("")
            : `<div class="cm-empty">还没有评论，来发第一条吧</div>`;
          CHALA.clampTitles(cmList);
          bindCommentActions();
          // flash 评论定位居中闪烁
          const cmFlash = CHALA.qs("cm_flash");
          if (cmFlash) {
            const el = cmList.querySelector(`.cm-item[data-cid="${cmFlash}"]`);
            if (el) setTimeout(() => { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("flash-row"); }, 300);
          }
        }).catch(() => { cmList.innerHTML = `<div class="muted">评论加载失败</div>`; });
    };
    const bindCommentActions = () => {
      // 楼中楼的“回复”：头部会自动带 @我回复@他，输入框不再预填；parent_id 指顶层，reply_to_id 指被回复楼中楼
      cmList.querySelectorAll("[data-cm-reply]").forEach((btn) => {
        btn.onclick = () => {
          const item = btn.closest(".cm-reply-item");
          const topItem = btn.closest(".cm-item");
          const nick = item.dataset.nick || "匿名";
          input.focus(); placeCaretEnd();
          replyToId = Number(topItem.dataset.cid);
          replyToCommentId = Number(item.dataset.cid);
          replyToNick = nick;
          CHALA.toast("正在回复 " + nick);
        };
      });
      cmList.querySelectorAll("[data-cm-act]").forEach((btn) => {
        btn.onclick = async () => {
          const item = btn.closest(".cm-item");
          const cid = item.dataset.cid;
          const act = btn.dataset.cmAct;
          if (act === "reply") {
            const nick = item.querySelector(".cm-nick")?.textContent || "";
            input.focus(); placeCaretEnd();
            replyToId = Number(cid);
            replyToCommentId = Number(cid);
            replyToNick = nick;
            CHALA.toast("正在回复 " + nick);
            return;
          }
          if (act === "heart" && item.dataset.mine === "1") {
            CHALA.dialog("delCommentDialog", "是否删除这条评论？",
              '<div class="dialog-desc">删除后该评论及其回复将不再展示，且无法恢复。</div>',
              "删除", async () => {
                try {
                  const resp = await fetch("/api/comments/" + cid, { method: "DELETE" });
                  if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || "删除失败");
                  CHALA.toast("已删除");
                  item.remove();
                } catch (e) { CHALA.toast("删除失败：" + e.message); }
              });
            return;
          }
          try {
            const res = await CHALA.postForm(`/api/comments/${cid}/vote`, { kind: act });
            item.querySelector(".cm-like b").textContent = res.likes;
            item.querySelector(".cm-like").classList.toggle("on", !!res.on && act === "like");
            if (act === "heart") {
              CHALA.openReportDialog("comment", cid);
            }
          } catch (e) { CHALA.toast(e.message || "操作失败"); }
        };
      });
    };
    loadComments();
    CHALA.get(`/api/comments/mentions?target_type=${kind}&target_id=${id}`).then((rows) => { mentionsPool = rows; }).catch(() => {});

    // ---------- 底部：按钮 ↔ 输入框 切换（IntersectionObserver） ----------
    const actionBar = document.getElementById("actionBar");
    const composer = document.getElementById("commentComposer");
    const cmTitle = document.getElementById("cmTitle");
    const commentSection = document.getElementById("commentSection");
    // ---------- 评论区随页面整体滚动；只做底部按钮/输入框切换 + 长条淡入 ----------
    const syncCommentMode = () => {
      const on = commentSection.getBoundingClientRect().top < innerHeight * 0.35;
      document.body.classList.toggle("comment-mode", on);
      document.documentElement.classList.toggle("cm-white", on);
      actionBar.classList.toggle("fade-out", on);
      composer.classList.toggle("fade-in", on);
    };
    window.addEventListener("scroll", syncCommentMode, { passive: true });
    syncCommentMode();

    // 发布评论
    const input = document.getElementById("cmInput");
    let selectedMentions = new Set();
    let replyToId = 0;
    let replyToCommentId = 0;
    let replyToNick = "";
    // contenteditable 工具：@昵称是不可编辑的原子节点（光标进不去、退格整体删、整体发蓝）
    const mentionAtomHTML = (nick) => `<span class="mention-atom" contenteditable="false" data-nick="${CHALA.esc(nick)}">@${CHALA.esc(nick)}&nbsp;</span>`;
    const cmText = () => {
      let s = "";
      const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) { s += node.nodeValue; return; }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.classList && node.classList.contains("mention-atom")) {
          s += "@" + (node.dataset.nick || node.textContent.replace(/^@/, "")).replace(/\u00a0/g, "") + " ";
          return;
        }
        node.childNodes.forEach(walk);
      };
      input.childNodes.forEach(walk);
      return s.replace(/\u00a0/g, " ").trim();
    };
    const placeCaretEnd = () => {
      const r = document.createRange();
      r.selectNodeContents(input);
      r.collapse(false);
      const s = window.getSelection();
      s.removeAllRanges(); s.addRange(r);
    };
    const insertAtCaret = (html) => {
      input.focus();
      const s = window.getSelection();
      const r = s.rangeCount ? s.getRangeAt(0) : document.createRange();
      if (!input.contains(r.commonAncestorContainer)) { r.selectNodeContents(input); r.collapse(false); }
      r.deleteContents();
      const frag = r.createContextualFragment(html);
      const last = frag.lastChild;
      r.insertNode(frag);
      if (last) { r.setStartAfter(last); r.collapse(true); s.removeAllRanges(); s.addRange(r); }
    };
    const clearCm = () => { input.innerHTML = ""; };
    // @ 原子节点整体删除：同步选中态、光标落回有效位置，避免原生删除把焦点弄丢导致移动端键盘不弹
    const isAtom = (n) => !!n && n.nodeType === Node.ELEMENT_NODE && n.classList.contains("mention-atom");
    const atomFromNode = (n) => {
      while (n && n !== input) { if (isAtom(n)) return n; n = n.parentNode; }
      return null;
    };
    const atomUid = (atom) => {
      const hit = mentionsPool.find((m) => (m.nickname || "匿名") === atom.dataset.nick);
      return hit ? hit.uid : "";
    };
    let lastManualDelete = 0;
    const removeAtom = (atom) => {
      const uid = atomUid(atom);
      if (uid) selectedMentions.delete(uid);
      let idx = 0;
      for (let n = input.firstChild; n && n !== atom; n = n.nextSibling) idx++;
      atom.remove();
      const chip = [...document.querySelectorAll(".mention-chip")].find((c) => c.dataset.uid === uid);
      if (chip) chip.classList.remove("on");
      input.focus();
      const r = document.createRange();
      const ref = input.childNodes[idx];
      if (ref) r.setStartBefore(ref); else r.selectNodeContents(input);
      r.collapse(true);
      const s = window.getSelection();
      s.removeAllRanges(); s.addRange(r);
      lastManualDelete = Date.now();
    };
    const neighborAtom = (node, offset, backward) => {
      if (node === input) {
        const n = input.childNodes[backward ? offset - 1 : offset];
        return isAtom(n) ? n : null;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        if (backward && offset > 0) return null;
        if (!backward && offset < node.nodeValue.length) return null;
        const n = backward ? node.previousSibling : node.nextSibling;
        return isAtom(n) ? n : null;
      }
      return null;
    };
    const rangeTouchesAtom = (r, atom) => {
      try { return r.intersectsNode(atom); }
      catch (_) {
        const nr = document.createRange(); nr.selectNode(atom);
        return r.compareBoundaryPoints(Range.END_TO_START, nr) < 0 && r.compareBoundaryPoints(Range.START_TO_END, nr) > 0;
      }
    };
    // 返回 true 表示已手动处理，调用方需 preventDefault
    const deleteByKey = (backward) => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !input.contains(sel.anchorNode)) return false;
      const r = sel.getRangeAt(0);
      if (!r.collapsed) {
        const atoms = [...input.querySelectorAll(".mention-atom")].filter((a) => rangeTouchesAtom(r, a));
        if (!atoms.length) return false;
        atoms.forEach(removeAtom);
        try { r.deleteContents(); } catch (_) {}
        return true;
      }
      const atom = atomFromNode(r.startContainer) || neighborAtom(r.startContainer, r.startOffset, backward);
      if (!atom) return false;
      removeAtom(atom);
      return true;
    };
    const renderMentionBar = () => {
      const bar = document.getElementById("mentionBar");
      // 被回复的人已在头部 @yy回复@xx 中出现，@ 列表里排除掉，避免重复
      const pool = mentionsPool.filter((m) => (m.nickname || "匿名") !== replyToNick);
      bar.innerHTML = pool.map((m) => {
        const nick = m.nickname || "匿名";
        const on = selectedMentions.has(m.uid) ? " on" : "";
        return `<button class="mention-chip${on}" data-uid="${CHALA.esc(m.uid)}" data-nick="${CHALA.esc(nick)}">
          ${CHALA.avatarFor(nick, 28, m.uid)}<span>${CHALA.esc(nick)}</span><small>${CHALA.esc(CHALA.shortRegion(m.region))}</small>
        </button>`;
      }).join("");
      bar.querySelectorAll(".mention-chip").forEach((chip) => {
        chip.onmousedown = (ev) => ev.preventDefault();
        chip.onclick = (ev) => {
          ev.preventDefault();
          const uid = chip.dataset.uid, nick = chip.dataset.nick;
          if (selectedMentions.has(uid)) {
            const atom = [...input.querySelectorAll(".mention-atom")].find((a) => a.dataset.nick === nick);
            if (atom) removeAtom(atom);
            else { selectedMentions.delete(uid); chip.classList.remove("on"); }
          } else {
            selectedMentions.add(uid);
            insertAtCaret(mentionAtomHTML(nick));
            chip.classList.add("on");
          }
        };
      });
    };
    document.getElementById("cmAtBtn").onmousedown = (e) => e.preventDefault();
    document.getElementById("cmAtBtn").onclick = (e) => {
      e.preventDefault();
      const bar = document.getElementById("mentionBar");
      const open = bar.classList.toggle("show");
      if (open) renderMentionBar();
      input.focus();
    };
    // 表情选择器（noto-top50 Unicode 码点 SVG）
    // 顺序严格来自 noto-top50.zip 内 SVG 列表
    const NOTO_EMOJI = [
      "1F389","1F446","1F447","1F44C","1F44D","1F44E","1F44F","1F494","1F496","1F499",
      "1F49A","1F4A9","1F4AA","1F4AF","1F525","1F600","1F602","1F603","1F604","1F605",
      "1F609","1F60A","1F60C","1F60D","1F60F","1F611","1F612","1F614","1F618","1F621",
      "1F622","1F62C","1F62D","1F631","1F633","1F644","1F64C","1F64F","1F914","1F91D",
      "1F923","1F929","1F970","1F973","1F97A","1F9E1","270C","2728","2764","2B50"
    ];
    const emojiChar = (hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch (_) { return ""; }
    };
    document.getElementById("cmEmojiBtn").onmousedown = (e) => e.preventDefault();
    document.getElementById("cmEmojiBtn").onclick = (e) => {
      e.preventDefault();
      const bar = document.getElementById("emojiBar");
      const open = bar.classList.toggle("show");
      if (!open) { input.focus(); return; }
      bar.innerHTML = NOTO_EMOJI.map((hex) =>
        `<button class="emoji-chip" data-hex="${hex}" type="button"><img src="/emoji/${hex}.svg" alt="表情"></button>`).join("");
      bar.querySelectorAll(".emoji-chip").forEach((chip) => {
        chip.onclick = (ev) => {
          ev.preventDefault();
          insertAtCaret(CHALA.esc(emojiChar(chip.dataset.hex)));
          bar.classList.remove("show");
        };
      });
    };
    const send = async () => {
      if (!CHALA.loggedIn()) { CHALA.toast("请先登录后再发表评论"); CHALA.openLoginSheet && CHALA.openLoginSheet(); return; }
      const text = cmText();
      if (!text) { CHALA.toast("写点什么再发吧"); return; }
      try {
        const res = await CHALA.postForm("/api/comments", {
          target_type: kind, target_id: id, text, uid: CHALA.uid,
          nickname: CHALA.nickname, region: CHALA.region,
          mentions: [...selectedMentions].join(","), parent_id: replyToId || 0,
          reply_to_id: replyToCommentId || 0,
        });
        clearCm(); selectedMentions.clear(); replyToId = 0; replyToCommentId = 0; replyToNick = "";
        document.getElementById("mentionBar").classList.remove("show");
        document.getElementById("emojiBar").classList.remove("show");
        CHALA.toast(res.status === "pending" ? "评论已发布（仅你可见）" : "评论已发布");
        loadComments();
      } catch (e) { CHALA.toast(e.message || "发布失败"); }
    };
    document.getElementById("cmSend").onclick = send;
    const MAX_CM_LEN = 500;
    let cmLimitToastAt = 0;
    const warnCmLimit = () => {
      if (Date.now() - cmLimitToastAt < 1500) return;
      cmLimitToastAt = Date.now();
      CHALA.toast("最多输入 500 字");
    };
    const enforceCmLimit = () => {
      let excess = cmText().length - MAX_CM_LEN;
      if (excess <= 0) return;
      const trimNode = (node) => {
        if (excess <= 0 || !node.parentNode) return;
        if (node.nodeType === Node.TEXT_NODE) {
          const n = Math.min(excess, node.nodeValue.length);
          node.nodeValue = node.nodeValue.slice(0, Math.max(0, node.nodeValue.length - n));
          excess -= n;
          if (!node.nodeValue) node.remove();
          return;
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.classList && node.classList.contains("mention-atom")) {
            const n = ("@" + (node.dataset.nick || "") + " ").length;
            if (n <= excess) { node.remove(); excess -= n; }
            return;
          }
          [...node.childNodes].reverse().forEach(trimNode);
          if (!node.childNodes.length) node.remove();
        }
      };
      [...input.childNodes].reverse().forEach(trimNode);
      placeCaretEnd();
      warnCmLimit();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); return; }
      if (e.key === "Backspace" || e.key === "Delete") {
        if (deleteByKey(e.key === "Backspace")) e.preventDefault();
      }
    });
    input.addEventListener("beforeinput", (e) => {
      const t = e.inputType || "";
      if (Date.now() - lastManualDelete < 80) { e.preventDefault(); return; }
      if (t.indexOf("insert") === 0) {
        const incoming = e.data || (e.dataTransfer ? e.dataTransfer.getData("text") : "");
        if (incoming && cmText().length + incoming.length > MAX_CM_LEN) {
          e.preventDefault(); warnCmLimit(); return;
        }
      }
      if (t === "deleteContentBackward" || t === "deleteContentForward" ||
          t === "deleteWordBackward" || t === "deleteWordForward" ||
          t === "deleteSoftLineBackward" || t === "deleteSoftLineForward") {
        if (deleteByKey(t.indexOf("Backward") >= 0)) e.preventDefault();
      }
    });
    input.addEventListener("input", enforceCmLimit);
    input.addEventListener("focus", () => document.body.classList.add("composer-focused"));
    input.addEventListener("mousedown", (e) => { if (atomFromNode(e.target)) e.preventDefault(); });

    // 底部操作栏：文案与金币奖励全部由服务端策略决定
    const recBtn = document.getElementById("btnRec");
    const txtBtn = document.getElementById("btnText");
    const pv = (key, def) => {
      const p = (CHALA._coinCache && CHALA._coinCache.policies) || {};
      return p[key] != null ? p[key] : def;
    };
    const firstVoice = () => ((lockState && lockState.voices && lockState.voices[0]) || null);
    const followMode = () => !!(firstVoice() && firstVoice().unlocked);
    const voiceAmount = () => {
      if (followMode()) return voiceCount <= 1 ? pv("follow_read_1", 2) : pv("follow_read_2plus", 1);
      if (voiceCount === 0) return pv("voice_upload_0", 5);
      if (voiceCount === 1) return pv("voice_upload_1", 3);
      if (voiceCount <= 3) return pv("voice_upload_2_3", 2);
      return pv("voice_upload_4plus", 1);
    };
    const textFilled = () => (myUploads.textScripts || []).length >= 3;
    const updateActionLabels = () => {
      const withCoin = (amount) => `<span class="coin-tight">${CHALA.coinSVG({ mini: true })}${amount}</span>`;
      recBtn.innerHTML = (followMode() ? "跟读kz语音" : "录kz语音") +
        (myUploads.audio ? "" : withCoin(`+${voiceAmount()}`));
      txtBtn.innerHTML = "补kz文字" +
        (textFilled() ? "" : withCoin(`+${pv("text_upload", 1)}`));
    };
    refreshLocks = async () => {
      try { lockState = await CHALA.get(`/api/audio/locks?target_type=${kind}&target_id=${id}`); } catch (e) {}
      const voices = (lockState && lockState.voices) || [];
      voiceByCid.clear();
      voices.forEach((v) => voiceByCid.set(String(v.cid), v));
      renderContribs();
      updateActionLabels();
    };
    let overwriteMode = false;
    const confirmOverwrite = (key, label, cb) => {
      if (!myUploads[key]) { overwriteMode = false; cb(); return; }
      CHALA.dialog("overwriteDialog", `您已上传${label}，是否覆盖`,
        '<div class="dialog-desc">覆盖后旧内容不再展示，赞数保留，不再重复发放金币。</div>', "确认", () => {
          overwriteMode = true;
          cb();
        });
    };
    const settle = async (key, cid, follow, scriptType) => {
      try {
        const res = await CHALA.postForm("/api/coins/reward-upload", {
          target_type: kind, target_id: id, kind: key, cid: cid || 0, follow: follow ? 1 : 0,
          script_type: scriptType || "",
        });
        CHALA.setCoins(res.coins);
        if (key === "text" && scriptType) {
          myUploads.textScripts = Array.from(new Set([...(myUploads.textScripts || []), scriptType]));
          myUploads.text = textFilled();
        } else {
          myUploads[key] = true;
        }
        updateActionLabels();
        return res;
      } catch (e) {
        CHALA.toast(e.message || "金币结算失败");
        return { amount: 0, coins: CHALA.coins() };
      }
    };
    const audioConfirm = async (blob) => {
      const path = kind === "entry" ? `/api/entries/${id}/audio` : `/api/dialogues/${id}/lines/0/contributions`;
      const follow = followMode();
      const fields = { uid: CHALA.uid, nickname: CHALA.nickname, region: CHALA.region, parent_id: 0,
        overwrite: (overwriteMode || follow) ? 1 : 0 };
      overwriteMode = false;
      fields.duration = Math.round((blob._chalaDuration || 0) * 100) / 100;
      if (kind === "entry") Object.assign(fields, { kind: "kk", kk_text: "" });
      else Object.assign(fields, { kind: "kk_audio", kk_text: "" });
      try {
        const res = await CHALA.postFile(path, fields, "audio", blob);
        CHALA.track("submit_audio", { target_type: kind, target_id: id });
        const reward = await settle("audio", res.id, follow);
        const fullUnlocked = reward.priorChoice === "unlock";
        const afterUpload = async () => { await refreshLocks(); location.reload(); };
        if (reward.already) {
          CHALA.showThanksSheet("submitThanksSheet", afterUpload,
            { choice: true, amount: reward.amount, already: true,
              priorChoice: reward.priorChoice, targetType: kind, targetId: id,
              unlockPrice: reward.unlockAllPrice });
        } else if (fullUnlocked) {
          CHALA.showThanksSheet("submitThanksSheet", afterUpload,
            { amount: reward.amount });
        } else {
          CHALA.showThanksSheet("submitThanksSheet", afterUpload,
            { choice: true, amount: reward.amount, targetType: kind, targetId: id,
              unlockPrice: reward.unlockAllPrice });
        }
      } catch (e) { CHALA.toast("提交失败：" + e.message); }
    };
    const textConfirm = async (text, scriptType) => {
      const duplicate = (myUploads.textScripts || []).includes(scriptType);
      const fields = { uid: CHALA.uid, nickname: CHALA.nickname, region: CHALA.region, parent_id: 0,
        overwrite: (overwriteMode || duplicate) ? 1 : 0, script_type: scriptType };
      overwriteMode = false;
      try {
        let res;
        if (kind === "entry") res = await CHALA.postForm(`/api/entries/${id}/text`, { ...fields, kind: "kk", kk_text: text });
        else res = await CHALA.postForm(`/api/dialogues/${id}/lines/0/contributions`, { ...fields, kind: "kk_text", kk_text: text });
        CHALA.track("submit_text", { target_type: kind, target_id: id });
        const reward = await settle("text", res.id, false, scriptType);
        scriptTab = scriptType;
        CHALA.showThanksSheet("submitThanksSheet", () => location.reload(),
          { amount: reward.amount, already: duplicate || !!reward.already });
      } catch (e) { CHALA.toast("提交失败：" + e.message); }
    };
    actionBar.style.display = "flex";
    updateActionLabels();
    recBtn.onclick = () => confirmOverwrite("audio", "语音", () => {
      CHALA.openRecordSheet(followMode() ? "跟读kz语音" : "录kz语音", audioConfirm,
        { myText: myUploads.myText || "", ...(followMode() ? { refVoice: firstVoice() } : {}) });
    });
    txtBtn.onclick = () => {
      const open = () => CHALA.openTextSheet("补kz文字", textConfirm, {
        myVoice: myUploads.myVoice || null,
        uploadedScripts: myUploads.textScripts || [],
      });
      if (textFilled()) confirmOverwrite("text", "文字", open);
      else { overwriteMode = false; open(); }
    };

    // 底部悬浮圆形“下一页”按钮（可拖动，位置记忆）
    const nextBtn = document.getElementById("nextWordBtn") || (() => {
      const b = document.createElement("button");
      b.id = "nextWordBtn"; b.className = "next-page-btn";
      b.innerHTML = '<span class="next-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v14"/><path d="m6 12 6 6 6-6"/></svg></span><span class="next-label">下一页</span>';
      main.appendChild(b); return b;
    })();
    let nextTarget = null;
    (() => {
      let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
      const KEY = "chala_nextbtn_pos";
      const clamp = (x, y) => {
        const w = innerWidth, h = innerHeight;
        return [Math.max(4, Math.min(x, w - nextBtn.offsetWidth - 4)), Math.max(4, Math.min(y, h - nextBtn.offsetHeight - 4))];
      };
      const apply = (x, y) => {
        nextBtn.style.left = x + "px"; nextBtn.style.top = y + "px";
        nextBtn.style.right = "auto"; nextBtn.style.bottom = "auto";
      };
      try {
        const p = JSON.parse(localStorage.getItem(KEY) || "null");
        if (p && typeof p.x === "number" && typeof p.y === "number") {
          const [x, y] = clamp(p.x, p.y); apply(x, y);
        }
      } catch (e) {}
      nextBtn.addEventListener("pointerdown", (e) => {
        dragging = true; moved = false;
        const r = nextBtn.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
        nextBtn.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      nextBtn.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
        const [x, y] = clamp(ox + dx, oy + dy); apply(x, y);
      });
      nextBtn.addEventListener("pointerup", (e) => {
        if (!dragging) return;
        dragging = false;
        try { localStorage.setItem(KEY, JSON.stringify({ x: parseFloat(nextBtn.style.left), y: parseFloat(nextBtn.style.top) })); } catch (err) {}
        if (moved) { e.preventDefault(); e.stopPropagation(); }
      });
      nextBtn.addEventListener("click", (e) => {
        if (moved) { moved = false; e.preventDefault(); e.stopPropagation(); return; }
        if (nextTarget) location.href = nextTarget;
      }, true);
    })();
    CHALA.dailyGet("/api/entries?limit=50", (rows) => {
      const pool = rows.filter((r) => String(r.id) !== String(id));
      const next = pool[Math.floor(Math.random() * pool.length)];
      if (next) nextTarget = "entry.html?id=" + next.id;
      else nextBtn.style.display = "none";
    }, { onError: () => { nextBtn.style.display = "none"; } });

    CHALA.clampTitles(main);
    CHALA.hideVeil();
  };
})();
