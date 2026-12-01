/*
 * Dvelupmint "Web App Analytics" (home page).
 *
 * One data block, #traffic-data in index.html, drives the whole section:
 *   - the project tabs (a radio group above the chart; each tab shows a
 *     colour dot, name and total, so the row is also the legend),
 *   - the summary row (thumbnail, name, launch, status, link),
 *   - the chart.
 *
 * The chart is modelled on the Never Ending A&R growth chart: stacked areas
 * from zero, a bright line on each layer's top edge over a deep tinted fill,
 * alternating bands, a gridded y-axis in round steps, and a crosshair +
 * tooltip that follows the pointer, a finger, or the arrow keys. "All
 * projects" stacks every launched project (oldest launch at the bottom);
 * picking one project redraws the chart with just that project, both axes
 * zoomed to its life since launch. With a mouse, clicking a layer in the
 * stacked view picks that project too. Hand-rolled SVG; no chart library.
 *
 * Only a launch date and today's total are known per project, so each
 * project runs in a straight line from 0 at launch to its total and every
 * point before today is labelled as an estimate. A project's optional
 * "points": [{"date": "YYYY-MM-DD", "total": n}] adds measured history; the
 * line then runs through those points and they are labelled "Measured".
 *
 * Colours are fixed per project in the data (validated in stack order for
 * adjacent-layer colour-blind separation on the #1f2122 card), so a colour
 * never moves when the filter changes. Text never wears a series colour.
 */
