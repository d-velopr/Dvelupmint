/*
 * Dvelupmint portfolio traffic chart (home "Web App Analytics").
 *
 * Modelled on the Never Ending A&R growth chart: stacked areas from zero, a
 * bright line on each layer's top edge, alternating year bands, a gridded
 * y-axis in round steps, and a crosshair + tooltip that follows the pointer,
 * finger or arrow keys. Hand-rolled SVG; the site ships no chart library.
 *
 * Data comes from the JSON block #traffic-data in index.html. Only two
 * things are known per project: its launch date and its total traffic
 * today. Each layer therefore runs in a straight line from 0 at launch to
 * that total, and every point before today is labelled as an estimate. When
 * real history arrives, give a project a "points" array and it replaces the
 * straight line for that project between the points it covers.
 *
 * Layers stack oldest launch at the bottom, and each project's colour is
 * fixed in the data (the slot order was validated for adjacent-layer
 * colour-blind separation on the #1f2122 panel), so a colour never moves
 * when a project is added. Text is never drawn in a series colour.
 */
(function () {
  "use strict";

  var host = document.querySelector('[data-chart="traffic"]');
  var source = document.getElementById("traffic-data");
  if (!host || !source) return;

  var data;
  try { data = JSON.parse(source.textContent); } catch (e) { return; }

  var SURFACE = "#1f2122";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function ts(iso) {
    var p = String(iso).split("-");
    return Date.UTC(+p[0], +p[1] - 1, +(p[2] || 1));
  }

  var today = ts(data.asOf);
  var all = data.projects;
  var live = all.filter(function (p) { return p.launch && p.total != null; });
  // stack order: oldest launch at the bottom
  var stack = live.slice().sort(function (a, b) { return ts(a.launch) - ts(b.launch); });
  // knots: 0 at launch, any measured {date, total} points, today's total.
  // Between knots the value is a straight line.
  stack.forEach(function (p) {
    p.t0 = ts(p.launch);
    p.knots = [[p.t0, 0]]
      .concat((p.points || []).map(function (k) { return [ts(k.date), k.total]; }))
      .concat([[today, p.total]])
      .sort(function (a, b) { return a[0] - b[0]; });
  });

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

  // sample points: the first of every month from the first launch, every
  // launch date, and today
  var times = {};
  var first = new Date(stack[0].t0);
  for (var y = first.getUTCFullYear(), m = first.getUTCMonth(); ; m++) {
    var t = Date.UTC(y, m, 1);
    if (t > today) break;
    times[t] = true;
  }
  stack.forEach(function (p) { times[p.t0] = true; });
  times[today] = true;
  var pts = Object.keys(times).map(Number).sort(function (a, b) { return a - b; })
    .filter(function (t) { return t >= stack[0].t0; })
    .map(function (t) {
      var vals = stack.map(function (p) { return valueAt(p, t); });
      return { t: t, vals: vals, total: vals.reduce(function (s, v) { return s + v; }, 0) };
    });

  function fmtK(n) {
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
    return String(Math.round(n));
  }
  function fmtAxis(n) {
    return n === 0 ? "0" : Math.round(n / 1000) + "K";
  }
  function longDate(t) {
    var d = new Date(t);
    return MON[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear();
  }
  function monthYear(t) {
    var d = new Date(t);
    return MON[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }

  // a deep tint of the series colour over the panel, like the reference
  // chart's fills: the bright top line carries identity, the fill reads as
  // the layer's body without becoming a saturated block
  function tint(hex, amount) {
    var a = parseInt(hex.slice(1), 16), b = parseInt(SURFACE.slice(1), 16);
    var r = Math.round(((a >> 16) & 255) * amount + ((b >> 16) & 255) * (1 - amount));
    var g = Math.round(((a >> 8) & 255) * amount + ((b >> 8) & 255) * (1 - amount));
    var bl = Math.round((a & 255) * amount + (b & 255) * (1 - amount));
    return "rgb(" + r + "," + g + "," + bl + ")";
  }

  function niceStep(max) {
    var raw = max / 5, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var steps = [1, 1.5, 2, 2.5, 3, 5, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * mag >= raw) return steps[i] * mag;
    return 10 * mag;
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

  /* ---- legend: site order, colour key + today's total ---- */
  var legend = host.parentNode.querySelector(".growth-legend");
  if (legend) {
    legend.textContent = "";
    all.forEach(function (p) {
      var li = el("li");
      if (p.color && p.total != null) {
        var key = el("span", "growth-key");
        key.style.background = p.color;
        key.setAttribute("aria-hidden", "true");
        li.appendChild(key);
        li.appendChild(el("span", null, p.name));
        li.appendChild(el("b", null, fmtK(p.total) + "+"));
      } else {
        li.className = "growth-legend-pending";
        li.appendChild(el("span", null, p.name + " · launching soon"));
      }
      legend.appendChild(li);
    });
  }

  var active = -1;

  function draw() {
    var W = Math.max(280, Math.round(host.clientWidth || 760));
    var narrow = W < 460;
    var H = narrow ? 260 : 340;
    var padL = narrow ? 38 : 48, padR = 8, padT = 12, padB = 28;
    var plotW = W - padL - padR, plotH = H - padT - padB;

    var maxV = pts[pts.length - 1].total;
    var step = niceStep(maxV), yTop = Math.ceil(maxV / step) * step;
    if (yTop - maxV < step * 0.25) yTop += step;
    var t0 = pts[0].t, t1 = pts[pts.length - 1].t;

    var x = function (t) { return padL + ((t - t0) / (t1 - t0)) * plotW; };
    var yv = function (v) { return padT + plotH - (v / yTop) * plotH; };
    var base = padT + plotH;

    var svg = svgEl("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "growth-svg",
      role: "img",
      "aria-label": "Estimated total traffic across the portfolio, from " +
        stack[0].name + "'s launch in " + monthYear(t0) + " to " + fmtK(maxV) +
        "+ on " + longDate(t1) + ". Values between launch and today are straight-line estimates."
    });

    // alternating year bands and year labels
    var y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
    var lastLabelX = -Infinity;
    for (var yr = y0; yr <= y1; yr++) {
      var a = Math.max(t0, Date.UTC(yr, 0, 1)), b = Math.min(t1, Date.UTC(yr + 1, 0, 1));
      if (yr % 2 === 0) {
        svg.appendChild(svgEl("rect", { x: x(a), y: padT, width: Math.max(0, x(b) - x(a)), height: plotH, class: "g-band" }));
      }
      var lx = yr === y0 ? x(a) : x(Date.UTC(yr, 0, 1));
      // the first (partial) year is start-anchored at the left edge and runs
      // right; the rest are centred on Jan 1. Drop the first one when its
      // sliver of year is too narrow for both labels to fit.
      if (yr === y0 && x(Date.UTC(yr + 1, 0, 1)) - lx < 56) continue;
      if (lx - lastLabelX < 40 || lx > padL + plotW - 14) continue;
      var lbl = svgEl("text", { x: lx, y: H - 8, class: "g-xlabel", "text-anchor": yr === y0 ? "start" : "middle" });
      lbl.textContent = yr;
      svg.appendChild(lbl);
      lastLabelX = lx;
    }

    // gridlines and y labels
    for (var v = 0; v <= yTop + 1; v += step) {
      var gy = yv(v);
      if (v > 0) svg.appendChild(svgEl("line", { x1: padL, y1: gy, x2: padL + plotW, y2: gy, class: "g-grid" }));
      var yl = svgEl("text", { x: padL - 8, y: gy + 4, class: "g-ylabel" });
      yl.textContent = fmtAxis(v);
      svg.appendChild(yl);
    }

    // stacked layers, bottom to top
    function cum(d, i) {
      var s = 0;
      for (var k = 0; k <= i; k++) s += d.vals[k];
      return s;
    }
    stack.forEach(function (p, i) {
      var upper = pts.map(function (d) { return x(d.t).toFixed(1) + "," + yv(cum(d, i)).toFixed(1); });
      var lower = pts.slice().reverse().map(function (d) {
        return x(d.t).toFixed(1) + "," + yv(i === 0 ? 0 : cum(d, i - 1)).toFixed(1);
      });
      svg.appendChild(svgEl("polygon", { points: upper.concat(lower).join(" "), class: "g-area", fill: tint(p.color, 0.3) }));
      // the bright edge only where the layer exists (from its launch on)
      var edge = pts.filter(function (d) { return d.t >= p.t0; })
        .map(function (d) { return x(d.t).toFixed(1) + "," + yv(cum(d, i)).toFixed(1); });
      if (edge.length > 1) svg.appendChild(svgEl("polyline", { points: edge.join(" "), class: "g-line", stroke: p.color }));
    });
    svg.appendChild(svgEl("line", { x1: padL, y1: base, x2: padL + plotW, y2: base, class: "g-axis" }));

    // today's end marker on the total
    svg.appendChild(svgEl("circle", { cx: x(t1), cy: yv(maxV), r: 4.5, class: "g-dot-end" }));

    // hover layer
    var cross = svgEl("line", { x1: 0, y1: padT, x2: 0, y2: base, class: "g-cross" });
    var dot = svgEl("circle", { r: 4.5, class: "g-dot-hover" });
    svg.appendChild(cross);
    svg.appendChild(dot);

    var tip = el("div", "g-tip");
    tip.setAttribute("aria-live", "polite");
    host.textContent = "";
    host.appendChild(svg);
    host.appendChild(tip);

    function show(i) {
      active = i;
      var d = pts[i], px = x(d.t), isToday = d.t >= today;
      host.classList.add("hovering");
      cross.setAttribute("x1", px);
      cross.setAttribute("x2", px);
      dot.setAttribute("cx", px);
      dot.setAttribute("cy", yv(d.total));

      tip.textContent = "";
      tip.appendChild(el("strong", null, isToday ? fmtK(d.total) + "+" : "≈ " + fmtK(d.total)));
      tip.appendChild(el("span", null, isToday ? "Today · " + longDate(d.t) : "Estimate · " + monthYear(d.t)));
      var rows = el("ul", "g-tip-rows");
      // site order, launched projects only
      all.forEach(function (p) {
        var k = stack.indexOf(p);
        if (k < 0 || d.vals[k] <= 0) return;
        var li = el("li");
        var key = el("i", "growth-key");
        key.style.background = p.color;
        li.appendChild(key);
        li.appendChild(el("em", null, p.name));
        li.appendChild(el("b", null, isToday ? fmtK(d.vals[k]) + "+" : fmtK(d.vals[k])));
        rows.appendChild(li);
      });
      if (rows.childNodes.length) tip.appendChild(rows);

      var box = host.getBoundingClientRect();
      var sx = (px / W) * box.width;
      var half = tip.offsetWidth / 2 + 4;
      tip.style.left = Math.max(half, Math.min(box.width - half, sx)) + "px";
      tip.style.top = ((yv(d.total) / H) * box.height) + "px";
    }
    function hide() {
      host.classList.remove("hovering");
    }
    function nearest(clientX) {
      var box = svg.getBoundingClientRect();
      var rel = ((clientX - box.left) / box.width) * W;
      var best = 0, bd = Infinity;
      for (var k = 0; k < pts.length; k++) {
        var dd = Math.abs(x(pts[k].t) - rel);
        if (dd < bd) { bd = dd; best = k; }
      }
      show(best);
    }

    svg.addEventListener("mousemove", function (ev) { nearest(ev.clientX); });
    svg.addEventListener("mouseleave", function () { if (document.activeElement !== host) hide(); });
    svg.addEventListener("touchstart", function (ev) {
      if (ev.touches && ev.touches.length) nearest(ev.touches[0].clientX);
    }, { passive: true });
    svg.addEventListener("touchmove", function (ev) {
      if (ev.touches && ev.touches.length) nearest(ev.touches[0].clientX);
    }, { passive: true });

    host.show = show;
    host.hide = hide;
    if (active >= 0 && host.classList.contains("hovering")) show(Math.min(active, pts.length - 1));
  }

  // keyboard: focus the chart, then arrows / Home / End step through months
  host.addEventListener("focus", function () { host.show(active >= 0 ? active : pts.length - 1); });
  host.addEventListener("blur", function () { host.hide(); });
  host.addEventListener("keydown", function (ev) {
    var i = active >= 0 ? active : pts.length - 1;
    if (ev.key === "ArrowLeft") i = Math.max(0, i - 1);
    else if (ev.key === "ArrowRight") i = Math.min(pts.length - 1, i + 1);
    else if (ev.key === "Home") i = 0;
    else if (ev.key === "End") i = pts.length - 1;
    else if (ev.key === "Escape") { host.hide(); return; }
    else return;
    ev.preventDefault();
    host.show(i);
  });

  // a tap anywhere else puts the tooltip away on touch screens
  document.addEventListener("touchstart", function (ev) {
    if (!host.contains(ev.target)) host.hide();
  }, { passive: true });

  draw();

  // geometry is measured, so a width change needs a redraw
  var lastW = host.clientWidth, timer;
  window.addEventListener("resize", function () {
    if (host.clientWidth === lastW) return;
    lastW = host.clientWidth;
    clearTimeout(timer);
    timer = setTimeout(draw, 150);
  });
})();
