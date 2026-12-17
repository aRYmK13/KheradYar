/* ==========================================================================
   GlassIcons — پورتِ بدونِ ری‌اکت (مسیرِ DOM، نه WebGL)
   ---------------------------------------------------------------------------
   از کامپوننتِ React Bits همان چیزهایی مانده که چهرهٔ شیشه را می‌سازد:
   کارتِ گرادیانیِ کج، لایهٔ شیشه با backdrop-filter، نقشهٔ سایه/درخششِ
   ساخته‌شده روی canvas، و همان فیزیکِ فنری برای ورود/هاور/فشار/پارالاکس.
   شیدرِ WebGL2 عمداً حذف شده: روی file:// و مرورگرهای بی‌WebGL2 هم باید
   همین‌قدر خوب دیده شود، و یک آیکونِ شناور ارزشِ یک بافرِ GPU ندارد.
   ========================================================================== */

(function () {
  "use strict";

  var GRADIENTS = {
    purple: "linear-gradient(135deg, hsl(237, 37%, 48%), hsl(236, 52%, 31%))",
    indigo: "linear-gradient(135deg, hsl(236, 33%, 51%), hsl(237, 52%, 33%))",
    blue: "linear-gradient(135deg, hsl(236, 48%, 41%), hsl(237, 52%, 30%))"
  };

  var MAPS = new Map();

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function ease(t) {
    return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  }

  function fade(from, to, t) {
    var x = clamp((t - from) / (to - from), 0, 1);
    return x * x * (3 - 2 * x);
  }

  function drive(value, velocity, target, stiffness, damping, dt) {
    var next = velocity + (stiffness * (target - value) - damping * velocity) * dt;
    return [value + next * dt, next];
  }

  /* نقشهٔ سایه و درخششِ لبه — همان حلقهٔ canvasِ کامپوننت */
  function buildMaps(size, radius, bevel) {
    var key = size + ":" + radius + ":" + bevel;
    if (MAPS.has(key)) return MAPS.get(key);

    var res = 2;
    var w = Math.max(8, Math.round(size * res));
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = w;
    var ctx = canvas.getContext("2d");
    if (!ctx) return null;

    var shine = ctx.createImageData(w, w);
    var shade = ctx.createImageData(w, w);
    var r = Math.min(radius * res, w / 2);
    var band = Math.max(1, bevel * res);
    var half = w / 2;
    var lx = -0.55;
    var ly = -0.83;

    for (var y = 0; y < w; y++) {
      for (var x = 0; x < w; x++) {
        var px = x + 0.5 - half;
        var py = y + 0.5 - half;
        var qx = Math.abs(px) - (half - r);
        var qy = Math.abs(py) - (half - r);
        var ox = Math.max(qx, 0);
        var oy = Math.max(qy, 0);
        var distance = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
        var nx = 0;
        var ny = 0;
        if (qx > 0 && qy > 0) {
          var len = Math.hypot(ox, oy) || 1;
          nx = (ox / len) * Math.sign(px);
          ny = (oy / len) * Math.sign(py);
        } else if (qx > qy) {
          nx = Math.sign(px);
        } else {
          ny = Math.sign(py);
        }
        var inside = -distance;
        var t = inside >= band ? 0 : inside <= 0 ? 1 : 1 - inside / band;
        var slope = Math.pow(t, 2.2);
        var i = (y * w + x) * 4;

        var facing = nx * lx + ny * ly;
        var edge = inside <= 0 ? 0 : Math.min(1, inside / (1.2 * res));
        var glow =
          (Math.max(0, facing) * 0.95 + Math.max(0, -facing) * 0.35) * t * t * t * edge;
        shine.data[i] = 255;
        shine.data[i + 1] = 255;
        shine.data[i + 2] = 255;
        shine.data[i + 3] = Math.round(255 * Math.min(1, glow));

        var dim = (Math.max(0, -facing) * 0.75 + 0.25) * t * t * edge;
        shade.data[i + 3] = Math.round(255 * Math.min(1, dim));

        /* فقط برای اینکه slope در بهینه‌سازی حذف نشود */
        void slope;
      }
    }

    ctx.putImageData(shine, 0, 0);
    var shineUrl = canvas.toDataURL();
    ctx.putImageData(shade, 0, 0);
    var shadeUrl = canvas.toDataURL();

    var maps = { shineUrl: shineUrl, shadeUrl: shadeUrl };
    MAPS.set(key, maps);
    return maps;
  }

  function createGlassDock(o) {
    o = o || {};

    var size = o.size || 56;
    var roundness = o.roundness == null ? 0.6 : o.roundness;
    var bevel = o.bevel == null ? 0.6 : o.bevel;
    var frost = o.frost == null ? 0.2 : o.frost;
    var shine = o.shine == null ? 0.85 : o.shine;
    var tint = o.tint || "#dfdfdf";
    var tintOpacity = o.tintOpacity == null ? 0.2 : o.tintOpacity;
    var tilt = o.tilt == null ? 30 : o.tilt;
    var spread = o.spread == null ? 0.38 : o.spread;
    var parallax = o.parallax == null ? 1 : o.parallax;
    var label = o.label || "دستیار";
    var href = o.href || "yavar.html";
    var color = GRADIENTS[o.color] || o.color || GRADIENTS.purple;
    var glyph =
      o.icon ||
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
        '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/>' +
        '<path d="M18.5 15.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z"/></svg>';

    var reduce =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var tile = Math.max(24, Math.round(size));
    var radius = Math.round((tile / 2) * clamp(roundness, 0, 1));
    var edge = Math.max(2, Math.round(tile * 0.26 * clamp(bevel, 0, 1)));
    var maps = buildMaps(tile, radius, edge);

    var wrap = document.createElement("div");
    wrap.className = "glass-dock";

    var a = document.createElement("a");
    a.className = "glass-icon";
    a.href = href;
    a.setAttribute("aria-label", label);
    a.setAttribute("data-glass-icon", "");

    var plate = document.createElement("span");
    plate.className = "glass-icon-plate";
    plate.style.background = color;

    var glass = document.createElement("span");
    glass.className = "glass-icon-glass";
    var filter =
      "blur(" + (2 + clamp(frost, 0, 1) * 10).toFixed(1) + "px) saturate(1.4)";
    glass.style.backdropFilter = filter;
    glass.style.webkitBackdropFilter = filter;

    if (maps) {
      var sh = document.createElement("span");
      sh.className = "glass-icon-shade";
      sh.style.backgroundImage = "url(" + maps.shadeUrl + ")";
      var sn = document.createElement("span");
      sn.className = "glass-icon-shine";
      sn.style.backgroundImage = "url(" + maps.shineUrl + ")";
      glass.appendChild(sh);
      glass.appendChild(sn);
    }

    var face = document.createElement("span");
    face.className = "glass-icon-face";
    var glyphEl = document.createElement("span");
    glyphEl.className = "glass-icon-glyph";
    glyphEl.innerHTML = glyph;
    face.appendChild(glyphEl);

    var labelEl = document.createElement("span");
    labelEl.className = "glass-icon-label";
    labelEl.textContent = label;

    a.appendChild(plate);
    a.appendChild(glass);
    a.appendChild(face);
    a.appendChild(labelEl);
    wrap.appendChild(a);

    wrap.style.setProperty("--gi-size", tile + "px");
    wrap.style.setProperty("--gi-radius", radius + "px");
    wrap.style.setProperty("--gi-tint", "color-mix(in srgb, " + tint + " " + Math.round(clamp(tintOpacity, 0, 1) * 100) + "%, transparent)");
    wrap.style.setProperty("--gi-shine", clamp(shine, 0, 1));
    wrap.style.setProperty("--gi-spread", clamp(spread, 0, 1));
    wrap.style.setProperty("--gi-tilt", tilt + "deg");

    /* -------------------------------------------------------------- حرکت */

    var st = {
      h: 0,
      hv: 0,
      ht: 0,
      p: 0,
      pv: 0,
      pt: 0,
      x: 0,
      xv: 0,
      xt: 0,
      y: 0,
      yv: 0,
      yt: 0,
      e: reduce ? 1 : 0,
      ev: 0,
      et: reduce ? 1 : 0
    };
    var raf = 0;
    var last = 0;

    function apply() {
      var enter = clamp(st.e, 0, 1);
      var swing = ease((enter - 0.18) / 0.82);
      var hover = st.h;
      var liftY = -0.06 * tile * hover;
      var glassScale = (1 - 0.08 * st.p) * (0.92 + 0.08 * ease(enter));
      var shift = [-st.x * parallax * 0.07 * tile, -st.y * parallax * 0.07 * tile];
      var angle = (tilt + 10 * hover) * swing;
      var reach = spread * (0.26 + 0.08 * hover) * tile * swing;

      glass.style.transform =
        "translate3d(0," + liftY.toFixed(2) + "px,0) scale(" + glassScale.toFixed(4) + ")";
      glass.style.opacity = fade(0, 0.55, enter).toFixed(3);

      face.style.transform =
        "translate3d(0," +
        (liftY + (1 - ease((enter - 0.25) / 0.75)) * 0.1 * tile).toFixed(2) +
        "px,0) scale(" +
        glassScale.toFixed(4) +
        ")";
      face.style.opacity = fade(0.3, 0.85, enter).toFixed(3);

      plate.style.transform =
        "translate(" +
        shift[0].toFixed(2) +
        "px," +
        shift[1].toFixed(2) +
        "px) scale(" +
        (1 - 0.08 * st.p).toFixed(4) +
        ") rotate(" +
        angle.toFixed(3) +
        "deg) translate(" +
        reach.toFixed(2) +
        "px," +
        (-reach).toFixed(2) +
        "px)";
      plate.style.opacity = fade(0, 0.35, enter).toFixed(3);
    }

    function tick(now) {
      raf = 0;
      var time = now / 1000;
      var dt = last ? Math.min(1 / 30, time - last) : 1 / 60;
      last = time;
      var steps = Math.max(1, Math.ceil(dt * 240));
      var h = dt / steps;
      var moving = false;

      if (reduce) {
        st.h = st.ht;
        st.p = st.pt;
        st.x = st.xt;
        st.y = st.yt;
        st.e = st.et;
        apply();
        last = 0;
        return;
      }

      for (var k = 0; k < steps; k++) {
        var r1 = drive(st.h, st.hv, st.ht, 170, 24, h);
        st.h = r1[0];
        st.hv = r1[1];
        var r2 = drive(st.p, st.pv, st.pt, 420, 40, h);
        st.p = r2[0];
        st.pv = r2[1];
        var r3 = drive(st.x, st.xv, st.xt, 90, 19, h);
        st.x = r3[0];
        st.xv = r3[1];
        var r4 = drive(st.y, st.yv, st.yt, 90, 19, h);
        st.y = r4[0];
        st.yv = r4[1];
        var r5 = drive(st.e, st.ev, st.et, 60, 15.5, h);
        st.e = r5[0];
        st.ev = r5[1];
      }

      var pairs = [
        ["h", "hv", "ht"],
        ["p", "pv", "pt"],
        ["x", "xv", "xt"],
        ["y", "yv", "yt"],
        ["e", "ev", "et"]
      ];
      for (var i = 0; i < pairs.length; i++) {
        var v = pairs[i][0];
        var vel = pairs[i][1];
        var tgt = pairs[i][2];
        if (Math.abs(st[tgt] - st[v]) < 0.0005 && Math.abs(st[vel]) < 0.001) {
          st[v] = st[tgt];
          st[vel] = 0;
        } else {
          moving = true;
        }
      }

      apply();
      if (moving) raf = requestAnimationFrame(tick);
      else last = 0;
    }

    function wake() {
      if (!raf) raf = requestAnimationFrame(tick);
    }

    a.addEventListener("pointerenter", function (e) {
      if (e.pointerType === "touch") return;
      st.ht = 1;
      wake();
    });
    a.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch") return;
      var rect = a.getBoundingClientRect();
      st.xt = clamp((((e.clientX - rect.left) / rect.width) * 2 - 1), -1, 1);
      st.yt = clamp((((e.clientY - rect.top) / rect.height) * 2 - 1), -1, 1);
      wake();
    });
    a.addEventListener("pointerleave", function () {
      st.ht = 0;
      st.xt = 0;
      st.yt = 0;
      st.pt = 0;
      wake();
    });
    a.addEventListener("pointerdown", function () {
      st.pt = 1;
      wake();
    });
    a.addEventListener("pointerup", function () {
      st.pt = 0;
      wake();
    });
    a.addEventListener("pointercancel", function () {
      st.pt = 0;
      wake();
    });
    a.addEventListener("focus", function () {
      if (!a.matches(":focus-visible")) return;
      st.ht = 1;
      wake();
    });
    a.addEventListener("blur", function () {
      st.ht = 0;
      wake();
    });

    /* ورودِ نرم وقتی آیکون به دید می‌رسد */
    if (!reduce && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(
        function (entries) {
          if (!entries.some(function (en) {
            return en.isIntersecting;
          })) {
            return;
          }
          io.disconnect();
          st.et = 1;
          wake();
        },
        { threshold: 0.15 }
      );
      io.observe(wrap);
    } else {
      st.et = 1;
    }

    apply();
    wake();

    return {
      node: wrap,
      destroy: function () {
        if (raf) cancelAnimationFrame(raf);
      }
    };
  }

  window.createGlassDock = createGlassDock;

  /* سوارکردنِ خودکار در گوشهٔ هر صفحه — در دستیار لازم نیست، خودش آن‌جاست */
  function autoMount() {
    var body = document.body;
    if (!body || body.hasAttribute("data-no-dock")) return;
    var file = (location.pathname.split("/").pop() || "").toLowerCase();
    if (file === "yavar.html") return;
    if (document.querySelector(".glass-dock")) return;
    body.appendChild(
      createGlassDock({
        href: "yavar.html",
        label: "دستیار",
        size: 56,
        color: "linear-gradient(135deg, hsl(237, 52%, 35%), hsl(236, 52%, 23%))",
        tint: "#a7a9d3",
        tintOpacity: 0.16,
        frost: 0.22,
        shine: 0.9,
        tilt: 30,
        spread: 0.38
      }).node
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoMount);
  } else {
    autoMount();
  }
})();
