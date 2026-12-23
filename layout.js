/* E11Layout — 순수 레이아웃 계산 모듈 (그리기 없음, 측정용 2D context만 사용) */
(function () {
  "use strict";
  var FONT = "\"Pretendard\",\"Apple SD Gothic Neo\",\"Noto Sans KR\",\"Noto Sans CJK KR\",sans-serif";
  var ctx = null;
  var wcache = {};
  var FORBID_START = ".,!?:;)]}」』”’%·…、。》〉>";
  var OPENERS = "([{「『“‘《〈<";
  function isWordChar(ch) { return ch ? /[A-Za-z0-9]/.test(ch) : false; }

  function setContext(c) { ctx = c; wcache = {}; }

  /* ---------- 측정 ---------- */
  function cw(ch, size, weight) {
    var key = weight + "|" + size;
    var m = wcache[key];
    if (!m) m = wcache[key] = {};
    var v = m[ch];
    if (v === undefined) {
      if (ctx) {
        ctx.font = weight + " " + size + "px " + FONT;
        v = ctx.measureText(ch).width;
      } else {
        v = ch.charCodeAt(0) > 0x2e80 ? size : size * (ch === " " ? 0.3 : 0.55);
      }
      m[ch] = v;
    }
    return v;
  }
  function width(s, size, weight) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) { w += cw(s.substr(i, 2), size, weight); i++; }
      else w += cw(s.charAt(i), size, weight);
    }
    return w;
  }

  /* ---------- 줄바꿈 ---------- */
  function wrapPara(text, size, weight, w1, w2) {
    var cs = Array.from(text), n = cs.length, lines = [];
    var start = 0, cur = 0, avail = w1, first = true, i = 0;
    function push(e, last) {
      var s = cs.slice(start, e).join("").replace(/\s+$/, "");
      lines.push({ s: s, w: width(s, size, weight), avail: avail, first: first, last: last });
      first = false;
    }
    while (i < n) {
      var c = cs[i], w = cw(c, size, weight);
      if (cur + w > avail + 0.01 && i > start) {
        if (c === " ") {
          push(i, false); start = i + 1; cur = 0; avail = w2; i++; continue;
        }
        if (FORBID_START.indexOf(c) >= 0) { cur += w; i++; continue; }
        if (isWordChar(c) && isWordChar(cs[i - 1])) {
          var sp = -1;
          for (var q = i - 1; q > start; q--) { if (cs[q] === " ") { sp = q; break; } }
          if (sp > start) {
            push(sp, false); start = sp + 1;
            while (start < n && cs[start] === " ") start++;
            cur = 0; avail = w2; i = start; continue;
          }
        }
        var e = i;
        if (e - 1 > start && OPENERS.indexOf(cs[e - 1]) >= 0) e--;
        push(e, false); start = e; cur = 0; avail = w2; i = e;
        while (i < n && cs[i] === " ") { i++; start = i; }
        continue;
      }
      cur += w; i++;
    }
    push(n, true);
    return lines;
  }
  function wrapLines(text, size, weight, w1, w2) {
    var paras = String(text == null ? "" : text).split("\n"), out = [];
    for (var p = 0; p < paras.length; p++) {
      var t = paras[p];
      if (!t.length) { out.push({ s: "", w: 0, avail: w1, first: true, last: true }); continue; }
      var ls = wrapPara(t, size, weight, w1, w2);
      for (var k = 0; k < ls.length; k++) out.push(ls[k]);
    }
    return out;
  }
  function wrapText(text, size, weight, maxW) {
    return wrapLines(text, size, weight, maxW, maxW).map(function (l) { return l.s; });
  }
  /* 여러 줄 제목을 균형 있게 나누기 (마지막 줄에 한 단어만 남는 것 방지) */
  function wrapBalanced(text, size, weight, maxW, maxLines) {
    var base = wrapLines(text, size, weight, maxW, maxW);
    var n = base.length;
    if (n <= 1 || n > (maxLines || 3)) return base;
    /* 1) 공백 단어 경계로만 나누는 균형 시도 */
    var words = String(text).split(/\s+/).filter(Boolean);
    if (words.length >= n) {
      var lo = maxW / n * 0.5, hi = maxW, bestW = -1;
      for (var it = 0; it < 18; it++) {
        var mid = (lo + hi) / 2, k = 0, ok = true, cnt = 0;
        while (k < words.length) {
          var line = words[k];
          if (width(line, size, weight) > mid) { ok = false; break; }
          k++;
          while (k < words.length && width(line + " " + words[k], size, weight) <= mid) { line += " " + words[k]; k++; }
          cnt++;
        }
        if (ok && cnt <= n) { bestW = mid; hi = mid; } else lo = mid;
      }
      if (bestW > 0) {
        var out = [], k2 = 0;
        while (k2 < words.length) {
          var ln = words[k2++];
          while (k2 < words.length && width(ln + " " + words[k2], size, weight) <= bestW) ln += " " + words[k2++];
          out.push({ s: ln, w: width(ln, size, weight), avail: maxW, first: out.length === 0, last: false });
        }
        if (out.length && out.length <= n) { out[out.length - 1].last = true; if (out.length === n) return out; }
      }
    }
    /* 2) 글자 단위 균형 (단어 하나가 줄보다 길 때) */
    var lo2 = maxW / n * 0.78, hi2 = maxW;
    for (var it2 = 0; it2 < 14; it2++) {
      var mid2 = (lo2 + hi2) / 2;
      var t = wrapLines(text, size, weight, mid2, mid2);
      if (t.length <= n) hi2 = mid2; else lo2 = mid2;
    }
    return wrapLines(text, size, weight, hi2, hi2);
  }

  /* ---------- op 생성 ---------- */
  function T(s, x, y, size, weight, color, align) {
    var o = { k: "text", s: s, x: x, y: y, size: size, weight: weight, color: color };
    if (align && align !== "left") o.align = align;
    return o;
  }
  function lineBase(y, size, L) { return y + L / 2 + size * 0.36; }
  function lineOp(ops, line, x0, yb, size, weight, color, justify) {
    var s = line.s;
    if (!s) return;
    if (justify && !line.last) {
      var extra = line.avail - line.w, parts = s.split(" "), nsp = parts.length - 1;
      if (nsp >= 2 && extra > 0.01) {
        var out = [], pre = 0, add = extra / nsp;
        for (var i = 0; i < parts.length; i++) {
          if (parts[i]) out.push([x0 + pre + i * add, parts[i]]);
          pre += width(parts[i] + " ", size, weight);
        }
        ops.push({ k: "words", parts: out, y: yb, size: size, weight: weight, color: color });
        return;
      }
    }
    ops.push(T(s, x0, yb, size, weight, color));
  }
  function track(s, t) {
    var sep = t >= 0.25 ? " " : t >= 0.1 ? " " : "";
    if (!sep) return s;
    return Array.from(String(s)).join(sep);
  }
  function countChars(v, depth) {
    if (typeof v === "string") return v.replace(/\s/g, "").length;
    if (Array.isArray(v)) { var a = 0; for (var i = 0; i < v.length; i++) a += countChars(v[i], depth + 1); return a; }
    if (v && typeof v === "object") {
      var n = 0;
      for (var k in v) {
        if (k === "id" || k === "img" || k === "k" || (depth === 0 && k === "t")) continue;
        n += countChars(v[k], depth + 1);
      }
      return n;
    }
    return 0;
  }

  /* ---------- paginate ---------- */
  function paginate(chapter, geo, theme) {
    wcache = {};
    var blocks = (chapter && chapter.blocks) || [];
    var images = (chapter && chapter.images) || {};
    var fs = geo.fs, lh = geo.lh, colX = geo.colX, colW = geo.colW, top = geo.top, bottom = geo.bottom;
    var colH = bottom - top, cx = colX + colW / 2;
    var pages = [], page = null, y = top, sp = 0, cur = 0;

    function newPage(b) {
      page = { ops: [], anchors: [], b: b == null ? cur : b, first: pages.length === 0 };
      pages.push(page); y = top; sp = 0;
    }
    function freshPage(b) {
      if (page.ops.length > 0 || page.closed) newPage(b); else page.b = b;
      y = top; sp = 0;
    }
    function begin(before, minH) {
      if (page.closed) newPage(cur);
      var gap = page.ops.length ? Math.max(sp, before) : 0;
      if (page.ops.length > 0 && y + gap + minH > bottom + 0.5) { newPage(cur); gap = 0; }
      if (page.ops.length === 0) page.b = cur;
      y += gap; sp = 0;
    }
    function placeLines(lines, L, draw) {
      var k = 0, tot = lines.length;
      while (k < tot) {
        var rem = tot - k, n = Math.floor((bottom - y + 0.5) / L);
        if (n < rem) {
          if (rem - n === 1 && n >= 2) n--;
          if (n < 2 && rem > n && page.ops.length > 0) n = 0;
          if (n < 1 && page.ops.length === 0) n = 1;
          if (n <= 0) { newPage(cur); continue; }
        } else n = rem;
        for (var j = 0; j < n; j++) { draw(lines[k + j], k + j, y); y += L; }
        k += n;
        if (k < tot) newPage(cur);
      }
    }

    function figLayout(b) {
      var img = b.img && images[b.img], dw = 0, dh = 0;
      if (img && img.w > 0 && img.h > 0) {
        dw = b.qr ? Math.min(colW * 0.42, 260, img.w) : Math.min(colW * 0.94, img.w);
        dh = dw * img.h / img.w;
        var mh = colH * 0.60;
        if (dh > mh) { dh = mh; dw = dh * img.w / img.h; }
      }
      var csz = fs * 0.82, capL = csz * 1.5;
      var cap = b.caption ? wrapLines(b.caption, csz, 400, colW * 0.92, colW * 0.92) : [];
      var H = (dh ? dh : 0) + (cap.length ? (dh ? fs * 0.5 : 0) + cap.length * capL : 0);
      return { img: img, dw: dw, dh: dh, cap: cap, csz: csz, capL: capL, H: H };
    }
    function nextMin(i) {
      var b = blocks[i];
      if (!b) return 0;
      var L = fs * lh;
      switch (b.t) {
        case "fig": return figLayout(b).H + fs * 0.9;
        case "q": return 3 * L;
        case "h2": case "h3": case "bh": return 1.7 * fs + 1.4 * fs * lh + nextMin(i + 1);
        case "hr": return 2 * L;
        default: return 2 * L;
      }
    }

    function heading(i, b, o) {
      var inset = o.bar ? 12 : 0, w = colW - inset;
      var lines = wrapBalanced(b.text, o.size, o.weight, w, 2), L = o.size * o.lh, H = lines.length * L;
      begin(o.before, H + o.after + nextMin(i + 1));
      if (o.bar) page.ops.push({ k: "rect", x: colX, y: y + L * 0.12, w: 3, h: H - L * 0.24, fill: theme.accent });
      for (var j = 0; j < lines.length; j++)
        page.ops.push(T(lines[j].s, colX + inset, lineBase(y + j * L, o.size, L), o.size, o.weight, theme.ink));
      if (b.id) page.anchors.push(b.id);
      y += H; sp = o.after;
    }

    function h1(i, b) {
      var ls = fs * 0.86, lL = ls * 1.5, ts = fs * 1.82, tL = ts * 1.28;
      var lines = wrapBalanced(b.text, ts, 800, colW, 3);
      var H = lL + fs * 0.45 + lines.length * tL + fs * 0.55 + 2;
      begin(0, H + fs * 1.2 + nextMin(i + 1));
      var o = page.ops;
      o.push(T(track(chapter.label || "", 0.12), colX, lineBase(y, ls, lL), ls, 700, theme.accent));
      var yy = y + lL + fs * 0.45;
      for (var j = 0; j < lines.length; j++) o.push(T(lines[j].s, colX, lineBase(yy + j * tL, ts, tL), ts, 800, theme.ink));
      yy += lines.length * tL + fs * 0.55;
      o.push({ k: "line", x1: colX, y1: yy + 1, x2: colX + 40, y2: yy + 1, color: theme.accent, lw: 2 });
      if (b.id) page.anchors.push(b.id);
      y += H; sp = fs * 1.2;
    }

    function paraLike(b, o) {
      var ox = o.ox || 0, hang = 0;
      if (o.hang) {
        var m = /^[^\p{L}\p{N}\s]{1,2}\s/u.exec(b.text);
        if (m) hang = width(m[0], o.size, o.weight);
      }
      var w1 = colW - ox - (o.indent || 0), w2 = colW - ox - hang;
      var lines = wrapLines(b.text, o.size, o.weight, w1, w2), L = o.size * o.lh;
      begin(o.before, Math.min(2, lines.length) * L);
      placeLines(lines, L, function (ln, idx, yy) {
        var x = colX + ox + (ln.first ? (o.indent || 0) : hang);
        lineOp(page.ops, ln, x, lineBase(yy, o.size, L), o.size, o.weight, o.color || theme.ink, o.justify !== false);
      });
      sp = o.after;
    }

    function quote(b) {
      var size = fs * 1.1, L = size * 1.55, pad = fs * 0.7, lines = [];
      (b.lines || []).forEach(function (t) {
        wrapLines(t, size, 700, colW * 0.9, colW * 0.9).forEach(function (l) { lines.push(l); });
      });
      var H = 2 * pad + lines.length * L;
      begin(fs, H);
      var o = page.ops;
      o.push({ k: "line", x1: colX, y1: y, x2: colX + colW, y2: y, color: theme.accent, lw: 1 });
      for (var j = 0; j < lines.length; j++)
        o.push(T(lines[j].s, cx, lineBase(y + pad + j * L, size, L), size, 700, theme.accent, "center"));
      o.push({ k: "line", x1: colX, y1: y + H, x2: colX + colW, y2: y + H, color: theme.accent, lw: 1 });
      y += H; sp = fs;
    }

    function figure(b) {
      var f = figLayout(b);
      begin(fs * 0.9, f.H);
      var o = page.ops, yy = y;
      if (f.dh) { o.push({ k: "img", name: b.img, x: cx - f.dw / 2, y: yy, w: f.dw, h: f.dh }); yy += f.dh + fs * 0.5; }
      for (var j = 0; j < f.cap.length; j++)
        o.push(T(f.cap[j].s, cx, lineBase(yy + j * f.capL, f.csz, f.capL), f.csz, 400, theme.sub, "center"));
      y += f.H; sp = fs * 0.9;
    }

    function note(b) {
      var pad = 14, ix = colX + 3 + pad, inner = colW - 3 - pad * 2, E = [];
      var tsz = fs * 0.95, tL = tsz * 1.5, isz = fs * 0.93, iL = isz * 1.6;
      wrapLines(b.title || "", tsz, 700, inner, inner).forEach(function (l) {
        E.push({ L: tL, gap: 0, size: tsz, wt: 700, col: theme.accent, x: ix, line: l });
      });
      var bw = width("• ", isz, 400);
      (b.items || []).forEach(function (it, ii) {
        var ls = wrapLines(it, isz, 400, inner - bw, inner - bw);
        ls.forEach(function (l, li) {
          E.push({ L: iL, gap: li === 0 ? (ii === 0 && E.length ? fs * 0.35 : isz * 0.3) : 0, size: isz, wt: 400,
            col: theme.ink, x: ix + bw, line: l, bullet: li === 0 ? ix : null });
        });
      });
      var total = pad * 2;
      E.forEach(function (e, k) { total += e.L + (k ? e.gap : 0); });
      var whole = total <= colH * 0.8;
      var minH = whole ? total : pad * 2 + (E[0] ? E[0].L : 0) + (E[1] ? E[1].L + E[1].gap : 0);
      begin(fs, minH);
      var k = 0;
      while (k < E.length) {
        var avail = bottom - y, segH = pad, j = k;
        while (j < E.length) {
          var eh = E[j].L + (j > k ? E[j].gap : 0);
          if (segH + eh + pad <= avail + 0.5 || (j === k && page.ops.length === 0)) { segH += eh; j++; } else break;
        }
        if (j === k) { newPage(cur); continue; }
        segH += pad;
        var o = page.ops;
        o.push({ k: "rect", x: colX, y: y, w: colW, h: segH, fill: theme.noteBg, stroke: theme.noteBorder, lw: 1, r: 3 });
        o.push({ k: "rect", x: colX, y: y, w: 3, h: segH, fill: theme.accent });
        var yy = y + pad;
        for (var q = k; q < j; q++) {
          var e = E[q];
          if (q > k) yy += e.gap;
          var bl = lineBase(yy, e.size, e.L);
          if (e.bullet != null) o.push(T("•", e.bullet, bl, e.size, 400, theme.sub));
          o.push(T(e.line.s, e.x, bl, e.size, e.wt, e.col));
          yy += e.L;
        }
        y += segH; k = j;
        if (k < E.length) newPage(cur);
      }
      sp = fs;
    }

    function table(b) {
      var rows = b.rows || [], R = rows.length;
      if (!R) return;
      var cols = 0;
      rows.forEach(function (r) { r.forEach(function (c) { cols = Math.max(cols, c.c + 1); }); });
      if (!cols) return;
      var cf = fs * (cols >= 5 ? 0.70 : cols === 4 ? 0.76 : 0.82), cL = cf * 1.45, PX = cols >= 5 ? 4 : 6, PY = 5;
      var minW = Math.min(46, colW / cols), maxW = Math.max(colW * 0.44, colW / cols);
      var want = [];
      for (var c = 0; c < cols; c++) want.push(minW);
      rows.forEach(function (r) {
        r.forEach(function (cell) {
          var wt = (cell.h || cell.rh) ? 700 : 400, best = 0;
          String(cell.x || "").split("\n").forEach(function (ln) {
            best = Math.max(best, width(Array.from(ln).slice(0, 18).join(""), cf, wt));
          });
          want[cell.c] = Math.max(want[cell.c], best + PX * 2 + 1);
        });
      });
      var cwid = want.map(function (v) { return Math.min(maxW, Math.max(minW, v)); }), fixed = [];
      for (var it = 0; it < 6; it++) {
        var fsum = 0, free = 0;
        for (c = 0; c < cols; c++) { if (fixed[c] !== undefined) fsum += fixed[c]; else free += cwid[c]; }
        var scale = free > 0 ? (colW - fsum) / free : 1, changed = false;
        for (c = 0; c < cols; c++) {
          if (fixed[c] !== undefined) continue;
          var v = cwid[c] * scale;
          if (v < minW) { fixed[c] = minW; changed = true; }
          else if (v > maxW) { fixed[c] = maxW; changed = true; }
        }
        if (!changed) { for (c = 0; c < cols; c++) if (fixed[c] === undefined) fixed[c] = cwid[c] * scale; break; }
      }
      for (c = 0; c < cols; c++) if (fixed[c] === undefined) fixed[c] = cwid[c];
      var tot = 0; fixed.forEach(function (v) { tot += v; });
      cwid = fixed.map(function (v) { return v * colW / tot; });
      var cxs = [], acc = colX;
      cwid.forEach(function (v) { cxs.push(acc); acc += v; });

      var rh = [];
      for (var r = 0; r < R; r++) rh.push(cL + PY * 2);
      var cells = rows.map(function (row, r) {
        return row.map(function (cell) {
          var bold = cell.h || cell.rh, wt = bold ? 700 : 400, w = cwid[cell.c] - PX * 2;
          var lines = wrapLines(cell.x || "", cf, wt, w, w);
          return { c: cell.c, r: r, rs: Math.max(1, cell.rs || 1), h: !!cell.h, rhd: !!cell.rh, wt: wt, lines: lines,
            need: lines.length * cL + PY * 2 };
        });
      });
      cells.forEach(function (row) { row.forEach(function (ce) { if (ce.rs === 1) rh[ce.r] = Math.max(rh[ce.r], ce.need); }); });
      cells.forEach(function (row) {
        row.forEach(function (ce) {
          if (ce.rs > 1) {
            var last = Math.min(R - 1, ce.r + ce.rs - 1), sum = 0;
            for (var q = ce.r; q <= last; q++) sum += rh[q];
            if (sum < ce.need) rh[last] += ce.need - sum;
          }
        });
      });
      var units = [], k = 0;
      while (k < R) {
        var end = k, q = k;
        while (q <= end) { cells[q].forEach(function (ce) { end = Math.max(end, Math.min(R - 1, q + ce.rs - 1)); }); q++; }
        var uh = 0; for (q = k; q <= end; q++) uh += rh[q];
        units.push({ a: k, z: end, h: uh });
        k = end + 1;
      }
      var hdr = null;
      if (units[0].a === units[0].z && rows[0].some(function (c) { return c.h; })) hdr = units[0];

      function drawUnit(u, yy) {
        var o = page.ops;
        for (var r = u.a; r <= u.z; r++) {
          var ry = yy; for (var q = u.a; q < r; q++) ry += rh[q];
          cells[r].forEach(function (ce) {
            var h = 0; for (var q2 = r; q2 < r + ce.rs && q2 < R; q2++) h += rh[q2];
            var x = cxs[ce.c], w = cwid[ce.c];
            var rect = { k: "rect", x: x, y: ry, w: w, h: h, stroke: theme.rule, lw: 1 };
            if (ce.h) rect.fill = theme.tableHead; else if (ce.rhd) rect.fill = theme.tableRow;
            o.push(rect);
            var centered = ce.h || ce.rhd, vc = centered || ce.rs > 1;
            var ty = vc ? ry + (h - ce.lines.length * cL) / 2 : ry + PY;
            ce.lines.forEach(function (l, li) {
              if (!l.s) return;
              var bl = lineBase(ty + li * cL, cf, cL);
              o.push(centered ? T(l.s, x + w / 2, bl, cf, ce.wt, theme.ink, "center") : T(l.s, x + PX, bl, cf, ce.wt, theme.ink));
            });
          });
        }
      }
      var first = hdr ? 1 : 0, hh = hdr ? hdr.h : 0;
      var need0 = hh + (units[first] ? units[first].h : 0);
      begin(fs * 0.6, Math.min(need0, colH));
      var started = false;
      for (var ui = 0; ui < units.length; ui++) {
        var u = units[ui], isHdr = hdr && u === hdr;
        if (started && y + u.h > bottom + 0.5) {
          newPage(cur);
          if (hdr && !isHdr) { drawUnit(hdr, y); y += hh; }
        }
        drawUnit(u, y); y += u.h; started = true;
      }
      sp = fs * 1.1;
    }

    function rule() {
      begin(fs * 0.8, 2);
      page.ops.push({ k: "line", x1: colX, y1: y + 0.5, x2: colX + colW, y2: y + 0.5, color: theme.rule, lw: 1 });
      y += 1; sp = fs * 0.8;
    }

    function ul(b) {
      var size = fs * 0.84, L = size * 1.55, ind = size;
      (b.items || []).forEach(function (it) {
        var lines = wrapLines(it, size, 400, colW - ind, colW - ind);
        begin(size * 0.4, Math.min(2, lines.length) * L);
        placeLines(lines, L, function (ln, idx, yy) {
          var bl = lineBase(yy, size, L);
          if (idx === 0) page.ops.push(T("·", colX + ind * 0.2, bl, size, 400, theme.sub));
          lineOp(page.ops, ln, colX + ind, bl, size, 400, theme.ink, true);
        });
        sp = size * 0.4;
      });
    }

    function cover(b) {
      freshPage(cur);
      var img = images[b.img || "cover"];
      if (img && img.w > 0 && img.h > 0) {
        var s = Math.min(colW / img.w, colH * 0.98 / img.h), dw = img.w * s, dh = img.h * s;
        var yy = dh < colH ? top + (colH - dh) * 0.45 : top;
        page.ops.push({ k: "img", name: b.img || "cover", x: cx - dw / 2, y: yy, w: dw, h: dh });
      }
      page.closed = true;
    }

    function titleIllus(b) {
      var img = images[b.illus];
      var items = [
        { text: b.title, size: fs * 2.1, weight: 700, color: theme.ink, lh: 1.35, track: 0.12 },
        { text: b.subtitle, size: fs * 1.05, weight: 400, color: theme.ink, lh: 1.55 },
        { text: b.start, size: fs * 0.82, weight: 400, color: theme.sub, lh: 1.5 },
        { text: b.author, size: fs * 0.98, weight: 400, color: theme.ink, lh: 1.5 },
        { text: b.publisher, size: fs * 0.88, weight: 400, color: theme.ink, lh: 1.6 }
      ];
      items.forEach(function (e) {
        e.lines = (e.text === "" || e.text == null) ? [] : wrapBalanced(e.track ? track(e.text, e.track) : String(e.text), e.size, e.weight, colW, 2);
        e.H = e.lines.length * e.size * e.lh;
      });
      var textH = items.reduce(function (a, e) { return a + e.H; }, 0);
      var gaps = [fs * 0.5, fs * 1.2, fs * 0.5, fs * 1.0, fs * 1.0]; // 제목→부제, 부제→start, start→저자, 저자→삽화, 삽화→출판사
      var ih = Math.min(colH * 0.30, colW * 0.42 * img.h / img.w);
      function total(h, g) { return textH + h + g.reduce(function (a, v) { return a + v; }, 0); }
      var H = total(ih, gaps);
      if (H > colH) { ih = Math.max(fs * 3, ih - (H - colH)); H = total(ih, gaps); }
      if (H > colH) { gaps = gaps.map(function (v) { return v * 0.5; }); H = total(ih, gaps); }
      var iw = ih * img.w / img.h;
      freshPage(cur);
      y = top + Math.max(0, (colH - H) / 2);
      var o = page.ops;
      function put(e) {
        var L = e.size * e.lh;
        e.lines.forEach(function (l) { o.push(T(l.s, cx, lineBase(y, e.size, L), e.size, e.weight, e.color, "center")); y += L; });
      }
      put(items[0]); y += gaps[0];
      put(items[1]); y += gaps[1];
      put(items[2]); y += gaps[2];
      put(items[3]); y += gaps[3];
      o.push({ k: "img", name: b.illus, x: cx - iw / 2, y: y, w: iw, h: ih }); y += ih + gaps[4];
      put(items[4]);
      page.closed = true; sp = 0;
    }

    function stack(b, els) {
      freshPage(cur);
      y = top + colH * 0.32;
      var o = page.ops;
      els.forEach(function (e) {
        if (e.text === "" || e.text == null) { if (!e.rule) return; }
        y += e.gap || 0;
        if (e.rule) {
          o.push({ k: "line", x1: cx - 20, y1: y, x2: cx + 20, y2: y, color: theme.accent, lw: 1.2 });
          y += 1; return;
        }
        var str = e.track ? track(e.text, e.track) : String(e.text), L = e.size * e.lh;
        wrapBalanced(str, e.size, e.weight, colW, 3).forEach(function (l) {
          o.push(T(l.s, cx, lineBase(y, e.size, L), e.size, e.weight, e.color, "center")); y += L;
        });
      });
      page.closed = true;
    }

    function copyright(b) {
      freshPage(cur);
      y = top + fs * 1.2;
      var items = [];
      if (b.title) items.push([b.title, fs, 700, theme.ink, 1.6, 0]);
      if (b.subtitle) items.push([b.subtitle, fs * 0.85, 400, theme.sub, 1.6, fs * 0.3]);
      (b.lines || []).forEach(function (t, i) { items.push([t, fs * 0.78, 400, theme.sub, 1.7, i === 0 ? fs * 1.2 : fs * 0.2]); });
      items.forEach(function (it) {
        var L = it[1] * it[4], lines = wrapLines(it[0], it[1], it[2], colW, colW);
        begin(it[5], Math.min(2, lines.length) * L);
        placeLines(lines, L, function (ln, idx, yy) {
          page.ops.push(T(ln.s, colX, lineBase(yy, it[1], L), it[1], it[2], it[3]));
        });
      });
      page.closed = true;
    }

    function toc(b) {
      freshPage(cur);
      var tsz = fs * 1.45, tL = tsz * 1.5;
      begin(0, tL + fs);
      page.ops.push(T(b.title || "", colX, lineBase(y, tsz, tL), tsz, 700, theme.ink));
      y += tL; sp = fs * 0.8;
      var size = fs * 0.88, L = size * 1.9;
      (b.rows || []).forEach(function (r) {
        var isPart = r.k === "part", wt = isPart ? 700 : 400, col = isPart ? theme.accent : theme.ink;
        var pw = r.p ? width(String(r.p), size, wt) + size : 0;
        var lines = wrapLines(r.t || "", size, wt, colW - pw, colW - pw);
        begin(isPart ? size * 0.5 : 0, Math.min(2, lines.length) * L);
        placeLines(lines, L, function (ln, idx, yy) {
          var bl = lineBase(yy, size, L);
          page.ops.push(T(ln.s, colX, bl, size, wt, col));
          if (idx === 0 && r.p) page.ops.push(T(String(r.p), colX + colW, bl, size, wt, col, "right"));
        });
      });
      page.closed = true;
    }

    /* ---------- 메인 ---------- */
    newPage(0);
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      cur = i;
      switch (b.t) {
        case "h1": h1(i, b); break;
        case "h2": heading(i, b, { size: fs * 1.26, weight: 700, lh: 1.35, before: fs * 1.7, after: fs * 0.6, bar: true }); break;
        case "h3": heading(i, b, { size: fs * 1.1, weight: 700, lh: 1.4, before: fs * 1.1, after: fs * 0.4 }); break;
        case "bh": heading(i, b, { size: fs, weight: 700, lh: 1.5, before: fs * 1.3, after: fs * 0.3 }); break;
        case "p": paraLike(b, { size: fs, weight: 400, lh: lh, before: 0, after: fs * 0.55, indent: fs }); break;
        case "step": paraLike(b, { size: fs * 0.97, weight: 700, lh: lh, before: 0, after: fs * 0.55 }); break;
        case "cg": paraLike(b, { size: fs * 0.97, weight: 700, lh: lh, before: fs, after: fs * 0.3 }); break;
        case "ci": paraLike(b, { size: fs * 0.93, weight: 400, lh: 1.6, before: 0, after: fs * 0.3, ox: fs * 0.9, hang: true }); break;
        case "qn": paraLike(b, { size: fs * 0.85, weight: 400, lh: 1.6, before: 0, after: fs * 0.35, ox: fs * 0.9, color: theme.sub, justify: false }); break;
        case "q": quote(b); break;
        case "fig": figure(b); break;
        case "note": note(b); break;
        case "table": table(b); break;
        case "hr": rule(); break;
        case "ul": ul(b); break;
        case "cover": cover(b); break;
        case "halftitle":
          stack(b, [{ text: b.text, size: fs * 1.9, weight: 700, color: theme.ink, lh: 1.5, track: 0.3 }]); break;
        case "titlepage":
          if (b.illus && images[b.illus] && images[b.illus].w > 0 && images[b.illus].h > 0) { titleIllus(b); break; }
          stack(b, [
            { text: b.title, size: fs * 2.3, weight: 700, color: theme.ink, lh: 1.4, track: 0.12 },
            { text: b.subtitle, size: fs * 1.1, weight: 400, color: theme.ink, lh: 1.6, gap: fs * 0.8 },
            { text: b.author, size: fs * 1.02, weight: 400, color: theme.ink, lh: 1.6, gap: fs * 2.6 },
            { text: b.start, size: fs * 0.8, weight: 400, color: theme.sub, lh: 1.6, gap: fs * 0.5 },
            { text: b.publisher, size: fs * 0.92, weight: 400, color: theme.ink, lh: 1.6, gap: fs * 3 }
          ]); break;
        case "dedication":
          stack(b, (b.lines || []).map(function (t) { return { text: t, size: fs * 1.05, weight: 400, color: theme.ink, lh: 1.9 }; })); break;
        case "part":
          stack(b, [
            { text: b.num, size: fs * 0.95, weight: 700, color: theme.accent, lh: 1.5, track: 0.2 },
            { rule: true, gap: fs * 0.9 },
            { text: b.title, size: fs * 1.75, weight: 700, color: theme.ink, lh: 1.3, gap: fs * 0.9 }
          ]);
          if (b.id) page.anchors.push(b.id);
          break;
        case "copyright": copyright(b); break;
        case "tocpage": toc(b); break;
        default: break;
      }
    }
    return { pages: pages, chars: blocks.reduce(function (a, bl) { return a + countChars(bl, 0); }, 0) };
  }

  window.E11Layout = { FONT: FONT, setContext: setContext, paginate: paginate, wrapText: wrapText };
})();
