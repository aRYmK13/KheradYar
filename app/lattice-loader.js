/* ==========================================================================
   LatticeLoader — پورتِ بدونِ وابستگی از React Bits
   همان منطق: یک الگوی تأخیر برای هر خانه، چرخهٔ نور، تیک/ضربدرِ پایانی،
   و کرنومتری که با تمام‌شدن می‌ایستد.

   createLattice({ ... }) → { node, setStatus, setLabel, setElapsed, elapsed }
   ========================================================================== */
(function (global) {
  "use strict";

  var PATTERNS = {
    arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7.2, scale: 1 } },
    dots: { 3: { cells: [0, 1, 2, 0, 1, 2, 0, 1, 2], loop: 3, scale: 2.4 } },
    ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 4.8, scale: 1.5 } },
    spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.2, lit: 0.35 } },
    orbit: {
      3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.2 },
      4: { cells: [0, 1, 2, 3, 11, null, null, 4, 10, null, null, 5, 9, 8, 7, 6], loop: 6, scale: 1.2, lit: 0.45 }
    },
    snake: {
      3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1, lit: 0.35 },
      4: { cells: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12], loop: 16, scale: 1, lit: 0.25 }
    },
    sweep: { 4: { cells: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6], loop: 5, scale: 1, lit: 0.45 } },
    spin: { 4: { cells: [0, 0, 1, 1, 0, 0, 1, 1, 3, 3, 2, 2, 3, 3, 2, 2], loop: 4, scale: 1.6, lit: 0.35 } },
    rain: { 4: { cells: [0, 2, 1, 3, 1, 3, 2, 4, 2, 4, 3, 5, 3, 5, 4, 6], loop: 4, scale: 1.2, lit: 0.35 } },
    pulse: { 4: { cells: [2, 1, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 2, 1, 1, 2], loop: 2.4, scale: 2.5, lit: 0.45 } }
  };

  var DEFAULT_PATTERN = { 3: "orbit", 4: "sweep" };

  var MARKS = {
    3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] },
    4: { done: [7, 8, 10, 13], error: [0, 3, 5, 6, 9, 10, 12, 15] }
  };

  function resolvePattern(pattern, grid) {
    if (typeof pattern === "string") {
      var named = PATTERNS[pattern];
      return (named && named[grid]) || PATTERNS[DEFAULT_PATTERN[grid]][grid];
    }
    var cells = [];
    for (var i = 0; i < grid * grid; i++) {
      var v = pattern && pattern.cells ? pattern.cells[i] : null;
      cells.push(v == null ? null : v);
    }
    var max = 0;
    cells.forEach(function (v) {
      if (v != null && v > max) max = v;
    });
    return {
      cells: cells,
      loop: pattern && pattern.loop != null ? pattern.loop : max + 4.2,
      scale: pattern && pattern.scale != null ? pattern.scale : 1,
      lit: pattern && pattern.lit != null ? pattern.lit : 0.62
    };
  }

  function fmt(ds) {
    return ds < 600 ? (ds / 10).toFixed(1) + "s" : Math.floor(ds / 600) + "m " + ((ds % 600) / 10).toFixed(1) + "s";
  }

  function spoken(ds) {
    return ds < 600
      ? (ds / 10).toFixed(1) + " seconds"
      : Math.floor(ds / 600) + " minutes " + ((ds % 600) / 10).toFixed(1) + " seconds";
  }

  function span(cls) {
    var s = document.createElement("span");
    s.className = cls;
    return s;
  }

  function createLattice(o) {
    o = o || {};

    var n = o.grid === 4 ? 4 : 3;
    var pat = resolvePattern(o.pattern || DEFAULT_PATTERN[n], n);
    var marks = MARKS[n];
    var step = o.step || 90;
    var d = step * pat.scale;
    var cycle = Math.round(pat.loop * d);

    var cellSize = o.cellSize || 6;
    var gap = o.gap || 2;
    var fontSize = o.fontSize || 14;
    var color = o.color || "currentColor";
    var doneColor = o.doneColor || "#22c55e";
    var errorColor = o.errorColor || "#ef4444";
    var glowColor = o.glowColor || "";
    var idleOpacity = o.idleOpacity != null ? o.idleOpacity : 0.15;
    var showTimer = o.showTimer !== false;
    var format = typeof o.format === "function" ? o.format : fmt;
    var say = typeof o.say === "function" ? o.say : spoken;

    var status = o.status || "working";
    var lastMark = status === "working" ? "done" : status;
    var ds = 0;
    var tick = 0;
    var startedAt = 0;

    var root = span("lattice-loader" + (o.className ? " " + o.className : ""));
    root.setAttribute("role", "status");
    root.setAttribute("data-status", status);
    root.setAttribute("data-shape", o.shape || "round");
    if (o.glow) root.setAttribute("data-glow", "");

    root.style.setProperty("--ll-n", n);
    root.style.setProperty("--ll-cell", cellSize + "px");
    root.style.setProperty("--ll-gap", gap + "px");
    root.style.setProperty("--ll-font", fontSize + "px");
    root.style.setProperty("--ll-color", color);
    root.style.setProperty("--ll-mark", status === "error" ? errorColor : doneColor);
    root.style.setProperty("--ll-idle", idleOpacity);
    root.style.setProperty("--ll-glow", glowColor || color);
    root.style.setProperty("--ll-mark-glow", glowColor || (status === "error" ? errorColor : doneColor));
    root.style.setProperty("--ll-cycle", cycle + "ms");

    var grid = span("lattice-loader__grid");
    grid.setAttribute("aria-hidden", "true");

    var run = span("lattice-loader__layer lattice-loader__run");
    var markLayer = span("lattice-loader__layer lattice-loader__mark");

    var markCells = [];

    pat.cells.forEach(function (unit, i) {
      var c = span("lattice-loader__cell");
      if (unit == null) c.setAttribute("data-hole", "");
      if (pat.lit && pat.lit !== 0.62) c.setAttribute("data-lit", Math.round(pat.lit * 100));
      if (unit != null) c.style.animationDelay = Math.round(unit * d) + "ms";
      run.appendChild(c);
    });

    pat.cells.forEach(function (_, i) {
      var c = span("lattice-loader__cell");
      markCells.push(c);
      markLayer.appendChild(c);
    });

    grid.appendChild(run);
    grid.appendChild(markLayer);
    root.appendChild(grid);

    var labelWrap = span("lattice-loader__label");
    labelWrap.setAttribute("aria-hidden", "true");
    var labels = { working: span("lattice-loader__text"), done: span("lattice-loader__text"), error: span("lattice-loader__text") };
    labels.working.textContent = o.label || "Thinking";
    labels.done.textContent = o.doneLabel || "Done in";
    labels.error.textContent = o.errorLabel || "Failed after";
    Object.keys(labels).forEach(function (k) {
      if (k === status) labels[k].setAttribute("data-active", "");
      labelWrap.appendChild(labels[k]);
    });
    root.appendChild(labelWrap);

    var timer = null;
    if (showTimer) {
      timer = span("lattice-loader__timer");
      timer.setAttribute("aria-hidden", "true");
      timer.textContent = format(0);
      root.appendChild(timer);
    }

    var sr = span("lattice-loader__sr");
    sr.textContent = (o.label || "Thinking") + ", in progress";
    root.appendChild(sr);

    function paintMark(which) {
      var on = marks[which] || [];
      markCells.forEach(function (c, i) {
        if (on.indexOf(i) >= 0) c.setAttribute("data-on", "");
        else c.removeAttribute("data-on");
      });
    }

    function paint(v) {
      ds = v;
      if (timer) timer.textContent = format(ds);
    }

    function start() {
      startedAt = performance.now();
      paint(0);
      tick = setInterval(function () {
        paint(Math.floor((performance.now() - startedAt) / 100));
      }, 100);
    }

    function stop() {
      if (tick) clearInterval(tick);
      tick = 0;
    }

    function setStatus(s) {
      status = s;
      if (s !== "working") lastMark = s;
      root.setAttribute("data-status", s);
      root.style.setProperty("--ll-mark", s === "error" ? errorColor : doneColor);
      root.style.setProperty("--ll-mark-glow", glowColor || (s === "error" ? errorColor : doneColor));
      Object.keys(labels).forEach(function (k) {
        if (k === s) labels[k].setAttribute("data-active", "");
        else labels[k].removeAttribute("data-active");
      });
      paintMark(lastMark);

      if (s === "working") {
        if (!tick) start();
        sr.textContent = (o.label || "Thinking") + ", in progress";
      } else {
        stop();
        sr.textContent =
          (s === "done" ? o.doneLabel || "Done in" : o.errorLabel || "Failed after") +
          (showTimer ? " " + say(ds) : "");
      }
    }

    paintMark(lastMark);

    if (o.elapsed != null) {
      paint(Math.round(o.elapsed * 10));
    } else if (status === "working") {
      start();
    }

    return {
      node: root,
      setStatus: setStatus,
      setLabel: function (text) {
        labels.working.textContent = text;
      },
      setElapsed: function (sec) {
        stop();
        paint(Math.round(sec * 10));
      },
      elapsed: function () {
        return ds;
      },
      destroy: function () {
        stop();
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  global.createLattice = createLattice;
})(window);