(function () {
  "use strict";

  var host = document.querySelector('[data-chart="traffic"]');
  var source = document.getElementById("traffic-data");
  if (!host || !source) return;

  var data;
  try { data = JSON.parse(source.textContent); } catch (e) { return; }

  var card = host.closest(".growth-chart");
  var scope = card ? card.parentNode : document;
  var filter = scope.querySelector(".growth-filter");
  var summary = card ? card.querySelector(".growth-summary") : null;

  var SURFACE = "#1f2122";
  var DAY = 864e5;
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var BRAND_ICON = "assets/images/brand/dvelupmint-icon.svg";
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------------------------------------------------------- data */

  function ts(iso) {
    var p = String(iso).split("-");
    return Date.UTC(+p[0], +p[1] - 1, +(p[2] || 1));
  }

  var today = ts(data.asOf);
  var projects = data.projects.map(function (src) {
    var p = {};
    for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) p[k] = src[k];
    p.id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (p.launch && p.total != null) {
      p.t0 = ts(p.launch);
      p.measured = {};
      var extra = (p.points || []).map(function (k) {
        var t = ts(k.date);
        p.measured[t] = true;
        return [t, k.total];
      });
      // knots: 0 at launch, any measured points, today's total
      p.knots = [[p.t0, 0]].concat(extra).concat([[today, p.total]])
        .sort(function (a, b) { return a[0] - b[0]; });
    }
    return p;
  });
  var byId = {};
  projects.forEach(function (p) { byId[p.id] = p; });

  var live = projects.filter(function (p) { return p.t0 != null; });
  var stack = live.slice().sort(function (a, b) { return a.t0 - b.t0; });
  if (!stack.length) return;
  var portfolioTotal = live.reduce(function (s, p) { return s + p.total; }, 0);
  var liveCount = projects.filter(function (p) { return p.status === "Live"; }).length;

  function valueAt(p, t) {
    if (t < p.t0) return 0;
    if (t >= today) return p.total;
    var k = p.knots;
    for (var i = 1; i < k.length; i++) {
      if (t <= k[i][0]) {
        var span = k[i][0] - k[i - 1][0];
        return span ? k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (t - k[i - 1][0]) / span : k[i][1];
      }
    }
    return p.total;
  }

  // hover stops: daily for a short life, weekly for under ~13 months,
  // monthly beyond that; plus launch dates, measured points and today
  function sampleTimes(t0, t1, extra) {
    var span = (t1 - t0) / DAY, set = {}, t;
    set[t0] = true;
    set[t1] = true;
    extra.forEach(function (e) { if (e >= t0 && e <= t1) set[e] = true; });
    if (span <= 75) {
      for (t = t0; t <= t1; t += DAY) set[t] = true;
    } else if (span <= 400) {
      for (t = t0; t <= t1; t += 7 * DAY) set[t] = true;
    } else {
      var d = new Date(t0);
      for (var m = d.getUTCMonth() + 1; ; m++) {
        t = Date.UTC(d.getUTCFullYear(), m, 1);
        if (t > t1) break;
        set[t] = true;
      }
    }
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }

  function extraTimes(list) {
    var out = [];
    list.forEach(function (p) {
      out.push(p.t0);
      for (var t in p.measured) if (Object.prototype.hasOwnProperty.call(p.measured, t)) out.push(+t);
    });
    return out;
  }

  function buildView(id) {
    if (id === "all") {
      var times = sampleTimes(stack[0].t0, today, extraTimes(stack));
      return {
        kind: "stack", layers: stack, t0: stack[0].t0, t1: today,
        span: (today - stack[0].t0) / DAY,
        pts: times.map(function (t) {
          var vals = stack.map(function (p) { return valueAt(p, t); });
          return { t: t, vals: vals, total: vals.reduce(function (s, v) { return s + v; }, 0) };
        })
      };
    }
    var p = byId[id];
    if (!p || p.t0 == null) return { kind: "empty", project: p };
    return {
      kind: "single", layers: [p], t0: p.t0, t1: today, span: (today - p.t0) / DAY,
      pts: sampleTimes(p.t0, today, extraTimes([p])).map(function (t) {
        var v = valueAt(p, t);
        return { t: t, vals: [v], total: v };
      })
    };
  }

  /* ---------------------------------------------------------- formatting */

  function fmtK(n) {
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
    return String(Math.round(n));
  }
  function fmtAxis(n) {
    if (n === 0) return "0";
    if (n < 1000) return String(n);
    var k = n / 1000;
    return (k % 1 === 0 ? String(k) : k.toFixed(1)) + "K";
  }
  function fullDate(t) {
    var d = new Date(t);
    return MON[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear();
  }
  function stopLabel(t, view) {
    var d = new Date(t);
    if (view.span > 400 && d.getUTCDate() === 1) return MON[d.getUTCMonth()] + " " + d.getUTCFullYear();
    return fullDate(t);
  }

  function niceStep(max) {
    var raw = max / 5, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var steps = [1, 1.5, 2, 2.5, 3, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * mag >= raw) return steps[i] * mag;
    return 10 * mag;
  }

  // deep tint of the series colour over the card, like the reference
  // chart's fills: the bright top line carries identity
  function tint(hex, amount) {
    var a = parseInt(hex.slice(1), 16), b = parseInt(SURFACE.slice(1), 16);
    var r = Math.round(((a >> 16) & 255) * amount + ((b >> 16) & 255) * (1 - amount));
    var g = Math.round(((a >> 8) & 255) * amount + ((b >> 8) & 255) * (1 - amount));
    var bl = Math.round((a & 255) * amount + (b & 255) * (1 - amount));
    return "rgb(" + r + "," + g + "," + bl + ")";
  }

  function svgEl(name, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    return e;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* x-axis labels: years for a long span, months under ~20 months, dates
     under ~11 weeks. The first label is start-anchored at the left edge. */
  function axisTicks(view) {
    var out = [], d0 = new Date(view.t0), t, d;
    if (view.span > 600) {
      var y1 = new Date(view.t1).getUTCFullYear();
      for (var yr = d0.getUTCFullYear(); yr <= y1; yr++) {
        out.push(yr === d0.getUTCFullYear()
          ? { t: view.t0, label: String(yr), anchor: "start" }
          : { t: Date.UTC(yr, 0, 1), label: String(yr), anchor: "middle" });
      }
    } else if (view.span > 75) {
      out.push({ t: view.t0, label: MON[d0.getUTCMonth()] + " " + d0.getUTCFullYear(), anchor: "start" });
      for (var m = d0.getUTCMonth() + 1; ; m++) {
        t = Date.UTC(d0.getUTCFullYear(), m, 1);
        if (t > view.t1) break;
        d = new Date(t);
        out.push({ t: t, label: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : MON[d.getUTCMonth()], anchor: "middle" });
      }
    } else {
      out.push({ t: view.t0, label: MON[d0.getUTCMonth()] + " " + d0.getUTCDate(), anchor: "start" });
      for (t = view.t0 + DAY; t <= view.t1; t += DAY) {
        d = new Date(t);
        var day = d.getUTCDate();
        if (day === 1 || day === 8 || day === 15 || day === 22) {
          out.push({ t: t, label: MON[d.getUTCMonth()] + " " + day, anchor: "middle" });
        }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------ filter */

  var sel = "all";
  var chips = [];

  function dotFor(p) {
    var dot = el("span", "gf-dot");
    dot.setAttribute("aria-hidden", "true");
    if (!p) {
      // "All": a ring of every layer's colour
      var stops = stack.map(function (q, i) {
        return q.color + " " + (i * 360 / stack.length) + "deg " + ((i + 1) * 360 / stack.length) + "deg";
      });
      dot.style.background = "conic-gradient(" + stops.join(", ") + ")";
    } else if (p.color) {
      dot.style.background = p.color;
    } else {
      dot.className += " gf-dot-pending";
    }
    return dot;
  }

  if (filter) {
    filter.textContent = "";
    [{ id: "all", name: "All projects", total: portfolioTotal }].concat(projects).forEach(function (p) {
      // a metric tab: colour dot + name over the total, so the row is the
      // filter and the legend at once
      var b = el("button", "gf-chip");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("data-id", p.id);
      var top = el("span", "gf-label");
      top.appendChild(dotFor(p.id === "all" ? null : p));
      top.appendChild(el("span", "gf-name", p.name));
      b.appendChild(top);
      var pending = p.total == null;
      b.appendChild(el("span", "gf-value" + (pending ? " is-pending" : ""), pending ? "Launching soon" : fmtK(p.total) + "+"));
      b.addEventListener("click", function () { select(p.id); });
      filter.appendChild(b);
      chips.push(b);
    });

    // radio-group keys: arrows / Home / End move the choice with focus
    filter.addEventListener("keydown", function (ev) {
      var i = chips.indexOf(document.activeElement);
      if (i < 0) return;
      var n = i;
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") n = (i + 1) % chips.length;
      else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") n = (i - 1 + chips.length) % chips.length;
      else if (ev.key === "Home") n = 0;
      else if (ev.key === "End") n = chips.length - 1;
      else return;
      ev.preventDefault();
      select(chips[n].getAttribute("data-id"), true);
    });

    // on narrow screens the row scrolls sideways; fade whichever edge has more
    var updateFades = function () {
      var max = filter.scrollWidth - filter.clientWidth;
      filter.classList.toggle("fade-l", filter.scrollLeft > 2);
      filter.classList.toggle("fade-r", max > 2 && filter.scrollLeft < max - 2);
    };
    filter.addEventListener("scroll", updateFades, { passive: true });
    window.addEventListener("resize", updateFades);
    updateFades();
    filter.updateFades = updateFades;
  }

  function revealChip(chip) {
    if (!filter || filter.scrollWidth <= filter.clientWidth) return;
    // .growth-filter is position: relative, so offsetLeft is within the row
    var left = chip.offsetLeft, right = left + chip.offsetWidth;
    // always set a target, even "stay put": that cancels a smooth scroll
    // still running from the previous pick, which could carry this tab away
    // EDGE keeps the tab clear of the 48px fade at either end of the row
    var EDGE = 56, target = filter.scrollLeft;
    if (left < filter.scrollLeft + EDGE) target = left - EDGE;
    else if (right > filter.scrollLeft + filter.clientWidth - EDGE) target = right - filter.clientWidth + EDGE;
    filter.scrollTo({ left: Math.max(0, target), behavior: reduceMotion ? "auto" : "smooth" });
  }

  /* ----------------------------------------------------------- summary */

  var sThumb = summary && summary.querySelector(".gs-thumb");
  var sName = summary && summary.querySelector(".gs-name");
  var sMeta = summary && summary.querySelector(".gs-meta");
  var sVisit = summary && summary.querySelector(".gs-visit");
  var note = card ? card.querySelector(".growth-note") : null;

  var sSub = summary && summary.querySelector(".gs-sub");

  // two short facts on one line, then the domain (or the date range) on its
  // own line, so a long domain never splits the facts across lines
  function setMeta(parts, sub) {
    sMeta.textContent = "";
    parts.forEach(function (txt) { sMeta.appendChild(el("li", null, txt)); });
    if (sSub) sSub.textContent = sub;
  }

  function renderSummary() {
    var p = sel === "all" ? null : byId[sel];
    if (note) {
      note.hidden = !!(p && p.total == null);
      note.textContent = p
        ? "Today's total is measured. The line from launch to today is a straight-line estimate."
        : "Today's totals are measured; each layer runs in a straight line from that project's launch, " +
          "so earlier points are estimates. Pick a project above, or click its layer, to see it on its own.";
    }
    if (!summary) return;
    if (sThumb) {
      sThumb.src = p ? p.image : BRAND_ICON;
      sThumb.classList.toggle("is-brand", !p);
    }
    sName.textContent = p ? p.name : "All projects";
    if (p && p.total == null) {
      setMeta([p.status], p.domain);
    } else if (p) {
      setMeta(["Launched " + p.launchLabel, p.status], p.domain);
    } else {
      setMeta([projects.length + " projects", liveCount + " live"], "Tracked since " + stack[0].launchLabel);
    }
    if (sVisit) {
      sVisit.hidden = !p;
      var a = sVisit.querySelector("a");
      if (p && a) {
        a.href = p.url;
        a.textContent = p.total == null ? "Preview Site" : "Visit Site";
        a.setAttribute("aria-label", a.textContent + ": " + p.name + " (opens in a new tab)");
      }
    }
  }

  /* ------------------------------------------------------------- chart */

  var view = buildView(sel);
  var active = -1;
  var api = { show: function () {}, hide: function () {} };
  var pointerType = "mouse";

  function draw(animate) {
    var W = Math.max(280, Math.round(host.clientWidth || 760));
    var narrow = W < 460;
    var H = narrow ? 260 : 340;

    host.textContent = "";
    host.classList.remove("hovering");
    host.classList.toggle("is-stack", view.kind === "stack");

    if (view.kind === "empty") {
      var empty = el("div", "g-empty");
      empty.style.height = H + "px";
      empty.appendChild(el("strong", null, "No traffic data yet"));
      empty.appendChild(el("span", null, (view.project ? view.project.name : "This project") +
        " launches soon. Its numbers will show here once it's live."));
      host.appendChild(empty);
      api = { show: function () {}, hide: function () {} };
      return;
    }

    var pts = view.pts;
    var padL = narrow ? 38 : 48, padR = 8, padT = 12, padB = 28;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var maxV = pts[pts.length - 1].total;
    var step = niceStep(maxV), yTop = Math.ceil(maxV / step) * step;
    if (yTop - maxV < step * 0.25) yTop += step;
    var t0 = view.t0, t1 = view.t1;

    var x = function (t) { return padL + ((t - t0) / (t1 - t0)) * plotW; };
    var yv = function (v) { return padT + plotH - (v / yTop) * plotH; };
    var base = padT + plotH;

    var label = view.kind === "stack"
      ? "Estimated total traffic across the portfolio, from " + stack[0].name + "'s launch in " +
        stack[0].launchLabel + " to " + fmtK(maxV) + "+ on " + fullDate(t1) + "."
      : "Estimated traffic for " + view.layers[0].name + " from its launch on " +
        view.layers[0].launchLabel + " to " + fmtK(maxV) + "+ on " + fullDate(t1) + ".";
    var svg = svgEl("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "growth-svg" + (animate && !reduceMotion ? " g-enter" : ""),
      role: "img",
      "aria-label": label + " Values between launch and today are straight-line estimates."
    });

    // alternating bands: years on a long span, months on a short one
    if (view.span > 600) {
      for (var yr = new Date(t0).getUTCFullYear(); yr <= new Date(t1).getUTCFullYear(); yr++) {
        if (yr % 2) continue;
        var ba = Math.max(t0, Date.UTC(yr, 0, 1)), bb = Math.min(t1, Date.UTC(yr + 1, 0, 1));
        if (bb > ba) svg.appendChild(svgEl("rect", { x: x(ba), y: padT, width: x(bb) - x(ba), height: plotH, class: "g-band" }));
      }
    } else {
      var d0 = new Date(t0);
      for (var mm = d0.getUTCMonth(); ; mm++) {
        var ma = Date.UTC(d0.getUTCFullYear(), mm, 1);
        if (ma > t1) break;
        if (new Date(ma).getUTCMonth() % 2) continue;
        var s0 = Math.max(t0, ma), s1 = Math.min(t1, Date.UTC(d0.getUTCFullYear(), mm + 1, 1));
        if (s1 > s0) svg.appendChild(svgEl("rect", { x: x(s0), y: padT, width: x(s1) - x(s0), height: plotH, class: "g-band" }));
      }
    }

    // x labels, dropping any that would collide
    var ticks = axisTicks(view), CH = 7;
    function extent(tk) {
      var lx = x(tk.t), w = tk.label.length * CH;
      return tk.anchor === "start" ? [lx, lx + w] : [lx - w / 2, lx + w / 2];
    }
    if (ticks.length > 1 && extent(ticks[1])[0] < extent(ticks[0])[1] + 12) {
      ticks.shift();
      // the dropped label carried the year; the next month label takes it
      if (/^[A-Z][a-z]{2}$/.test(ticks[0].label)) ticks[0].label += " " + new Date(ticks[0].t).getUTCFullYear();
    }
    // thin evenly (every 2nd, 3rd...) until nothing collides, so the gaps
    // between labels stay regular; a label past the right edge is dropped
    ticks = ticks.filter(function (tk) { return extent(tk)[1] <= W - 2; });
    for (var stride = 1; stride < ticks.length; stride++) {
      var ok = true, lastEnd = -Infinity;
      for (var ti = 0; ti < ticks.length; ti += stride) {
        var ex = extent(ticks[ti]);
        if (ex[0] < lastEnd + 12) { ok = false; break; }
        lastEnd = ex[1];
      }
      if (ok) break;
    }
    ticks.forEach(function (tk, ti) {
      if (ti % stride) return;
      var t = svgEl("text", { x: x(tk.t), y: H - 8, class: "g-xlabel", "text-anchor": tk.anchor });
      t.textContent = tk.label;
      svg.appendChild(t);
    });

    // gridlines and y labels
    for (var v = 0; v <= yTop + 1e-6; v += step) {
      var gy = yv(v);
      if (v > 0) svg.appendChild(svgEl("line", { x1: padL, y1: gy, x2: padL + plotW, y2: gy, class: "g-grid" }));
      var yl = svgEl("text", { x: padL - 8, y: gy + 4, class: "g-ylabel" });
      yl.textContent = fmtAxis(v);
      svg.appendChild(yl);
    }

    // layers, bottom to top
    function cum(d, i) {
      var s = 0;
      for (var k = 0; k <= i; k++) s += d.vals[k];
      return s;
    }
    view.layers.forEach(function (p, i) {
      var upper = pts.map(function (d) { return x(d.t).toFixed(1) + "," + yv(cum(d, i)).toFixed(1); });
      var lower = pts.slice().reverse().map(function (d) {
        return x(d.t).toFixed(1) + "," + yv(i === 0 ? 0 : cum(d, i - 1)).toFixed(1);
      });
      svg.appendChild(svgEl("polygon", { points: upper.concat(lower).join(" "), class: "g-area", fill: tint(p.color, 0.3) }));
      var edge = pts.filter(function (d) { return d.t >= p.t0; })
        .map(function (d) { return x(d.t).toFixed(1) + "," + yv(cum(d, i)).toFixed(1); });
      if (edge.length > 1) svg.appendChild(svgEl("polyline", { points: edge.join(" "), class: "g-line", stroke: p.color }));
    });
    svg.appendChild(svgEl("line", { x1: padL, y1: base, x2: padL + plotW, y2: base, class: "g-axis" }));
    svg.appendChild(svgEl("circle", { cx: x(t1), cy: yv(maxV), r: 4.5, class: "g-dot-end" }));

    // hover layer
    var cross = svgEl("line", { x1: 0, y1: padT, x2: 0, y2: base, class: "g-cross" });
    var dot = svgEl("circle", { r: 4.5, class: "g-dot-hover" });
    svg.appendChild(cross);
    svg.appendChild(dot);

    var tip = el("div", "g-tip");
    tip.setAttribute("aria-live", "polite");
    host.appendChild(svg);
    host.appendChild(tip);

    if (animate && !reduceMotion) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { svg.classList.remove("g-enter"); });
      });
    }

    function show(i, layer) {
      active = i;
      var d = pts[i], px = x(d.t), isToday = d.t >= today;
      var measured = !isToday && view.layers.some(function (p) { return p.measured[d.t]; });
      host.classList.add("hovering");
      cross.setAttribute("x1", px);
      cross.setAttribute("x2", px);
      dot.setAttribute("cx", px);
      dot.setAttribute("cy", yv(d.total));

      tip.textContent = "";
      var pre = isToday || measured ? "" : "≈ ";
      tip.appendChild(el("strong", null, pre + fmtK(d.total) + (isToday ? "+" : "")));
      tip.appendChild(el("span", null, (isToday ? "Today \u00b7 " + fullDate(d.t) : (measured ? "Measured" : "Estimate") + " \u00b7 " + stopLabel(d.t, view))));
      if (view.kind === "stack") {
        var rows = el("ul", "g-tip-rows");
        projects.forEach(function (p) {
          var k = view.layers.indexOf(p);
          if (k < 0 || d.vals[k] <= 0) return;
          var li = el("li", k === layer ? "is-hover" : null);
          var key = el("i", "g-key");
          key.style.background = p.color;
          li.appendChild(key);
          li.appendChild(el("em", null, p.name));
          li.appendChild(el("b", null, fmtK(d.vals[k]) + (isToday ? "+" : "")));
          rows.appendChild(li);
        });
        if (rows.childNodes.length) tip.appendChild(rows);
        if (layer >= 0 && pointerType === "mouse") {
          tip.appendChild(el("small", "g-tip-hint", "Click to see " + view.layers[layer].name + " on its own"));
        }
      }

      var box = host.getBoundingClientRect();
      var sx = (px / W) * box.width;
      var half = tip.offsetWidth / 2 + 4;
      tip.style.left = Math.max(half, Math.min(box.width - half, sx)) + "px";
      tip.style.top = ((yv(d.total) / H) * box.height) + "px";
    }
    function hide() { host.classList.remove("hovering"); }

    function locate(clientX, clientY) {
      var box = svg.getBoundingClientRect();
      var rel = ((clientX - box.left) / box.width) * W;
      var best = 0, bd = Infinity;
      for (var k = 0; k < pts.length; k++) {
        var dd = Math.abs(x(pts[k].t) - rel);
        if (dd < bd) { bd = dd; best = k; }
      }
      // which stacked layer is under the pointer, if any
      var layer = -1;
      if (view.kind === "stack" && clientY != null) {
        var py = ((clientY - box.top) / box.height) * H;
        var val = (base - py) / plotH * yTop, c = 0, d = pts[best];
        if (val >= 0 && val <= d.total) {
          for (var j = 0; j < d.vals.length; j++) {
            c += d.vals[j];
            if (d.vals[j] > 0 && val <= c) { layer = j; break; }
          }
        }
      }
      return { i: best, layer: layer };
    }

    svg.addEventListener("pointermove", function (ev) { pointerType = ev.pointerType || "mouse"; });
    svg.addEventListener("mousemove", function (ev) {
      var at = locate(ev.clientX, ev.clientY);
      show(at.i, at.layer);
      svg.style.cursor = at.layer >= 0 ? "pointer" : "";
    });
    svg.addEventListener("mouseleave", function () {
      svg.style.cursor = "";
      if (document.activeElement !== host) hide();
    });
    svg.addEventListener("click", function (ev) {
      if (view.kind !== "stack" || pointerType !== "mouse") return;
      var at = locate(ev.clientX, ev.clientY);
      if (at.layer >= 0) select(view.layers[at.layer].id);
    });
    svg.addEventListener("touchstart", function (ev) {
      pointerType = "touch";
      if (ev.touches && ev.touches.length) show(locate(ev.touches[0].clientX).i, -1);
    }, { passive: true });
    svg.addEventListener("touchmove", function (ev) {
      if (ev.touches && ev.touches.length) show(locate(ev.touches[0].clientX).i, -1);
    }, { passive: true });

    api = { show: show, hide: hide, count: pts.length };
  }

  function select(id, fromKeyboard) {
    if (!byId[id] && id !== "all") return;
    sel = id;
    chips.forEach(function (c) {
      var on = c.getAttribute("data-id") === id;
      c.setAttribute("aria-checked", on ? "true" : "false");
      c.tabIndex = on ? 0 : -1;
      c.classList.toggle("is-on", on);
      if (on) {
        if (fromKeyboard) c.focus();
        revealChip(c);
      }
    });
    renderSummary();
    view = buildView(id);
    active = -1;
    draw(true);
    if (document.activeElement === host && api.count) api.show(api.count - 1, -1);
  }

  // keyboard on the chart: arrows / Home / End step through the stops
  host.addEventListener("focus", function () {
    if (api.count) api.show(active >= 0 ? active : api.count - 1, -1);
  });
  host.addEventListener("blur", function () { api.hide(); });
  host.addEventListener("keydown", function (ev) {
    if (!api.count) return;
    var i = active >= 0 ? active : api.count - 1;
    if (ev.key === "ArrowLeft") i = Math.max(0, i - 1);
    else if (ev.key === "ArrowRight") i = Math.min(api.count - 1, i + 1);
    else if (ev.key === "Home") i = 0;
    else if (ev.key === "End") i = api.count - 1;
    else if (ev.key === "Escape") { api.hide(); return; }
    else return;
    ev.preventDefault();
    api.show(i, -1);
  });

  // a tap anywhere else puts the tooltip away on touch screens
  document.addEventListener("touchstart", function (ev) {
    if (!host.contains(ev.target)) api.hide();
  }, { passive: true });

  // first paint: "All projects", no fade
  chips.forEach(function (c, i) {
    c.setAttribute("aria-checked", i === 0 ? "true" : "false");
    c.tabIndex = i === 0 ? 0 : -1;
    c.classList.toggle("is-on", i === 0);
  });
  renderSummary();
  draw(false);

  // geometry is measured, so a width change needs a redraw
  var lastW = host.clientWidth, timer;
  window.addEventListener("resize", function () {
    if (host.clientWidth === lastW) return;
    lastW = host.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(function () {
      draw(false);
      if (filter && filter.updateFades) filter.updateFades();
    }, 150);
  });
})();
