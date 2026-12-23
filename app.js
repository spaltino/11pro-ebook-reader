/* 11% e북 리더 — app.js (vanilla, IIFE) */
(function () {
  "use strict";

  var THEMES = {
    paper: { bg: "#FBF8F1", ink: "#1E1B17", sub: "#6B6357", accent: "#C2402B", rule: "#DDD4C4", noteBg: "#F2EDE1", noteBorder: "#D8CDB8", tableHead: "#EFE9DA", tableRow: "#F7F2E7", desk: "#E8E1D1" },
    sepia: { bg: "#F3E7CE", ink: "#3B2E1E", sub: "#7A684E", accent: "#9B4A2E", rule: "#D8C6A4", noteBg: "#E9DAB8", noteBorder: "#CDB88F", tableHead: "#E7D6B3", tableRow: "#EFE1C3", desk: "#E1D1AF" },
    dark: { bg: "#12110F", ink: "#E8E1D3", sub: "#A39A88", accent: "#DE7A5C", rule: "#3B352B", noteBg: "#1D1A16", noteBorder: "#40382C", tableHead: "#26221C", tableRow: "#191713", desk: "#090807" }
  };
  var LHS = [1.55, 1.7, 1.85, 2.0];
  var SESSION_SEC = 1800;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 저장 ---------- */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function lsJson(k) { try { var s = lsGet(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }

  /* ---------- 상태 ---------- */
  var settings = { theme: "paper", fs: 17, lh: 1.7 };
  (function () {
    var s = lsJson("e11.set");
    if (s && typeof s === "object") {
      if (THEMES[s.theme]) settings.theme = s.theme;
      if (typeof s.fs === "number" && s.fs >= 15 && s.fs <= 24) settings.fs = Math.round(s.fs);
      if (LHS.indexOf(s.lh) >= 0) settings.lh = s.lh;
    }
  })();

  var S = {
    screen: "auth", authed: false, base: null, manifest: null, code: "", shelf: null, bookId: null, serial: "",
    c: 0, p: 0, pages: [], chapter: null, left: SESSION_SEC, expired: false
  };
  var keyCache = {};
  var chCache = new Map();
  var layCache = new Map();
  var geo = null, dpr = 1, cv, ctx, busy = false, rafId = 0;
  var wmStr = "", dev = "", layoutReady = null, measureReady = false;

  /* ---------- 유틸 ---------- */
  function b64(s) {
    var bin = atob(s), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function mmss(s) { s = Math.max(0, s); return pad2(Math.floor(s / 60)) + ":" + pad2(s % 60); }
  function hex4(n) { var h = (n & 0xffff).toString(16).toUpperCase(); while (h.length < 4) h = "0" + h; return h; }
  function hash2(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return [h1 >>> 16, h2 >>> 16];
  }
  function deviceId() {
    var fp = "";
    try {
      var c = document.createElement("canvas"); c.width = 160; c.height = 40;
      var x = c.getContext("2d");
      x.textBaseline = "top"; x.font = "14px sans-serif"; x.fillStyle = "#f60"; x.fillRect(4, 4, 60, 20);
      x.fillStyle = "#069"; x.fillText("11PROTECTOR reader", 6, 8);
      fp = c.toDataURL();
    } catch (e) { fp = "x"; }
    var raw = [navigator.userAgent, screen.width + "x" + screen.height, navigator.language,
      (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return ""; } })(),
      window.devicePixelRatio || 1, fp].join("|");
    var h = hash2(raw);
    return "DEV-" + hex4(h[0]) + "-" + hex4(h[1]);
  }
  function nowStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  /* ---------- layout.js 로드 ---------- */
  function loadLayout() {
    return new Promise(function (res, rej) {
      if (window.E11Layout) return res();
      var s = document.createElement("script");
      s.src = "layout.js";
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error("layout")); };
      document.head.appendChild(s);
    });
  }

  /* ---------- 테마 ---------- */
  function applyTheme() {
    var t = THEMES[settings.theme], r = document.documentElement;
    r.setAttribute("data-theme", settings.theme);
    var st = r.style;
    st.setProperty("--bg", t.bg); st.setProperty("--ink", t.ink); st.setProperty("--sub", t.sub);
    st.setProperty("--accent", t.accent); st.setProperty("--rule", t.rule);
    var m = /^#(..)(..)(..)$/.exec(t.bg);
    st.setProperty("--chrome", "rgba(" + parseInt(m[1], 16) + "," + parseInt(m[2], 16) + "," + parseInt(m[3], 16) + ",.92)");
  }
  function saveSettings() { lsSet("e11.set", JSON.stringify(settings)); }
  function syncSettingsUI() {
    ["paper", "sepia", "dark"].forEach(function (t) {
      var b = document.querySelector('[data-test="theme-' + t + '"]');
      if (b) b.setAttribute("aria-pressed", String(settings.theme === t));
    });
    for (var i = 0; i < 4; i++) {
      var b2 = document.querySelector('[data-test="lh-' + i + '"]');
      if (b2) b2.setAttribute("aria-pressed", String(settings.lh === LHS[i]));
    }
    $("fsVal").textContent = settings.fs + "px";
    $("fsDec").disabled = settings.fs <= 15;
    $("fsInc").disabled = settings.fs >= 24;
  }

  /* ---------- 암호 ---------- */
  function normalizeCode(v) {
    var raw = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (raw.indexOf("11P") === 0) raw = raw.slice(3);
    return raw.slice(0, 8);
  }
  function formatCode(v) {
    var raw = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!raw) return "";
    if ("11P".indexOf(raw) === 0 && raw.length < 3) return raw; // 접두어 타이핑 중
    if (raw.indexOf("11P") === 0) raw = raw.slice(3);
    raw = raw.slice(0, 8);
    var out = "11P-" + raw.slice(0, 4);
    if (raw.length > 4) out += "-" + raw.slice(4);
    return out;
  }
  function fullCode(v) {
    var b = normalizeCode(v);
    return b.length === 8 ? "11P-" + b.slice(0, 4) + "-" + b.slice(4) : null;
  }
  function keyFor(base, env) {
    var id = env.salt + "|" + env.iter;
    if (keyCache[id]) return keyCache[id];
    var p = crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64(env.salt), iterations: env.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    keyCache[id] = p;
    p.catch(function () { delete keyCache[id]; });
    return p;
  }
  function decryptEnv(env, base) {
    return keyFor(base, env).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(env.iv) }, key, b64(env.ct));
    }).then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
  }
  function fetchEnv(url, noStore) {
    return fetch(url, noStore ? { cache: "no-store" } : undefined).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    });
  }
  function trySin(code) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return fetchEnv("data/shelf.enc", true).then(function (env) {
        keyCache = {};
        return decryptEnv(env, base);
      }).then(function (shelf) { return { base: base, shelf: shelf }; });
    });
  }

  /* ---------- URL 파라미터 ---------- */
  function urlParam(k) {
    try { return new URLSearchParams(location.search).get(k); } catch (e) { return null; }
  }
  function urlSerial() {
    var d = String(urlParam("serial") || "").replace(/\D/g, "");
    return d ? ("0000" + d).slice(-4) : "";
  }
  function urlBook() {
    var id = urlParam("book");
    if (!id || !S.shelf) return null;
    return S.shelf.books.some(function (b) { return b.id === id; }) ? id : null;
  }
  function overrideTarget() {
    if (!urlSerial() || !S.shelf || !S.shelf.books.length) return null;
    return urlParam("book") || S.shelf.books[0].id;
  }
  function serialFor(id) {
    var o = urlSerial();
    if (o && overrideTarget() === id) return o;
    var bk = S.shelf && S.shelf.books.filter(function (b) { return b.id === id; })[0];
    return (bk && bk.demo_serial) || "0000";
  }
  function posPct(id) {
    var p = lsJson("e11.pos." + id);
    return p && typeof p.pct === "number" ? p.pct : 0;
  }

  /* ---------- 인증 UI ---------- */
  function setAuthBusy(on) {
    var b = $("enter");
    b.disabled = on;
    b.textContent = on ? "여는 중…" : "서재 열기";
  }
  function authFail(silentStored, silent) {
    if (silentStored) lsDel("e11.code");
    if (!silent) {
      $("authErr").textContent = "접속 코드가 올바르지 않습니다.";
      var c = $("code");
      c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake");
      setTimeout(function () { c.classList.remove("shake"); }, 600);
    }
  }
  var authBusy = false;
  function submitAuth(auto) {
    if (authBusy) return Promise.resolve();
    var code = fullCode($("code").value);
    if (!code) {
      if (!auto) authFail(false, false);
      return Promise.resolve();
    }
    authBusy = true; setAuthBusy(true);
    if (!auto) $("authErr").textContent = "";
    return layoutReady.then(function () { return trySin(code); }).then(function (r) {
      S.base = r.base; S.shelf = r.shelf; S.code = code; S.authed = true;
      if ($("remember").checked) lsSet("e11.code", code); else lsDel("e11.code");
      authBusy = false; setAuthBusy(false);
      startSession();
      var ub = urlBook();
      if (ub) return openBook(ub, true);
      showShelf();
      return null;
    }, function (err) {
      authBusy = false; setAuthBusy(false);
      var wrong = !err || err.name === "OperationError" || err.name === "SyntaxError" || err.name === "InvalidCharacterError";
      if (wrong) authFail(auto, auto);
      else if (!auto) { $("authErr").textContent = "문제가 발생했습니다. 잠시 후 다시 시도해 주세요."; }
    });
  }
  function clearCanvas() {
    if (cv && ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); }
  }
  function showAuth() {
    S.screen = "auth"; S.authed = false; S.base = null; S.shelf = null; S.manifest = null; S.bookId = null; S.serial = "";
    S.chapter = null; S.pages = [];
    keyCache = {}; chCache.clear(); layCache.clear();
    S.expired = false;
    ["expired", "privacy", "loading"].forEach(function (id) { $(id).classList.remove("on"); });
    closeToc(); closeSet();
    $("reader").classList.remove("on");
    $("shelf").classList.remove("on");
    $("auth").classList.add("on");
    clearCanvas();
    var rc = lsGet("e11.code");
    if (rc) $("code").value = formatCode(rc);
    $("remember").checked = !!rc;
    $("authErr").textContent = "";
    setAuthBusy(false);
  }

  /* ---------- 서재 ---------- */
  function showShelf() {
    S.screen = "shelf";
    closeToc(); closeSet();
    $("reader").classList.remove("on");
    $("auth").classList.remove("on");
    $("shelf").classList.add("on");
    clearCanvas();
    chCache.clear(); layCache.clear();
    S.chapter = null; S.pages = []; S.manifest = null; S.bookId = null; S.serial = "";
    renderShelf();
  }
  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function renderShelf() {
    var list = $("shelfList"); list.textContent = "";
    if (!S.shelf) return;
    S.shelf.books.forEach(function (b) {
      var pos = lsJson("e11.pos." + b.id), pct = posPct(b.id), has = !!pos;
      var card = mk("article", "book-card");
      card.setAttribute("data-test", "book-card"); card.setAttribute("data-book", b.id);
      var cov = mk("div", "book-cover"), img = new Image();
      img.alt = ""; img.draggable = false; img.src = b.cover.src;
      var badge = mk("span", "badge", "#" + serialFor(b.id) + "번째 정품");
      badge.setAttribute("data-test", "serial-badge");
      cov.appendChild(img); cov.appendChild(badge);
      var info = mk("div", "book-info");
      info.appendChild(mk("h2", "book-title", "《" + b.title + "》"));
      info.appendChild(mk("p", "book-sub", b.subtitle || ""));
      info.appendChild(mk("p", "book-meta", (b.authors || []).join(", ") + " · " + b.publisher + " · " + b.edition));
      var prog = mk("div", "book-prog"), bar = mk("div", "bar"), fill = document.createElement("i");
      fill.style.width = pct + "%"; bar.appendChild(fill);
      prog.appendChild(bar); prog.appendChild(mk("span", "pct", pct + "%"));
      if (!has) prog.hidden = true;
      info.appendChild(prog);
      var act = mk("div", "book-actions");
      if (has) {
        var r = mk("button", "btn primary", "계속 읽기"); r.type = "button"; r.setAttribute("data-test", "open-resume");
        r.addEventListener("click", function (e) { e.stopPropagation(); openBook(b.id, true); });
        act.appendChild(r);
      }
      var st = mk("button", "btn " + (has ? "ghost" : "primary"), "처음부터 읽기"); st.type = "button"; st.setAttribute("data-test", "open-start");
      st.addEventListener("click", function (e) { e.stopPropagation(); openBook(b.id, false); });
      act.appendChild(st);
      info.appendChild(act);
      card.appendChild(cov); card.appendChild(info);
      list.appendChild(card);
    });
    var note = "정품 인증은 11Protector 앱에서 숨은코드를 스캔한 뒤 발급되는 1회성 서명 토큰으로 확인합니다. 이 화면은 데모 모드입니다.";
    var ot = overrideTarget();
    if (ot) note += " · 데모 시리얼 미리보기: #" + serialFor(ot);
    $("shelfNote").textContent = note;
    updateLeft();
  }

  /* ---------- 캔버스/지오메트리 ---------- */
  function computeGeo() {
    var W = window.innerWidth;
    var H = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    W = Math.round(W); H = Math.round(H);
    var g = { W: W, H: H, fs: settings.fs, lh: settings.lh };
    if (W <= 520) {
      g.colX = 26; g.colW = W - 52; g.top = 62; g.bottom = H - 78;
    } else {
      g.colW = Math.min(W - 96, 660); g.colX = (W - g.colW) / 2; g.top = 74; g.bottom = H - 84;
    }
    g.colH = g.bottom - g.top;
    return g;
  }
  function sizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    cv.style.width = geo.W + "px"; cv.style.height = geo.H + "px";
    cv.width = Math.round(geo.W * dpr); cv.height = Math.round(geo.H * dpr);
  }
  function ensureMeasure() {
    if (measureReady) return;
    var m = document.createElement("canvas").getContext("2d");
    window.E11Layout.setContext(m);
    measureReady = true;
  }

  /* ---------- 챕터 로드 / 레이아웃 ---------- */
  function loadChapter(i) {
    if (chCache.has(i)) {
      var hit = chCache.get(i); chCache.delete(i); chCache.set(i, hit);
      return Promise.resolve(hit);
    }
    var meta = S.manifest.chapters[i];
    var base = S.base;
    return fetchEnv(meta.file).then(function (env) { return decryptEnv(env, base); }).then(function (ch) {
      var imgs = ch.images || {}, jobs = [];
      Object.keys(imgs).forEach(function (name) {
        var o = imgs[name], el = new Image();
        el.src = o.src;
        o.el = el;
        jobs.push(el.decode ? el.decode().catch(function () { }) : Promise.resolve());
      });
      return Promise.all(jobs).then(function () {
        if (S.base !== base) throw new Error("locked");
        chCache.set(i, ch);
        while (chCache.size > 4) {
          var oldest = chCache.keys().next().value;
          chCache.delete(oldest);
        }
        return ch;
      });
    });
  }
  function layKey(ch) {
    return [ch.i, geo.W, geo.H, settings.fs, settings.lh, settings.theme].join("|");
  }
  function layoutOf(ch) {
    var k = layKey(ch);
    if (layCache.has(k)) return layCache.get(k);
    ensureMeasure();
    var res = window.E11Layout.paginate(ch, geo, THEMES[settings.theme]);
    if (!res.pages.length) res.pages.push({ ops: [], anchors: [], b: 0 });
    layCache.set(k, res);
    while (layCache.size > 6) layCache.delete(layCache.keys().next().value);
    return res;
  }
  function pickPage(pages, o) {
    var i;
    if (o.last) return pages.length - 1;
    if (o.a) {
      for (i = 0; i < pages.length; i++) if (pages[i].anchors && pages[i].anchors.indexOf(o.a) >= 0) return i;
    }
    if (typeof o.p === "number" && pages[o.p] && (o.b == null || pages[o.p].b === o.b)) return o.p;
    if (typeof o.b === "number") {
      var maxB = -1;
      for (i = 0; i < pages.length; i++) if (pages[i].b <= o.b && pages[i].b > maxB) maxB = pages[i].b;
      if (maxB >= 0) for (i = 0; i < pages.length; i++) if (pages[i].b === maxB) return i;
    }
    return Math.min(Math.max(o.p || 0, 0), pages.length - 1);
  }

  var loadingTimer = 0;
  function showLoading() {
    clearTimeout(loadingTimer);
    var l = $("loading"); l.textContent = "복호화 중…"; l.classList.add("on");
  }
  function hideLoading() { $("loading").classList.remove("on"); }
  function loadError(e) {
    if (e && e.message === "locked") { hideLoading(); return; }
    var l = $("loading");
    l.textContent = "문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";
    l.classList.add("on");
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(function () { l.classList.remove("on"); l.textContent = "복호화 중…"; }, 2800);
  }

  /* o: {a, p, b, last} */
  function openAt(c, o) {
    if (!S.manifest || c < 0 || c >= S.manifest.chapters.length) return Promise.resolve(false);
    if (busy || S.expired) return Promise.resolve(false);
    busy = true;
    var cached = chCache.has(c);
    if (!cached) showLoading();
    return loadChapter(c).then(function (ch) {
      var lay = layoutOf(ch);
      S.c = c; S.chapter = ch; S.pages = lay.pages;
      S.p = pickPage(lay.pages, o || {});
      savePos(); updateUI(); render();
      hideLoading();
      return true;
    }).catch(function (e) { loadError(e); return false; })
      .then(function (r) { busy = false; return r; });
  }

  /* ---------- 위치/진행 ---------- */
  function savePos() {
    var pg = S.pages[S.p];
    if (!pg) return;
    if (!S.bookId) return;
    lsSet("e11.pos." + S.bookId, JSON.stringify({ c: S.c, b: pg.b, a: (pg.anchors && pg.anchors[0]) || null, p: S.p, t: Date.now(), pct: percent() }));
  }
  function percent() {
    var m = S.manifest;
    if (!m || !S.pages.length) return 0;
    var sum = 0;
    for (var i = 0; i < S.c; i++) sum += m.chapters[i].chars || 0;
    var cc = m.chapters[S.c].chars || 0;
    var v = (sum + cc * ((S.p + 1) / S.pages.length)) / (m.chars || 1) * 100;
    return Math.max(0, Math.min(100, Math.floor(v)));
  }
  function chTitleStr() {
    var m = S.manifest && S.manifest.chapters[S.c];
    if (!m) return "";
    return (m.label ? m.label + " · " : "") + m.title;
  }
  function updateLeft() { var t = "남은 시간 " + mmss(S.left); $("left").textContent = t; $("shelfLeft").textContent = t; }
  function updateUI() {
    if (!S.manifest) return;
    var pc = percent();
    $("pos").textContent = (S.p + 1) + " / " + S.pages.length + " · " + pc + "%";
    $("pbarFill").style.width = pc + "%";
    $("pbar").setAttribute("aria-valuenow", String(pc));
    $("chTitle").textContent = chTitleStr();
    $("btnPrev").disabled = (S.c === 0 && S.p === 0);
    $("btnNext").disabled = (S.c === S.manifest.chapters.length - 1 && S.p === S.pages.length - 1);
    updateLeft();
  }
  function setPage(p) {
    if (p < 0 || p >= S.pages.length) return;
    S.p = p; savePos(); updateUI(); render();
  }
  function next() {
    if (!S.authed || S.expired) return Promise.resolve(false);
    if (busy) return Promise.resolve(false);
    if (S.p + 1 < S.pages.length) { setPage(S.p + 1); return Promise.resolve(true); }
    return openAt(S.c + 1, { p: 0 });
  }
  function prev() {
    if (!S.authed || S.expired) return Promise.resolve(false);
    if (busy) return Promise.resolve(false);
    if (S.p > 0) { setPage(S.p - 1); return Promise.resolve(true); }
    return openAt(S.c - 1, { last: true });
  }
  function gotoAnchor(a) {
    for (var i = 0; i < S.pages.length; i++) {
      if (S.pages[i].anchors && S.pages[i].anchors.indexOf(a) >= 0) { setPage(i); return true; }
    }
    return false;
  }
  function go(i, anchor) {
    i = +i;
    if (anchor) return openAt(i, { a: anchor });
    return openAt(i, { p: 0 });
  }

  /* ---------- 재레이아웃 ---------- */
  function relayout() {
    if (!S.chapter || !S.pages.length) { render(); return; }
    var old = S.pages[S.p] || {};
    var o = { a: old.anchors && old.anchors[0], b: old.b, p: 0 };
    var lay = layoutOf(S.chapter);
    S.pages = lay.pages;
    S.p = pickPage(lay.pages, o);
    savePos(); updateUI(); render();
  }
  function setTheme(t) {
    if (!THEMES[t]) return;
    settings.theme = t; saveSettings(); applyTheme(); syncSettingsUI(); relayout();
  }
  function setFs(n) {
    n = Math.max(15, Math.min(24, Math.round(+n)));
    if (!isFinite(n)) return;
    settings.fs = n; geo.fs = n; saveSettings(); syncSettingsUI(); relayout();
  }
  function setLh(v) {
    if (typeof v === "number" && LHS.indexOf(v) < 0 && v >= 0 && v <= 3 && v % 1 === 0) v = LHS[v];
    if (LHS.indexOf(v) < 0) return;
    settings.lh = v; geo.lh = v; saveSettings(); syncSettingsUI(); relayout();
  }

  /* ---------- 렌더 ---------- */
  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = 0; render(); });
  }
  function render() {
    if (!ctx || S.screen !== "reader") return;
    var t = THEMES[settings.theme], F = window.E11Layout.FONT, W = geo.W, H = geo.H;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = t.bg; ctx.fillRect(0, 0, W, H);
    if (W > 720) {
      var sx = geo.colX - 64, sw = geo.colW + 128, sy = 54, sh = H - 54 - 58;
      ctx.fillStyle = t.desk || t.bg; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 6;
      ctx.fillStyle = t.bg; ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(sx, sy, sw, sh, 6); else ctx.rect(sx, sy, sw, sh);
      ctx.fill(); ctx.restore();
      ctx.strokeStyle = t.rule; ctx.lineWidth = 1; ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
    }
    var pg = S.pages[S.p];
    if (pg) {
      var ops = pg.ops, imgs = (S.chapter && S.chapter.images) || {};
      ctx.textBaseline = "alphabetic";
      for (var i = 0; i < ops.length; i++) {
        var o = ops[i], j;
        switch (o.k) {
          case "text":
            ctx.font = o.weight + " " + o.size + "px " + F;
            ctx.textAlign = o.align || "left";
            ctx.fillStyle = o.color;
            ctx.fillText(o.s, o.x, o.y);
            break;
          case "words":
            ctx.font = o.weight + " " + o.size + "px " + F;
            ctx.textAlign = "left";
            ctx.fillStyle = o.color;
            for (j = 0; j < o.parts.length; j++) ctx.fillText(o.parts[j][1], o.parts[j][0], o.y);
            break;
          case "rect":
            ctx.beginPath();
            if (o.r && ctx.roundRect) ctx.roundRect(o.x, o.y, o.w, o.h, o.r); else ctx.rect(o.x, o.y, o.w, o.h);
            if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
            if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.lw || 1; ctx.stroke(); }
            break;
          case "line":
            ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2);
            ctx.strokeStyle = o.color; ctx.lineWidth = o.lw || 1; ctx.stroke();
            break;
          case "img":
            var im = imgs[o.name];
            if (im && im.el && im.el.complete && im.el.naturalWidth) ctx.drawImage(im.el, o.x, o.y, o.w, o.h);
            break;
        }
      }
      pageChrome(t, F);
    }
    watermark(F);
  }
  function ellipsize(s, maxW) {
    if (ctx.measureText(s).width <= maxW) return s;
    var lo = 0, hi = s.length;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid) + "…").width <= maxW) lo = mid; else hi = mid - 1;
    }
    return s.slice(0, lo) + "…";
  }
  function pageChrome(t, F) {
    var fs = settings.fs, mobile = geo.W <= 520;
    ctx.fillStyle = t.sub; ctx.textBaseline = "alphabetic";
    var yb = geo.bottom + 22;
    ctx.font = "400 " + (fs * 0.62) + "px " + F;
    ctx.textAlign = "left";
    ctx.fillText(S.manifest.footer || ("《" + S.manifest.book.title + "》 1교"), geo.colX, yb);
    ctx.textAlign = "right";
    ctx.fillText("이 장 " + (S.p + 1) + "/" + S.pages.length, geo.colX + geo.colW, yb);
  }
  function wmLabel() { return "#" + S.serial + "번째 정품 · " + dev + " · " + wmStr; }
  function watermark(F) {
    if (!S.manifest) return;
    var label = wmLabel();
    var W = geo.W, H = geo.H, diag = Math.sqrt(W * W + H * H);
    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.fillStyle = THEMES[settings.theme].ink;
    ctx.font = "500 12px " + F; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.translate(W / 2, H / 2); ctx.rotate(-30 * Math.PI / 180);
    var n = 0;
    for (var y = -diag / 2; y < diag / 2; y += 170, n++) {
      for (var x = -diag / 2 + (n % 2) * 130; x < diag / 2; x += 260) ctx.fillText(label, x, y);
    }
    ctx.restore();
  }

  /* ---------- 목차 ---------- */
  var tocItems = [];
  function buildToc() {
    var list = $("tocList"); list.textContent = ""; tocItems = [];
    (function walk(nodes, depth) {
      nodes.forEach(function (n) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "toc-item";
        b.setAttribute("data-test", "toc-item");
        b.setAttribute("data-depth", String(Math.min(2, n.d != null ? n.d : depth)));
        b.setAttribute("data-c", String(n.c));
        b.setAttribute("data-a", n.a || "");
        b.setAttribute("data-t", n.t);
        b.textContent = n.t;
        b.addEventListener("click", function () {
          closeToc();
          go(n.c, n.a || null);
        });
        list.appendChild(b); tocItems.push({ el: b, c: n.c, a: n.a || null });
        if (n.children && n.children.length) walk(n.children, depth + 1);
      });
    })(S.manifest.toc || [], 0);
  }
  function markCurToc() {
    var best = null, bestP = -1, fallback = null;
    tocItems.forEach(function (it) {
      it.el.classList.remove("cur");
      if (it.c < S.c || (it.c === S.c && true)) fallback = it;
      if (it.c !== S.c) return;
      var pi = 0;
      if (it.a) {
        pi = -1;
        for (var i = 0; i < S.pages.length; i++) if (S.pages[i].anchors && S.pages[i].anchors.indexOf(it.a) >= 0) { pi = i; break; }
      }
      if (pi >= 0 && pi <= S.p && pi >= bestP) { best = it; bestP = pi; }
    });
    var cur = best || fallback;
    if (cur) {
      cur.el.classList.add("cur");
      try { cur.el.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ }
    }
  }
  function openToc() {
    if (!S.authed) return;
    closeSet();
    $("scrim").classList.add("on"); $("tocDrawer").classList.add("on");
    markCurToc();
  }
  function closeToc() {
    $("tocDrawer").classList.remove("on");
    if (!$("setSheet").classList.contains("on")) $("scrim").classList.remove("on");
  }
  function openSet() {
    if (!S.authed) return;
    closeToc();
    syncSettingsUI();
    $("scrim").classList.add("on"); $("setSheet").classList.add("on");
  }
  function closeSet() {
    $("setSheet").classList.remove("on");
    if (!$("tocDrawer").classList.contains("on")) $("scrim").classList.remove("on");
  }

  /* ---------- 세션 ---------- */
  function startSession() {
    S.left = SESSION_SEC; S.expired = false;
    wmStr = nowStr();
    $("expired").classList.remove("on");
    updateLeft();
  }
  function expire() {
    S.expired = true;
    $("expired").classList.add("on");
    var keep = S.chapter ? S.chapter.i : -1;
    Array.from(chCache.keys()).forEach(function (k) { if (k !== keep) chCache.delete(k); });
  }
  function tick() {
    if (!S.authed || (S.screen !== "shelf" && S.screen !== "reader")) return;
    var w = nowStr();
    if (w !== wmStr && !S.expired) { wmStr = w; if (S.screen === "reader") scheduleRender(); }
    if (document.hidden || S.expired) return;
    S.left--; updateLeft();
    if (S.left <= 0) { S.left = 0; updateLeft(); expire(); }
  }
  function extend() {
    var rc = S.code || lsGet("e11.code");
    if (!rc) { showAuth(); return Promise.resolve(false); }
    return trySin(rc).then(function (r) {
      S.base = r.base; S.shelf = r.shelf; S.code = rc;
      startSession();
      if (S.screen === "reader") { scheduleRender(); updateUI(); }
      else if (S.screen === "shelf") renderShelf();
      return true;
    }, function (err) {
      lsDel("e11.code");
      showAuth();
      return false;
    });
  }
  function relock() {
    lsDel("e11.code");
    showAuth();
  }

  /* ---------- 책 열기 ---------- */
  function openBook(id, resume) {
    if (!S.authed || !S.shelf || !S.base || S.expired) return Promise.resolve(false);
    if (!S.shelf.books.some(function (b) { return b.id === id; })) return Promise.resolve(false);
    var base = S.base;
    showLoading();
    return fetchEnv("data/" + id + "/manifest.enc", true).then(function (env) {
      return decryptEnv(env, base);
    }).then(function (m) {
      if (S.base !== base) throw new Error("locked");
      S.manifest = m; S.bookId = id; S.serial = serialFor(id);
      chCache.clear(); layCache.clear(); S.chapter = null; S.pages = [];
      buildToc();
      S.screen = "reader";
      $("shelf").classList.remove("on");
      $("reader").classList.add("on");
      applyTheme(); syncSettingsUI();
      return (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).catch(function () { });
    }).then(function () {
      geo = computeGeo(); sizeCanvas(); ensureMeasure();
      if (id === "magam" && !lsGet("e11.pos.magam") && lsGet("e11.pos")) lsSet("e11.pos.magam", lsGet("e11.pos"));
      var pos = resume ? lsJson("e11.pos." + id) : null, n = S.manifest.chapters.length;
      var o = { p: 0 }, c = 0;
      if (pos && typeof pos.c === "number" && pos.c >= 0 && pos.c < n) {
        c = pos.c; o = { p: pos.p, b: pos.b, a: null };
      }
      return openAt(c, o);
    }).catch(function (e) { loadError(e); return false; });
  }

  /* ---------- 이벤트 ---------- */
  var resizeT = 0;
  function onResize() {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () {
      if (!geo || S.screen !== "reader") return;
      geo = computeGeo(); sizeCanvas(); relayout();
    }, 150);
  }

  function wire() {
    var code = $("code");
    code.removeAttribute("maxlength");
    code.addEventListener("input", function () {
      var f = formatCode(code.value);
      if (f !== code.value) code.value = f;
      $("authErr").textContent = "";
    });
    $("enter").addEventListener("click", function () { submitAuth(false); });
    code.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); submitAuth(false); } });

    $("btnPrev").addEventListener("click", prev);
    $("btnNext").addEventListener("click", next);
    $("btnShelf").addEventListener("click", function () { savePos(); showShelf(); });
    $("shelfRelock").addEventListener("click", relock);
    $("btnToc").addEventListener("click", openToc);
    $("tocClose").addEventListener("click", closeToc);
    $("btnSet").addEventListener("click", openSet);
    $("setClose").addEventListener("click", closeSet);
    $("scrim").addEventListener("click", function () { closeToc(); closeSet(); });
    ["paper", "sepia", "dark"].forEach(function (t) {
      document.querySelector('[data-test="theme-' + t + '"]').addEventListener("click", function () { setTheme(t); });
    });
    for (var i = 0; i < 4; i++) (function (k) {
      document.querySelector('[data-test="lh-' + k + '"]').addEventListener("click", function () { setLh(LHS[k]); });
    })(i);
    $("fsDec").addEventListener("click", function () { setFs(settings.fs - 1); });
    $("fsInc").addEventListener("click", function () { setFs(settings.fs + 1); });
    $("btnExtend").addEventListener("click", extend);
    $("btnRelock").addEventListener("click", relock);

    // 탭 영역 / 스와이프
    var tx = 0, ty = 0, swiped = false;
    cv.addEventListener("click", function (e) {
      if (swiped) { swiped = false; return; }
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left;
      if (x < r.width * 0.28) prev(); else if (x > r.width * 0.72) next();
    });
    cv.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) return;
      tx = e.touches[0].clientX; ty = e.touches[0].clientY; swiped = false;
    }, { passive: true });
    cv.addEventListener("touchend", function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - tx, dy = t.clientY - ty;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        swiped = true;
        if (dx < 0) next(); else prev();
        setTimeout(function () { swiped = false; }, 400);
      }
    }, { passive: true });

    window.addEventListener("resize", onResize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", onResize);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeToc(); closeSet(); return; }
      if (S.screen === "reader" && e.target !== code && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !$("tocDrawer").classList.contains("on") && !$("setSheet").classList.contains("on")) {
        if (e.key === "ArrowRight" || e.key === "PageDown") next();
        else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
      }
    });
  }

  function guard() {
    ["contextmenu", "selectstart", "dragstart", "copy", "cut"].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        if (e.target === $("code") && (ev === "contextmenu" || ev === "selectstart")) return;
        e.preventDefault();
      });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "F12") { e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && ["c", "x", "s", "p", "u", "a"].indexOf(String(e.key).toLowerCase()) >= 0) {
        if (e.target === $("code")) return;
        e.preventDefault();
      }
    });
    try { window.print = function () { }; } catch (e) { /* ignore */ }
    var pv = $("privacy");
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { if (S.screen !== "auth") pv.classList.add("on"); } else pv.classList.remove("on");
    });
    window.addEventListener("beforeprint", function () { if (S.screen !== "auth") pv.classList.add("on"); });
    window.addEventListener("afterprint", function () { pv.classList.remove("on"); });
    window.addEventListener("blur", function () { if (S.screen !== "auth") pv.classList.add("on"); });
    window.addEventListener("focus", function () { pv.classList.remove("on"); });
  }

  /* ---------- 테스트 훅 ---------- */
  window.__e11 = {
    state: function () {
      var pg = S.pages[S.p];
      return {
        screen: S.screen, authed: S.authed, book: S.bookId, serial: S.serial,
        wm: S.manifest ? wmLabel() : "", shelfCount: S.shelf ? S.shelf.books.length : 0, chapter: S.c, page: S.p, pages: S.pages.length,
        anchors: pg && pg.anchors ? pg.anchors.slice() : [],
        fs: settings.fs, lh: settings.lh, theme: settings.theme, left: S.left,
        percent: S.manifest ? percent() : 0, title: S.manifest ? chTitleStr() : "",
        chars: S.manifest ? S.manifest.chars : 0
      };
    },
    shelfInfo: function () {
      if (!S.shelf) return [];
      return S.shelf.books.map(function (b) {
        var card = document.querySelector('[data-test="book-card"][data-book="' + b.id + '"]');
        var im = card && card.querySelector("img");
        return { id: b.id, title: b.title, serial: serialFor(b.id), badge: "#" + serialFor(b.id) + "번째 정품",
          pct: posPct(b.id) || 0, hasProgress: !!lsJson("e11.pos." + b.id), coverOk: !!(im && im.complete && im.naturalWidth > 0) };
      });
    },
    openBook: openBook, showShelf: showShelf, setLeft: function (n) { S.left = n; updateLeft(); },
    go: go, gotoAnchor: gotoAnchor, setTheme: setTheme, setFs: setFs, setLh: setLh,
    next: next, prev: prev, unlockSession: extend, setPage: setPage,
    pageInfo: function () {
      var pg = S.pages[S.p], kinds = {}, imgs = [], maxY = 0, minY = 1e9, minX = 1e9, maxX = 0, note = 0;
      if (pg) pg.ops.forEach(function (o) {
        kinds[o.k] = (kinds[o.k] || 0) + 1;
        if (o.k === "rect" && o.r) note++;
        if (o.k === "img") imgs.push(o.name);
        var y2 = o.y != null ? o.y + (o.h || 0) : (o.y1 != null ? Math.max(o.y1, o.y2) : 0);
        var y1 = o.y != null ? o.y : (o.y1 != null ? Math.min(o.y1, o.y2) : 0);
        if (y2 > maxY) maxY = y2; if (y1 < minY) minY = y1;
        if (o.x != null) { if (o.x < minX) minX = o.x; if (o.x + (o.w || 0) > maxX) maxX = o.x + (o.w || 0); }
      });
      return { kinds: kinds, imgs: imgs, note: note, anchors: pg ? pg.anchors.slice() : [], b: pg ? pg.b : -1, ops: pg ? pg.ops.length : 0, first: pg ? !!pg.first : false, maxY: maxY, minY: pg && pg.ops.length ? minY : 0, minX: pg && pg.ops.length ? minX : 0, maxX: maxX, geo: geo ? { top: geo.top, bottom: geo.bottom, colX: geo.colX, colW: geo.colW, W: geo.W, H: geo.H } : null };
    },
    tocCount: function () { return tocItems.length; }
  };

  /* ---------- 초기화 ---------- */
  function init() {
    cv = $("view"); ctx = cv.getContext("2d");
    dev = deviceId();
    applyTheme(); syncSettingsUI();
    guard(); wire();
    setInterval(tick, 1000);
    var saved = lsGet("e11.code");
    layoutReady = loadLayout();
    layoutReady.catch(function () { $("authErr").textContent = "문제가 발생했습니다. 잠시 후 다시 시도해 주세요."; });
    if (saved) {
      $("code").value = formatCode(saved);
      $("remember").checked = true;
      submitAuth(true);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
