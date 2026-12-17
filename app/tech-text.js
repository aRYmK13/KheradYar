/* ==========================================================================
   خردیار — TechText (پورت جاوااسکریپت خالص از React Bits)
   تیتر روی canvas کشیده می‌شود: متنِ توپر، و داخل دایره‌ای که نشانگر می‌برد
   همان حروف به خط‌چین برداری تبدیل می‌شوند، با کادر انتخاب و ذره‌های چشمک‌زن.

   تفاوت لازم با نسخهٔ اصلی: فارسی حروف چسبان دارد، پس نمی‌شود حرف را جدا
   کشید. به‌جای «حرف»، کادر انتخاب روی «کلمه» می‌نشیند؛ بقیهٔ رفتار همان است.
   ========================================================================== */
(function (global) {
  "use strict";

  var FALLOFF_STEPS = 8;
  var LABEL_FONT = "10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  var PAD = 10;

  function clamp01(value) {
    return Math.min(1, Math.max(0, Number(value) || 0));
  }

  function approach(current, target, dt, tau) {
    return current + (target - current) * (1 - Math.exp(-dt / tau));
  }

  function noise() {
    var h = 2166136261;
    for (var i = 0; i < arguments.length; i += 1) {
      h = Math.imul(h ^ (arguments[i] | 0), 16777619);
      h ^= h >>> 13;
      h = Math.imul(h, 0x5bd1e995);
      h ^= h >>> 15;
    }
    return (h >>> 0) / 4294967296;
  }

  /* --- سازنده ----------------------------------------------------------- */
  function TechText(host, options) {
    this.host = host;
    this.options = options || {};
    this.reduce = global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.visible = false;
    this.alive = true;
    this.raf = 0;
    this.last = 0;
    this.clock = 0;
    this.presence = 0;
    this.intro = this.reduce ? 1 : 0;
    this.startedAt = 0;
    this.frameAlpha = 0;
    this.frame = { x1: 0, y1: 0, x2: 0, y2: 0, index: -1 };
    this.lens = { x: 0, y: 0 };
    this.pointer = { x: 0, y: 0, inside: false };
    this.dpr = 1;
    this.lhRatio = 0;
    this._init();
  }

  TechText.prototype._init = function () {
    var self = this;
    var host = this.host;

    this.text = this.options.text || host.textContent.trim();

    host.classList.add("tech-text");

    /* متن اصلی می‌ماند تا چیدمان، عرض و دسترسی‌پذیری دست‌نخورده بماند؛
       فقط شفاف می‌شود و بوم رویش می‌نشیند. */
    var label = document.createElement("span");
    label.className = "tech-text__ghost";
    label.textContent = this.text;

    var canvas = document.createElement("canvas");
    canvas.className = "tech-text-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.position = "absolute";
    canvas.style.left = -PAD + "px";
    canvas.style.top = -PAD + "px";

    host.textContent = "";
    host.appendChild(label);
    host.appendChild(canvas);

    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.scratch = document.createElement("canvas");
    this.scratchCtx = this.scratch.getContext("2d");
    this.measure = document.createElement("canvas").getContext("2d");

    this._onMove = function (event) {
      var rect = host.getBoundingClientRect();
      self.pointer.x = event.clientX - rect.left + PAD;
      self.pointer.y = event.clientY - rect.top + PAD;
      self.pointer.inside = true;
      self._wake();
    };
    this._onLeave = function () {
      self.pointer.inside = false;
      self._wake();
    };

    host.addEventListener("pointermove", this._onMove, { passive: true });
    host.addEventListener("pointerenter", this._onMove, { passive: true });
    host.addEventListener("pointerleave", this._onLeave, { passive: true });

    this.resizeObserver = new ResizeObserver(function () {
      self._build();
      self._wake();
    });
    this.resizeObserver.observe(host);

    this.intersection = new IntersectionObserver(function (entries) {
      self.visible = entries[0].isIntersecting;
      if (self.visible) self._wake();
    });
    this.intersection.observe(host);

    this._build();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        self._build();
        self._wake();
      });
    }
  };

  /* --- چیدمان ----------------------------------------------------------- */
  TechText.prototype._build = function () {
    var host = this.host;
    var ctx = this.measure;
    var style = global.getComputedStyle(host);

    this.family = style.fontFamily || "sans-serif";
    this.weight = style.fontWeight || "700";
    this.size = parseFloat(style.fontSize) || 32;
    this.ink = style.color || "#ffffff";
    this.accent =
      (global.getComputedStyle(document.documentElement).getPropertyValue("--accent") || "#a7a9d3").trim();
    this.rtl = style.direction !== "ltr";
    this.dashLength = this.options.dashLength || 5;
    this.dashGap = this.options.dashGap || 3;
    this.strokeWidth = this.options.strokeWidth || 1.2;

    var width = Math.max(80, Math.round(host.clientWidth));
    var blockHeight = Math.max(0, Math.round(host.clientHeight));
    this.width = width;
    this.dpr = Math.min(global.devicePixelRatio || 1, 2);

    ctx.font = this.weight + " " + this.size + "px " + this.family;

    var words = this.text.split(/\s+/).filter(Boolean);

    function wrapAt(maxWidth) {
      var out = [];
      var line = "";
      for (var i = 0; i < words.length; i += 1) {
        var candidate = line ? line + " " + words[i] : words[i];
        if (line && ctx.measureText(candidate).width > maxWidth) {
          out.push(line);
          line = words[i];
        } else {
          line = candidate;
        }
      }
      if (line) out.push(line);
      return out.length ? out : [""];
    }

    /* تعادلِ خطوط، مثل text-wrap: balance خودِ مرورگر: باریک‌ترین عرضی که
       تعداد خط‌ها را زیاد نمی‌کند. */
    var lines = wrapAt(width);
    if (this.options.balance !== false && lines.length > 1) {
      var lo = width * 0.42;
      var hi = width;
      var balanced = lines;
      for (var step = 0; step < 8; step += 1) {
        var mid = (lo + hi) / 2;
        var trial = wrapAt(mid);
        if (trial.length <= lines.length) {
          hi = mid;
          balanced = trial;
        } else {
          lo = mid;
        }
      }
      lines = balanced;
    }

    /* ارتفاع خط را از خود صفحه می‌گیریم تا چیدمان با متن اصلی یکی بماند. */
    var declared = parseFloat(style.lineHeight);
    var ratio = isFinite(declared) && declared > 0 ? declared / this.size : 1.5;
    if (blockHeight > 0 && lines.length > 0) {
      var fitted = blockHeight / lines.length / this.size;
      if (Math.abs(fitted - ratio) > 0.12) ratio = fitted;
    }
    this.lhRatio = Math.min(2.4, Math.max(1.0, ratio));

    this.lines = lines.map(function (line) {
      var parts = line.split(" ");
      var boxes = [];
      var prefix = "";
      for (var k = 0; k < parts.length; k += 1) {
        var before = prefix;
        prefix = prefix ? prefix + " " + parts[k] : parts[k];
        boxes.push({ from: ctx.measureText(before).width, to: ctx.measureText(prefix).width });
      }
      return { text: line, boxes: boxes };
    });

    this.lh = this.size * this.lhRatio;
    this.blockHeight = blockHeight || Math.round(this.lines.length * this.lh);
    this.height = this.blockHeight + PAD * 2;

    canvasSize(this.canvas, this.width + PAD * 2, this.height, this.dpr);
    canvasSize(this.scratch, this.width + PAD * 2, this.height, this.dpr);

    this.left = PAD;
    this.right = PAD + this.width;
    this.top = PAD;
    this.bottom = PAD + this.blockHeight;

    this._wake();
  };

  function canvasSize(canvas, width, height, dpr) {
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
  }

  /* --- متن روی canvas ---------------------------------------------------- */
  TechText.prototype._text = function (ctx, dashed) {
    ctx.font = this.weight + " " + this.size + "px " + this.family;
    ctx.textBaseline = "middle";
    ctx.textAlign = this.rtl ? "right" : "left";
    ctx.direction = this.rtl ? "rtl" : "ltr";

    var x = this.rtl ? this.right : this.left;

    if (dashed) {
      ctx.lineJoin = "round";
      ctx.lineCap = "butt";
      ctx.lineWidth = this.strokeWidth * 2;
      ctx.strokeStyle = this.ink;
      ctx.setLineDash([Math.max(1, this.dashLength), Math.max(1, this.dashGap)]);
    } else {
      ctx.fillStyle = this.ink;
    }

    for (var i = 0; i < this.lines.length; i += 1) {
      var y = PAD + i * this.lh + this.lh / 2;
      if (dashed) ctx.strokeText(this.lines[i].text, x, y);
      else ctx.fillText(this.lines[i].text, x, y);
    }

    if (dashed) {
      ctx.setLineDash([]);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000000";
      for (var k = 0; k < this.lines.length; k += 1) {
        ctx.fillText(this.lines[k].text, x, PAD + k * this.lh + this.lh / 2);
      }
      ctx.globalCompositeOperation = "source-over";
    }
  };

  TechText.prototype._falloff = function (target, cx, cy, radius, strength, softness) {
    var inner = Math.min(1, Math.max(0, 1 - softness));
    var gradient = target.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, "rgba(0,0,0," + strength + ")");
    if (inner > 0.995) {
      gradient.addColorStop(0.995, "rgba(0,0,0," + strength + ")");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      return gradient;
    }
    for (var i = 0; i <= FALLOFF_STEPS; i += 1) {
      var t = i / FALLOFF_STEPS;
      var eased = t * t * (3 - 2 * t);
      gradient.addColorStop(inner + (1 - inner) * t, "rgba(0,0,0," + strength * (1 - eased) + ")");
    }
    return gradient;
  };

  /* --- نمایش ------------------------------------------------------------ */
  TechText.prototype._paint = function () {
    var ctx = this.ctx;
    var dpr = this.dpr;
    var w = this.width + PAD * 2;
    var h = this.height;
    var softness = this.options.softness == null ? 0.72 : this.options.softness;
    var reach = this.options.reach || Math.max(90, this.size * 2.6);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.intro > 0.002) {
      ctx.globalAlpha = this.intro;
      this._text(ctx, false);
      ctx.globalAlpha = 1;
    }

    if (this.presence > 0.01) {
      var cx = this.lens.x;
      var cy = this.lens.y;

      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = this._falloff(ctx, cx, cy, reach, this.presence, softness);
      ctx.fillRect(cx - reach, cy - reach, reach * 2, reach * 2);
      ctx.globalCompositeOperation = "source-over";

      var sctx = this.scratchCtx;
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalCompositeOperation = "source-over";
      sctx.globalAlpha = 1;
      sctx.clearRect(0, 0, this.scratch.width, this.scratch.height);
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._text(sctx, true);

      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalCompositeOperation = "destination-in";
      sctx.fillStyle = this._falloff(sctx, cx * dpr, cy * dpr, reach * dpr, 1, softness);
      sctx.fillRect(0, 0, this.scratch.width, this.scratch.height);
      sctx.globalCompositeOperation = "source-over";

      ctx.drawImage(this.scratch, 0, 0, w, h);
    }

    this._paintFrame();
  };

  TechText.prototype._wordAt = function (x, y) {
    var line = Math.floor((y - PAD) / this.lh);
    if (line < 0 || line >= this.lines.length) return null;

    var boxes = this.lines[line].boxes;
    if (!boxes.length) return null;

    var right = PAD + this.width;
    var best = -1;
    var bestGap = Infinity;
    for (var i = 0; i < boxes.length; i += 1) {
      var a = this.rtl ? right - boxes[i].to : PAD + boxes[i].from;
      var b = this.rtl ? right - boxes[i].from : PAD + boxes[i].to;
      var gap = x < a ? a - x : x > b ? x - b : 0;
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    }
    if (bestGap > 26) return null;

    var item = boxes[best];
    return {
      index: best,
      x1: this.rtl ? right - item.to : PAD + item.from,
      x2: this.rtl ? right - item.from : PAD + item.to,
      y1: PAD + line * this.lh,
      y2: PAD + (line + 1) * this.lh
    };
  };

  TechText.prototype._paintFrame = function () {
    var alpha = this.frameAlpha;
    if (alpha < 0.01) return;

    var ctx = this.ctx;
    var f = this.frame;
    var accent = this.accent;
    var x1 = f.x1;
    var y1 = f.y1 + 3;
    var x2 = f.x2;
    var y2 = f.y2 - 3;
    if (x2 - x1 < 4 || y2 - y1 < 4) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = accent;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;

    ctx.globalAlpha = 0.45 * alpha;
    ctx.beginPath();
    ctx.rect(Math.round(x1) + 0.5, Math.round(y1) + 0.5, Math.round(x2 - x1), Math.round(y2 - y1));
    ctx.stroke();

    ctx.globalAlpha = 0.95 * alpha;
    ctx.beginPath();
    [
      [x1, y1],
      [x2, y1],
      [x2, y2],
      [x1, y2]
    ].forEach(function (corner) {
      ctx.rect(Math.round(corner[0]) - 2, Math.round(corner[1]) - 2, 4, 4);
    });
    ctx.fill();
    ctx.globalAlpha = 1;

    this._paintSpecks(x1, y1, x2, y2, alpha, accent);

    if (this.options.labels === false) return;
    ctx.font = LABEL_FONT;
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.6 * alpha;
    ctx.fillText(Math.round(x2 - x1) + " × " + Math.round(y2 - y1), Math.round(x1), Math.round(y1) - 7);
    ctx.globalAlpha = 1;
  };

  TechText.prototype._paintSpecks = function (x1, y1, x2, y2, alpha, accent) {
    var count = this.options.specks == null ? 12 : this.options.specks;
    if (count <= 0) return;

    var ctx = this.ctx;
    var w = x2 - x1;
    var h = y2 - y1;
    if (w < 2 || h < 2) return;

    var perimeter = 2 * (w + h);
    var seed = this.frame.index + 3;
    var grid = 3;
    var pulse = this.clock + this.presence;

    ctx.fillStyle = accent;
    ctx.strokeStyle = accent;

    function pointAt(distance) {
      var d = ((distance % perimeter) + perimeter) % perimeter;
      if (d < w) return [x1 + d, y1, 0, -1];
      d -= w;
      if (d < h) return [x2, y1 + d, 1, 0];
      d -= h;
      if (d < w) return [x2 - d, y2, 0, 1];
      d -= w;
      return [x1, y2 - d, -1, 0];
    }

    for (var k = 0; k < count; k += 1) {
      var period = 0.6 + noise(seed, k, 11) * 1.4;
      var t = pulse / period + noise(seed, k, 17);
      var cycle = Math.floor(t);
      var life = t - cycle;
      if (life > 0.72) continue;

      var at = pointAt(noise(seed, k, cycle) * perimeter);
      var pick = noise(seed, k, cycle, 2);
      var size = pick < 0.46 ? 2 : pick < 0.7 ? 3 : pick < 0.86 ? 4 : 6;
      var out = (size > 4 ? 8 : 4) + Math.floor(noise(seed, k, cycle, 1) * 4) * grid;
      var x = x1 + Math.round((at[0] + at[2] * out - x1) / grid) * grid;
      var y = y1 + Math.round((at[1] + at[3] * out - y1) / grid) * grid;
      var tone = noise(seed, k, cycle, 3);
      var blink = life < 0.06 || (life > 0.32 && life < 0.36) ? 0.35 : 1;

      ctx.globalAlpha = alpha * (0.28 + 0.55 * tone) * blink;
      var left = Math.round(x - size / 2);
      var top = Math.round(y - size / 2);
      if (tone < 0.3) ctx.strokeRect(left + 0.5, top + 0.5, size, size);
      else ctx.fillRect(left, top, size, size);
    }
    ctx.globalAlpha = 1;
  };

  /* --- حلقه ------------------------------------------------------------- */
  TechText.prototype._wake = function () {
    if (this.raf || !this.visible || !this.alive) return;
    this.last = 0;
    this.raf = global.requestAnimationFrame(this._tick.bind(this));
  };

  TechText.prototype._tick = function (now) {
    this.raf = 0;
    if (!this.alive) return;

    var dt = this.last ? Math.min(0.05, Math.max(0.001, (now - this.last) / 1000)) : 1 / 60;
    this.last = now;
    if (!this.startedAt) this.startedAt = now;

    var opts = this.options;
    var speed = opts.speed == null ? 0.55 : opts.speed;
    var sweeping = !this.reduce && !this.pointer.inside && opts.sweep !== false;
    var active = !this.reduce && (this.pointer.inside || sweeping);

    if (sweeping) this.clock += dt * speed;

    var targetX = this.pointer.x;
    var targetY = this.pointer.y;
    if (sweeping) {
      var span = this.right - this.left;
      targetX = this.left + span * (0.5 - 0.5 * Math.cos(this.clock * 0.55));
      targetY = this.top + (this.bottom - this.top) * (0.52 + 0.14 * Math.sin(this.clock * 0.9));
    }

    if (active) {
      this.lens.x = approach(this.lens.x, targetX, dt, this.pointer.inside ? 0.05 : 0.24);
      this.lens.y = approach(this.lens.y, targetY, dt, this.pointer.inside ? 0.05 : 0.24);
    }

    this.presence = approach(this.presence, active ? 1 : 0, dt, 0.18);
    /* ورودِ تیتر با ساعت دیواری، نه با تعداد فریم: روی دستگاه کند هم کوتاه است. */
    this.intro = this.reduce ? 1 : Math.min(1, (now - this.startedAt) / 520);

    var hit = !this.reduce && this.pointer.inside ? this._wordAt(this.lens.x, this.lens.y) : null;
    if (hit) {
      if (this.frame.index < 0 || this.frameAlpha < 0.05) {
        this.frame.x1 = hit.x1;
        this.frame.x2 = hit.x2;
        this.frame.y1 = hit.y1;
        this.frame.y2 = hit.y2;
      }
      this.frame.x1 = approach(this.frame.x1, hit.x1, dt, 0.08);
      this.frame.x2 = approach(this.frame.x2, hit.x2, dt, 0.08);
      this.frame.y1 = approach(this.frame.y1, hit.y1, dt, 0.08);
      this.frame.y2 = approach(this.frame.y2, hit.y2, dt, 0.08);
      this.frame.index = hit.index;
    }
    this.frameAlpha = approach(this.frameAlpha, hit ? 1 : 0, dt, 0.1);

    this._paint();

    var settling =
      this.presence > 0.01 ||
      this.intro < 0.999 ||
      this.frameAlpha > 0.01 ||
      Math.abs(this.lens.x - targetX) > 0.4 ||
      Math.abs(this.lens.y - targetY) > 0.4;

    if ((active || settling) && this.visible) {
      this.raf = global.requestAnimationFrame(this._tick.bind(this));
    }
  };

  TechText.prototype.destroy = function () {
    this.alive = false;
    if (this.raf) global.cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersection.disconnect();
    this.host.removeEventListener("pointermove", this._onMove);
    this.host.removeEventListener("pointerenter", this._onMove);
    this.host.removeEventListener("pointerleave", this._onLeave);
  };

  global.TechText = TechText;
})(window);
