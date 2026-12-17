/* ======================================================================
   خردیار — StarBorder (پورتِ وانیلا از React Bits)
   ستاره‌ای دنباله‌دار که روی لبهٔ دکمه‌ها می‌چرخد؛ با هاور تندتر و روشن‌تر
   می‌شود و با کلیک یک حلقهٔ نور دور تا دور می‌اندازد.

   همهٔ دکمه‌ها یک بومِ مشترک دارند و یک حلقهٔ rAF؛ هر نمونه فقط مستطیلِ
   خودش را پاک و بازرسم می‌کند، پس هزینه با تعداد دکمه‌ها خطی بالا نمی‌رود.
   استفاده:  new StarBorder(buttonElement, { accent: "#6c71b6" })
   ====================================================================== */
(function () {
  "use strict";

  var DEFAULTS = {
    color: "#ffffff",
    accent: "#c4c5e1",
    speed: 0.14, // دور بر ثانیه در حالتِ آرام
    hoverSpeed: 0.62, // دور بر ثانیه زیرِ اشاره‌گر
    thickness: 1.7,
    glow: 30,
    sparkles: 2,
    pulse: true
  };

  var list = [];
  var canvas = null;
  var ctx = null;
  var raf = 0;
  var prev = 0;
  var dpr = 1;
  var vw = 0;
  var vh = 0;
  var reduce = false;

  /* --- هندسهٔ مستطیلِ گرد ------------------------------------------------- */

  function metrics(w, h, r) {
    r = Math.max(1, Math.min(r, Math.min(w, h) / 2));
    var sx = Math.max(0, w - 2 * r);
    var sy = Math.max(0, h - 2 * r);
    var arc = (Math.PI * r) / 2;
    return { r: r, sx: sx, sy: sy, arc: arc, total: 2 * sx + 2 * sy + 4 * arc };
  }

  /* نقطهٔ روی محیط، به فاصلهٔ s از گوشهٔ بالا-چپ، ساعتگرد */
  function pointAt(x, y, w, h, m, s) {
    var P = m.total;
    var r = m.r;
    var t;
    s = s % P;
    if (s < 0) s += P;

    if (s <= m.sx) return [x + r + s, y];
    s -= m.sx;
    if (s <= m.arc) {
      t = -Math.PI / 2 + s / r;
      return [x + w - r + r * Math.cos(t), y + r + r * Math.sin(t)];
    }
    s -= m.arc;
    if (s <= m.sy) return [x + w, y + r + s];
    s -= m.sy;
    if (s <= m.arc) {
      t = s / r;
      return [x + w - r + r * Math.cos(t), y + h - r + r * Math.sin(t)];
    }
    s -= m.arc;
    if (s <= m.sx) return [x + w - r - s, y + h];
    s -= m.sx;
    if (s <= m.arc) {
      t = Math.PI / 2 + s / r;
      return [x + r + r * Math.cos(t), y + h - r + r * Math.sin(t)];
    }
    s -= m.arc;
    if (s <= m.sy) return [x, y + h - r - s];
    s -= m.sy;
    t = Math.PI + s / r;
    return [x + r + r * Math.cos(t), y + r + r * Math.sin(t)];
  }

  function trace(x, y, w, h, m, from, len) {
    var steps = Math.max(3, Math.ceil(Math.abs(len) / 4));
    ctx.beginPath();
    for (var i = 0; i <= steps; i++) {
      var p = pointAt(x, y, w, h, m, from + (len * i) / steps);
      if (i === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
  }

  function rgba(hex, alpha) {
    var h = String(hex || "").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (!isFinite(n)) return "rgba(108,113,182," + alpha + ")";
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
  }

  /* --- بومِ مشترک --------------------------------------------------------- */

  function ensureCanvas() {
    if (canvas) return true;

    canvas = document.createElement("canvas");
    canvas.className = "star-border__canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);

    ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      canvas = null;
      return false;
    }

    measure();
    window.addEventListener("resize", measure);
    return true;
  }

  function measure() {
    if (!canvas) return;
    vw = Math.max(1, window.innerWidth);
    vh = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* گردیِ گوشه‌ها ممکن است با مدیا‌کوئری عوض شود؛ کش را دور می‌ریزیم */
    for (var i = 0; i < list.length; i++) list[i].radius = 0;
  }

  function clearLast(inst) {
    var l = inst.last;
    if (!l) return;
    var pad = inst.opts.glow + 12;
    ctx.clearRect(l.x - pad, l.y - pad, l.w + pad * 2, l.h + pad * 2);
  }

  /* --- رسمِ یک دکمه ------------------------------------------------------- */

  function draw(inst, dt) {
    var el = inst.el;
    var rect = el.getBoundingClientRect();
    var pad = inst.opts.glow + 12;

    if (
      rect.width < 4 ||
      rect.height < 4 ||
      rect.bottom < -pad ||
      rect.top > vh + pad ||
      rect.right < -pad ||
      rect.left > vw + pad
    ) {
      inst.last = null;
      return;
    }

    if (!inst.radius) {
      var raw = parseFloat(window.getComputedStyle(el).borderTopLeftRadius);
      inst.radius = isFinite(raw) ? raw : 12;
    }

    var x = rect.left;
    var y = rect.top;
    var w = rect.width;
    var h = rect.height;
    var m = metrics(w, h, inst.radius);
    var P = m.total;

    inst.time += dt;
    inst.energy += ((inst.hover ? 1 : 0) - inst.energy) * Math.min(1, dt * 8);
    inst.phase = (inst.phase + dt * (inst.opts.speed + (inst.opts.hoverSpeed - inst.opts.speed) * inst.energy)) % 1;

    var len = Math.min(120, Math.max(34, P * 0.17));
    var head = inst.phase * P;
    var boost = 1 + inst.energy * 0.9;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    /* ۱) هالهٔ دنباله */
    trace(x, y, w, h, m, head - len * 2.1, len * 2.1);
    ctx.strokeStyle = inst.opts.accent;
    ctx.globalAlpha = 0.13 * boost;
    ctx.lineWidth = 8;
    ctx.stroke();

    /* ۲) بدنهٔ دنباله */
    trace(x, y, w, h, m, head - len, len);
    ctx.globalAlpha = 0.42 * boost;
    ctx.lineWidth = 3;
    ctx.stroke();

    /* ۳) سرِ روشن */
    trace(x, y, w, h, m, head - len * 0.46, len * 0.46);
    ctx.strokeStyle = inst.opts.color;
    ctx.globalAlpha = Math.min(1, 0.98 * boost);
    ctx.lineWidth = inst.opts.thickness + 0.5;
    ctx.stroke();

    /* ۴) تابشِ سر */
    var hp = pointAt(x, y, w, h, m, head);
    var radius = inst.opts.glow * (1 + inst.energy * 0.35);
    var g = ctx.createRadialGradient(hp[0], hp[1], 0, hp[0], hp[1], radius);
    g.addColorStop(0, rgba(inst.opts.color, 0.92));
    g.addColorStop(0.28, rgba(inst.opts.accent, 0.42));
    g.addColorStop(1, rgba(inst.opts.accent, 0));
    ctx.globalAlpha = 0.85 * boost;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(hp[0], hp[1], radius, 0, Math.PI * 2);
    ctx.fill();

    /* ۵) جرقه‌های پراکنده */
    for (var i = 0; i < inst.sparks.length; i++) {
      var sp = inst.sparks[i];
      var wave = Math.sin(inst.time * (1.2 + sp.seed * 1.8) + sp.seed * 6.283);
      var alpha = Math.pow(Math.max(0, wave), 10) * 0.85 * boost;
      if (alpha < 0.02) continue;
      var p = pointAt(x, y, w, h, m, sp.pos * P);
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = inst.opts.color;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 1.5 + alpha * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    /* ۶) حلقهٔ کلیک */
    if (inst.pulse > 0.01) {
      inst.pulse *= Math.exp(-dt / 0.3);
      ctx.globalAlpha = inst.pulse * 0.5;
      ctx.strokeStyle = inst.opts.color;
      ctx.lineWidth = 1.4 + inst.pulse * 5;
      trace(x, y, w, h, m, 0, P);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    inst.last = { x: x, y: y, w: w, h: h };
  }

  function frame(now) {
    raf = 0;
    if (!ctx || !list.length) return;

    var dt = prev ? Math.min(0.06, (now - prev) / 1000) : 0.016;
    prev = now;

    var i;
    for (i = 0; i < list.length; i++) clearLast(list[i]);
    for (i = 0; i < list.length; i++) {
      if (list[i].el.isConnected) draw(list[i], dt);
      else list[i].last = null;
    }

    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (!raf && ctx) {
      prev = 0;
      raf = window.requestAnimationFrame(frame);
    }
  }

  /* --- نمونه -------------------------------------------------------------- */

  function StarBorder(el, options) {
    if (!el) return;

    this.el = el;
    this.opts = {};
    for (var key in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, key)) this.opts[key] = DEFAULTS[key];
    }
    if (options) {
      for (var k in options) {
        if (Object.prototype.hasOwnProperty.call(options, k) && k in DEFAULTS) this.opts[k] = options[k];
      }
    }

    this.radius = 0;
    this.time = 0;
    this.energy = 0;
    this.pulse = 0;
    /* ستاره‌ها روی دکمه‌های مختلف در نقطهٔ متفاوتی شروع می‌کنند */
    this.phase = (list.length * 0.37 + 0.11) % 1;
    this.last = null;

    this.sparks = [];
    for (var s = 0; s < this.opts.sparkles; s++) {
      this.sparks.push({ pos: (0.13 + s * 0.31 + list.length * 0.17) % 1, seed: (s + 1) * 0.41 + list.length * 0.13 });
    }

    var self = this;
    this.onEnter = function () {
      self.hover = true;
    };
    this.onLeave = function () {
      self.hover = false;
    };
    this.onDown = function () {
      if (self.opts.pulse) self.pulse = 1;
    };

    el.addEventListener("pointerenter", this.onEnter);
    el.addEventListener("pointerleave", this.onLeave);
    el.addEventListener("focus", this.onEnter);
    el.addEventListener("blur", this.onLeave);
    el.addEventListener("pointerdown", this.onDown);

    list.push(this);
    if (ensureCanvas()) start();
  }

  StarBorder.prototype.destroy = function () {
    var index = list.indexOf(this);
    if (index !== -1) list.splice(index, 1);

    this.el.removeEventListener("pointerenter", this.onEnter);
    this.el.removeEventListener("pointerleave", this.onLeave);
    this.el.removeEventListener("focus", this.onEnter);
    this.el.removeEventListener("blur", this.onLeave);
    this.el.removeEventListener("pointerdown", this.onDown);

    if (ctx && this.last) clearLast(this);
    this.last = null;
  };

  reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.StarBorder = function (el, options) {
    /* با «کم‌کردنِ حرکت»، ستاره اصلاً ساخته نمی‌شود */
    if (reduce) return null;
    return new StarBorder(el, options);
  };
})();
