/* ReadLog 甘特图 —— ES5，适配 Kindle Mesquite 浏览器内核 */
(function () {
  var D = window.RL_DATA || {};
  D.s = D.s || [];
  var LV = (D.levels && D.levels.length) ? D.levels : [30, 60, 90, 120];   // 分档（分钟），来自 config.txt
  var WK = ["日", "一", "二", "三", "四", "五", "六"];
  var DAY = 86400;

  // ---------- 字体：跟随阅读器设置（由 build.sh 检测）----------
  (function () {
    var fam = D.font;
    if (D.fontUrl) {
      var st = document.createElement("style");
      st.innerHTML = '@font-face{font-family:"RLFont";src:url("' + D.fontUrl + '");}';
      document.getElementsByTagName("head")[0].appendChild(st);
      fam = "RLFont";
    }
    if (fam) document.body.style.fontFamily = '"' + fam + '", "Amazon Ember", "STSong", sans-serif';
  })();

  // ---------- 时间：按设备时区计算 ----------
  var OFF = (function (z) {
    var m = /^([+-])(\d\d):?(\d\d)$/.exec(z || "");
    if (!m) return 0;
    return (m[1] === "-" ? -1 : 1) * (parseInt(m[2], 10) * 3600 + parseInt(m[3], 10) * 60);
  })(D.tz);
  function L(ts) { return new Date((ts + OFF) * 1000); }
  function fromLocal(y, mo, d) { return Date.UTC(y, mo, d) / 1000 - OFF; }
  function now() { return Math.floor(new Date().getTime() / 1000); }

  // ---------- 数据整理 ----------
  // r = [开始, 结束, 设备, key, 结束进度, 书名, 开始进度(-1=无)]
  var S = [], latest = {}, devs = {}, i;
  for (i = 0; i < D.s.length; i++) {
    var r = D.s[i], t = String(r[5] || "?").replace(/^\s+|\s+$/g, "");
    S.push({ a: r[0], b: r[1], dev: r[2], title: t, pct: +r[4] || 0, sp: r.length > 6 ? +r[6] : -1, d: 0 });
    devs[r[2]] = 1;
  }
  // 每段的进度增量 = 本段结束进度 − 同一本书上一段的结束进度（跨设备合并计算）
  S.sort(function (p, q) { return p.b - q.b; });
  for (i = 0; i < S.length; i++) {
    var s = S[i], prev = latest[s.title];
    var base = prev ? prev.pct : (s.sp >= 0 ? s.sp : s.pct);
    s.d = Math.max(0, Math.min(100, s.pct - base));
    latest[s.title] = { ts: s.b, pct: s.pct };
  }

  // ---------- 状态 ----------
  var st = { mode: "week", off: 0, page: 0 };
  try { st.mode = localStorage.getItem("rl_mode") || "week"; } catch (e) {}

  function range() {
    var d = L(now()), y = d.getUTCFullYear(), m = d.getUTCMonth(), dd = d.getUTCDate(), a, b;
    if (st.mode === "day") { a = fromLocal(y, m, dd + st.off); b = a + DAY; }
    else if (st.mode === "week") {
      var w0 = dd - (d.getUTCDay() + 6) % 7 + st.off * 7;      // 周一为一周开始
      a = fromLocal(y, m, w0); b = fromLocal(y, m, w0 + 7);
    } else { a = fromLocal(y, m + st.off, 1); b = fromLocal(y, m + st.off + 1, 1); }
    return { a: a, b: b, n: st.mode === "day" ? 1 : Math.round((b - a) / DAY) };
  }

  // ---------- 格式化 ----------
  function pad(x) { return x < 10 ? "0" + x : "" + x; }
  function dur(sec) {                       // 统一格式：1h48m / 2h / 16m
    var m = Math.round(sec / 60);
    if (m < 60) return m + "m";
    return Math.floor(m / 60) + "h" + (m % 60 ? (m % 60) + "m" : "");
  }
  function hrs(sec) {                       // 月视图格子窄：45m / 1.8h
    var m = Math.round(sec / 60);
    return m < 60 ? Math.max(1, m) + "m" : (Math.round(m / 6) / 10) + "h";
  }
  function pctTxt(p) { return p >= 10 ? Math.round(p) + "%" : (Math.round(p * 10) / 10) + "%"; }
  function mins(m) { return m < 60 ? m + "m" : (Math.round(m / 6) / 10) + "h"; }
  function md(ts) { var d = L(ts); return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日"; }
  function esc(x) { return String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function $(id) { return document.getElementById(id); }

  // 时长分档 → 灰度（最浅 #c8c8c8，最深纯黑）
  function shade(sec) {
    var m = sec / 60, k = 0;
    while (k < LV.length && m >= LV[k]) k++;
    var g = Math.round(200 - 200 * k / LV.length);
    return "rgb(" + g + "," + g + "," + g + ")";
  }

  function periodLabel(R) {
    if (st.mode === "day")
      return md(R.a) + " " + (st.off === 0 ? "今天" : st.off === -1 ? "昨天" : "周" + WK[L(R.a).getUTCDay()]);
    if (st.mode === "week") {
      var e = L(R.b - 1), s0 = L(R.a);
      return md(R.a) + " – " + (e.getUTCMonth() === s0.getUTCMonth() ? e.getUTCDate() + "日" : md(R.b - 1));
    }
    var m = L(R.a);
    return m.getUTCFullYear() + "年" + (m.getUTCMonth() + 1) + "月";
  }

  // ---------- 汇总区间内每本书 ----------
  function collect(R) {
    var books = {}, list = [], dayTot = [], j;
    for (j = 0; j < R.n; j++) dayTot.push(0);
    for (var i = 0; i < S.length; i++) {
      var s = S[i], a = Math.max(s.a, R.a), b = Math.min(s.b, R.b);
      if (b <= a) continue;
      var k = books[s.title];
      if (!k) {
        k = books[s.title] = { title: s.title, total: 0, gain: 0, days: [], dgain: [], segs: [], last: 0 };
        for (j = 0; j < R.n; j++) { k.days.push(0); k.dgain.push(0); }
        list.push(k);
      }
      k.total += b - a;
      if (b > k.last) k.last = b;
      k.segs.push({ a: a, b: b, d: s.d });
      if (s.b <= R.b) {                      // 进度增量记在结束的那一天
        k.gain += s.d;
        var gi = Math.floor((s.b - 1 - R.a) / DAY);
        if (gi >= 0 && gi < R.n) k.dgain[gi] += s.d;
      }
      var x = a;                             // 跨零点的片段按天拆开
      while (x < b) {
        var di = Math.floor((x - R.a) / DAY), end = Math.min(b, R.a + (di + 1) * DAY);
        if (di >= 0 && di < R.n) { k.days[di] += end - x; dayTot[di] += end - x; }
        x = end;
      }
    }
    list.sort(function (p, q) { return q.last - p.last; });
    return { list: list, dayTot: dayTot };
  }

  // 日视图时间轴：只保留有阅读的时段，中间空 2 小时以上的部分折叠成一小段
  var GAPW = 0.6;                                  // 折叠段在图上占多少“小时”的宽度
  function dayScale(R, list) {
    var on = [], i, j, k;
    for (k = 0; k < 24; k++) on.push(false);
    for (i = 0; i < list.length; i++)
      for (j = 0; j < list[i].segs.length; j++) {
        var h0 = Math.floor((list[i].segs[j].a - R.a) / 3600), h1 = Math.ceil((list[i].segs[j].b - R.a) / 3600);
        for (k = Math.max(0, h0); k < Math.min(24, h1); k++) on[k] = true;
      }
    // 连续的有阅读小时合成区块
    var blocks = [];
    for (k = 0; k < 24; k++) if (on[k]) {
      if (blocks.length && blocks[blocks.length - 1][1] === k) blocks[blocks.length - 1][1] = k + 1;
      else blocks.push([k, k + 1]);
    }
    if (!blocks.length) blocks = [[8, 24]];
    // 每块至少 2 小时；相隔不到 2 小时的块直接合并
    for (i = 0; i < blocks.length; i++) if (blocks[i][1] - blocks[i][0] < 2) {
      if (blocks[i][1] < 24) blocks[i][1]++; else blocks[i][0]--;
    }
    var mb = [blocks[0]];
    for (i = 1; i < blocks.length; i++) {
      var lb = mb[mb.length - 1];
      if (blocks[i][0] - lb[1] < 2) lb[1] = Math.max(lb[1], blocks[i][1]); else mb.push(blocks[i]);
    }
    // 计算总宽度并建立映射
    var W = 0;
    for (i = 0; i < mb.length; i++) W += (mb[i][1] - mb[i][0]) + (i ? GAPW : 0);
    var segs = [], x = 0;
    for (i = 0; i < mb.length; i++) {
      if (i) { segs.push({ gap: true, x0: x / W * 100, x1: (x + GAPW) / W * 100 }); x += GAPW; }
      segs.push({ h0: mb[i][0], h1: mb[i][1], x0: x / W * 100 }); x += mb[i][1] - mb[i][0];
    }
    function pos(ts) {
      var hr = (ts - R.a) / 3600;
      for (var q = 0; q < segs.length; q++) {
        var sg = segs[q];
        if (!sg.gap && hr >= sg.h0 && hr <= sg.h1) return sg.x0 + (hr - sg.h0) / W * 100;
      }
      return hr < segs[0].h0 ? 0 : 100;
    }
    var shown = W - GAPW * (mb.length - 1), step = shown <= 8 ? 1 : shown <= 14 ? 2 : 3;
    var ticks = [], breaks = [];
    for (i = 0; i < segs.length; i++) {
      if (segs[i].gap) { breaks.push(segs[i]); continue; }
      var sg0 = segs[i], lastK = sg0.h0;
      for (k = sg0.h0; k < sg0.h1; k += step) { ticks.push([sg0.x0 + (k - sg0.h0) / W * 100, k]); lastK = k; }
      // 区块结尾：后面紧跟折叠段时不标（避免和下一块开头挤在一起）；最后一块标出结束时间
      if (i === segs.length - 1 && sg0.h1 - lastK >= step * 0.6) ticks.push([sg0.x0 + (sg0.h1 - sg0.h0) / W * 100, sg0.h1]);
    }
    return { pos: pos, ticks: ticks, breaks: breaks };
  }

  // ---------- 渲染 ----------
  function render(per) {
    var R = range(), C = collect(R), all = C.list, h = [], i, j, k;
    var tabs = ["day", "week", "month"];
    for (i = 0; i < 3; i++) $("tab-" + tabs[i]).className = "tab" + (tabs[i] === st.mode ? " on" : "");
    $("period").innerHTML = periodLabel(R);
    $("next").className = "arrow" + (st.off >= 0 ? " off" : "");

    // 顶部汇总
    var total = 0, nseg = 0, gain = 0;
    for (i = 0; i < all.length; i++) { total += all[i].total; nseg += all[i].segs.length; }
    var m = Math.round(total / 60);
    $("summary").innerHTML = (m >= 60
        ? '<span class="big">' + Math.floor(m / 60) + '</span><span class="unit">h</span><span class="big">' + (m % 60) + '</span><span class="unit">m</span>'
        : '<span class="big">' + m + '</span><span class="unit">m</span>') +
      '<span class="meta">' + all.length + " 本书" +
      (st.mode === "day" ? " · " + nseg + " 次"
        : " · 日均 " + dur(total / Math.min(st.off === 0 ? Math.max(1, Math.ceil((now() - R.a) / DAY)) : R.n, R.n))) +
      "</span>";

    if (!all.length) {
      $("chart").innerHTML = '<div class="empty">这段时间没有阅读记录</div>';
      $("pager").innerHTML = "";
      $("foot").innerHTML = footer(false);
      return;
    }

    // 分页
    var rem = parseFloat(document.documentElement.style.fontSize) || 28;
    var pages = Math.ceil(all.length / per);
    var cp = Math.min(st.page, pages - 1);      // 当前页（不改动 st.page，测量时会先用很大的每页行数画一遍）
    st.pages = pages;
    var list = all.slice(cp * per, cp * per + per);

    var day = st.mode === "day", month = st.mode === "month";
    var trackPx = (document.getElementById("chart").offsetWidth || window.innerWidth) * 0.73;
    var cellPx = trackPx / R.n;
    var mfs = Math.min(0.62 * rem, cellPx / 1.7);        // 月视图小字号，保证 "1.5" 放得下
    var today = Math.floor((now() - R.a) / DAY);
    var grid = [], DS;

    // ---- 表头 ----
    h.push('<div class="axis' + (day || month ? " axis-day" : "") + '"><div class="track">');
    if (day) {
      DS = dayScale(R, all);
      for (k = 0; k < DS.ticks.length; k++) {
        var x = DS.ticks[k][0];
        var pos = x > 97 ? "right:0;text-align:right" : x < 3 ? "left:0;text-align:left" : "left:" + x + "%;margin-left:-1.5rem";
        h.push('<div class="hr" style="' + pos + '">' + DS.ticks[k][1] + "<small>时</small></div>");
      }
      for (k = 0; k < DS.breaks.length; k++)
        h.push('<div class="hr brkmark" style="left:' + DS.breaks[k].x0 + "%;width:" + (DS.breaks[k].x1 - DS.breaks[k].x0) + '%">⋯</div>');
    } else {
      for (j = 0; j <= R.n; j++) {
        var dw = L(R.a + j * DAY + 3600).getUTCDay();
        grid.push([j / R.n * 100, month && dw === 1 && j > 0 && j < R.n ? " wk" : ""]);
      }
      for (j = 0; j < R.n; j++) {
        var dt = L(R.a + j * DAY + 3600), wd = dt.getUTCDay(), cls = "col" + (j === today ? " today" : "") + (wd === 0 || wd === 6 ? " wkend" : "");
        var style = "left:" + (j / R.n * 100) + "%;width:" + (100 / R.n) + "%";
        cls += '" data-act="goday:' + (R.a + j * DAY + 3600);
        if (month) h.push('<div class="' + cls + '" style="' + style + '"><b style="font-size:' + mfs + "px;line-height:" + Math.round(mfs * 1.6) + "px;min-width:" + Math.round(mfs * 1.7) + 'px;padding:0">' + dt.getUTCDate() + "</b></div>");
        else h.push('<div class="' + cls + '" style="' + style + '"><i>周' + WK[wd] + "</i><b>" + dt.getUTCDate() + "</b></div>");
      }
    }
    h.push("</div></div>");

    // ---- 每本书一行 ----
    function gridHtml() {
      var g = "";
      // 不再画纵向表格线；日视图里画出被折叠的时段
      if (DS && st.mode === "day")
        for (var q = 0; q < DS.breaks.length; q++)
          g += '<div class="brk" style="left:' + DS.breaks[q].x0 + "%;width:" + (DS.breaks[q].x1 - DS.breaks[q].x0) + '%"></div>';
      return g;
    }
    for (i = 0; i < list.length; i++) {
      var bk = list[i], p = latest[bk.title] ? latest[bk.title].pct : 0;
      p = Math.max(0, Math.min(100, p));
      h.push('<div class="row bookrow' + (month ? " mrow" : "") + '"><div class="info"><div class="title">' + esc(bk.title) + "</div>");
      var p0 = Math.max(0, Math.min(p, p - bk.gain));
      h.push('<div class="sub"><div class="pbar"><i style="width:' + p0 + '%"></i><i class="new" style="left:' + p0 + "%;width:" + (p - p0) + '%"></i></div><span class="txt">' + pctTxt(p) +
             '</span><span class="time">' + dur(bk.total) + "</span></div></div>");
      h.push('<div class="track">' + gridHtml());

      if (day) {
        for (j = 0; j < bk.segs.length; j++) {
          var sg = bk.segs[j], l = DS.pos(sg.a), w = DS.pos(sg.b) - l;
          h.push('<div class="bar" style="left:' + l.toFixed(2) + "%;width:" + w.toFixed(2) + "%;background:" + shade(sg.b - sg.a) + '"></div>');
          // 靠右边的段，标签改为右对齐，避免超出屏幕
          var tp = l > 85 ? 'right:' + Math.max(0, 100 - l - w).toFixed(2) + '%;text-align:right' : 'left:' + l.toFixed(2) + '%';
          h.push('<div class="tag left" style="' + tp + '">' + dur(sg.b - sg.a) + "</div>");
          if (sg.d >= 0.1) h.push('<div class="tag gain left" style="' + tp + '">' + pctTxt(sg.d) + "</div>");
        }
      } else {
        var first = -1, last = -1, cw = 100 / R.n, gap = 0;
        for (j = 0; j < R.n; j++) if (bk.days[j] > 0) { if (first < 0) first = j; last = j; }
        if (last > first && !month)
          h.push('<div class="span" style="left:' + ((first + 0.5) * cw) + "%;width:" + ((last - first) * cw) + '%"></div>');
        for (j = 0; j < R.n; j++) {
          if (!(bk.days[j] > 0)) continue;
          var cs = "left:" + (j * cw + gap).toFixed(2) + "%;width:" + (cw - 2 * gap).toFixed(2) + "%";
          h.push('<div class="bar" style="' + cs + ";background:" + shade(bk.days[j]) + '"></div>');
          var cell = "left:" + (j * cw) + "%;width:" + cw + "%;" + (month ? "font-size:" + mfs + "px;margin-left:-" + (cw / 2) + "%;width:" + (cw * 2) + "%" : "");
          // 月视图：单双日的标签分别放在条的上方和下方，避免挤在一起
          if (!month) h.push('<div class="tag" style="' + cell + '">' + dur(bk.days[j]) + "</div>");
          if (!month && bk.dgain[j] >= 0.1) h.push('<div class="tag gain" style="' + cell + '">' + pctTxt(bk.dgain[j]) + "</div>");
        }
      }
      h.push("</div></div>");
    }

    // ---- 合计：周视图写每天的时长；月视图用小柱子的高矮表示每天的时长 ----
    if (!day) {
      var peak = 0;
      for (j = 0; j < R.n; j++) peak = Math.max(peak, C.dayTot[j]);
      // 纵坐标：取整小时刻度
      var ph = peak / 3600, steps = [0.5, 1, 2, 3, 4, 6, 8, 12], stp = 12;
      for (k = 0; k < steps.length; k++) if (ph / steps[k] <= 3) { stp = steps[k]; break; }   // 最多 3–4 条刻度线
      var top = Math.max(stp, Math.ceil(ph / stp) * stp);
      h.push('<div class="row total' + (month ? " hist" : "") + '"><div class="info"><div class="title">每日合计</div></div>');
      if (month) {
        h.push('<div class="yaxis">');
        for (k = stp; k <= top + 1e-9; k += stp)
          h.push('<div class="ytick" style="bottom:' + (k / top * 100) + '%">' + (k < 1 ? k * 60 + "m" : k + "h") + "</div>");
        h.push("</div>");
      }
      h.push('<div class="track">');
      if (month) {
        h.push('<div class="plot">');
        for (k = stp; k <= top + 1e-9; k += stp) h.push('<div class="yline" style="bottom:' + (k / top * 100) + '%"></div>');
      }
      for (j = 0; j < R.n; j++) {
        if (!(C.dayTot[j] > 0)) continue;
        if (month) {
          h.push('<div class="hbar" style="left:' + (j / R.n * 100 + 100 / R.n * 0.18) + "%;width:" + (100 / R.n * 0.64) +
                 "%;height:" + Math.max(1.5, C.dayTot[j] / 3600 / top * 100) + '%"></div>');
        } else {
          h.push('<div class="tag sum" style="left:' + (j / R.n * 100) + "%;width:" + (100 / R.n) + '%">' + dur(C.dayTot[j]) + "</div>");
        }
      }
      if (month) h.push("</div>");
      h.push("</div></div>");
    }
    $("chart").innerHTML = h.join("");

    $("pager").innerHTML = pages > 1
      ? '<span class="arrow' + (cp === 0 ? " off" : "") + '" data-act="page:-1">‹</span>' +
        '<span class="pg">第 ' + (cp + 1) + " / " + pages + " 页 · 共 " + all.length + " 本</span>" +
        '<span class="arrow' + (cp === pages - 1 ? " off" : "") + '" data-act="page:1">›</span>'
      : "";
    $("foot").innerHTML = footer(true);
  }

  function footer(hasData) {
    var f = "";
    if (hasData) {
      if (st.mode === "day") f += '<div class="legend note">条的起止 = 阅读的起止时间，深浅 = 时长；上方为时长，下方为进度增量</div>';
      {
        f += '<div class="legend">';
        for (var k = 0; k <= LV.length; k++) {
          var g = Math.round(200 - 200 * k / LV.length);
          var txt = k === 0 ? "<" + mins(LV[0]) : k === LV.length ? mins(LV[k - 1]) + "+" : "<" + mins(LV[k]);
          f += '<span><i style="background:rgb(' + g + "," + g + "," + g + ')"></i>' + txt + "</span>";
        }
        f += '<span class="note">进度条灰段 = 本期所读' + (st.mode !== "day" ? " · 点日期看当天" : "") + "</span>";
        f += "</div>";
      }
    }
    var others = 0;
    for (var d in devs) if (devs.hasOwnProperty(d) && d !== D.me) others++;
    var line = "本机 " + esc(D.me || "?") + (others ? " · 另 " + others + " 台设备" : "");
    if (D.synced) {
      var t = L(D.synced);
      line += " · 同步于 " + (t.getUTCMonth() + 1) + "/" + t.getUTCDate() + " " + pad(t.getUTCHours()) + ":" + pad(t.getUTCMinutes());
    } else line += " · 未同步";
    var b = L(D.built || now());
    var status = (D.running ? "后台记录中" : "<b>后台未运行</b>") + " · 本机 " + (D.nlocal || 0) + " 段记录 · 刷新于 " +
                 pad(b.getUTCHours()) + ":" + pad(b.getUTCMinutes());
    return f + "<div>" + line + ' · v' + (D.ver || "?") + "</div><div>" + status + "</div>";
  }

  // ---------- 按实际屏幕高度决定每页几本书 ----------
  function show() {
    if (D.rows > 0) { render(D.rows); return; }
    var pg = $("page"), per = 500, guard = 0;
    render(per);
    while (pg.offsetHeight > window.innerHeight && per > 1 && guard++ < 30) {
      var rows = $("chart").getElementsByClassName("bookrow");
      if (!rows.length) break;
      var over = pg.offsetHeight - window.innerHeight;
      per = Math.max(1, Math.min(per, rows.length) - Math.max(1, Math.ceil(over / rows[0].offsetHeight)));
      render(per);
    }
  }

  // ---------- 交互 ----------
  window.RL = {
    mode: function (m) {
      if (st.mode === m) return;
      st.mode = m; st.off = 0; st.page = 0;
      try { localStorage.setItem("rl_mode", m); } catch (e) {}
      show();
    },
    step: function (d) { if (st.off + d > 0) return; st.off += d; st.page = 0; show(); },
    today: function () { if (st.off !== 0) { st.off = 0; st.page = 0; show(); } },
    goDay: function (ts) {
      var t = L(now()), d = L(ts);
      var off = Math.round((fromLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
                            fromLocal(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())) / DAY);
      if (off > 0) return;
      st.mode = "day"; st.off = off; st.page = 0; show();
    },
    page: function (d) {
      var np = Math.max(0, Math.min((st.pages || 1) - 1, st.page + d));
      if (np !== st.page) { st.page = np; show(); }
    },
    close: function () {
      try { kindle.appmgr.start("com.lab126.booklet.home"); return; } catch (e) {}
      try { kindle.messaging.sendStringMessage("com.lab126.appmgrd", "start", "app://com.lab126.booklet.home"); return; } catch (e) {}
      try { history.back(); } catch (e) {}
    }
  };

  // ---------- 点按：同时监听触摸和点击（去重），兼容 Kindle 的浏览器内核 ----------
  var lastTap = 0;
  function act(name, arg) {
    if (name === "mode") RL.mode(arg);
    else if (name === "step") RL.step(parseInt(arg, 10));
    else if (name === "page") RL.page(parseInt(arg, 10));
    else if (name === "goday") RL.goDay(parseInt(arg, 10));
    else if (name === "today") RL.today();
    else if (name === "close") RL.close();
  }
  function onTap(e) {
    var t = new Date().getTime();
    // 同一次点按会先后触发 touchend 和 click：触摸之后 600ms 内的 click 忽略，连续快速点按不受影响
    if (e.type === "click" && t - lastTap < 600) return;
    var el = e.target;
    while (el && el.getAttribute && !el.getAttribute("data-act")) el = el.parentNode;
    if (!el || !el.getAttribute) return;
    if (e.type === "touchend") lastTap = t;
    var a = el.getAttribute("data-act"), i = a.indexOf(":");
    try { act(i < 0 ? a : a.substring(0, i), i < 0 ? "" : a.substring(i + 1)); }
    catch (err) { $("err").innerHTML += "出错：" + err.message + "<br>"; }
    if (e.preventDefault) e.preventDefault();
  }
  document.addEventListener("touchend", onTap, false);
  document.addEventListener("click", onTap, false);

  // ---------- 回到前台时重新加载（Kindle 关闭应用后会留在后台，不会自动刷新）----------
  var loadedAt = new Date().getTime();
  function reloadIfStale() {
    if (new Date().getTime() - loadedAt > 3000) location.reload(true);
  }
  try {
    if (window.kindle && kindle.appmgr) {
      var oldGo = kindle.appmgr.ongo;
      kindle.appmgr.ongo = function (ctx) { if (oldGo) try { oldGo(ctx); } catch (e) {} reloadIfStale(); };
    }
  } catch (e) {}
  window.addEventListener("focus", reloadIfStale, false);
  window.addEventListener("pageshow", function (e) { if (e.persisted) reloadIfStale(); }, false);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) reloadIfStale(); }, false);

  var fs = Math.max(16, Math.min(40, Math.round(window.innerWidth / 38)));
  document.documentElement.style.fontSize = fs + "px";
  show();
})();
