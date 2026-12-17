/* ======================================================================
   خردیار — ShapeGrid (پورتِ وانیلا از React Bits)
   شبکهٔ شکل‌ها که با اشاره‌گر روشن می‌شود، آرام می‌لغزد و با کلیک موج می‌اندازد.
   استفاده:  new ShapeGrid(host, { shape: "square", cellSize: 40, ... })
   ====================================================================== */
(function () {
  "use strict";

  var SHAPES = ["square", "tile", "hexagon", "triangle", "diamond", "circle", "cross", "dot"];
  var DIRECTIONS = {
    right: [1, 0],
    left: [-1, 0],
    up: [0, -1],
    down: [0, 1],
    diagonal: [Math.SQRT1_2, -Math.SQRT1_2],
    none: [0, 0]
  };
  var SQRT3 = Math.sqrt(3);
  var OFFSET = 32768;
  var MAX_PIXELS = 8e6;

  function clamp(v, min, max) {
    return Math.min(Math.max(v, min), max);
  }

  function smoothstep(edge0, edge1, value) {
    var t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash(i, j) {
    var s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function keyOf(i, j) {
    return (i + OFFSET) * 65536 + (j + OFFSET);
  }

  function layoutFor(shape, size) {
    if (shape === "hexagon") {
      var radius = size / SQRT3;
      return { stepX: radius * 1.5, stepY: size, radius: radius };
    }
    if (shape === "triangle") {
      var side = (size * 2) / SQRT3;
      return { stepX: side / 2, stepY: size, side: side };
    }
    return { stepX: size, stepY: size };
  }

  function centerOf(shape, layout, i, j) {
    var stepX = layout.stepX;
    var stepY = layout.stepY;
    if (shape === "hexagon") {
      return [i * stepX, j * stepY + (Math.abs(i) % 2 === 1 ? stepY / 2 : 0)];
    }
    if (shape === "triangle") {
      var up = (((i + j) % 2) + 2) % 2 === 0;
      return [i * stepX, j * stepY + (up ? stepY * (2 / 3) : stepY / 3)];
    }
    if (shape === "cross" || shape === "dot") return [i * stepX, j * stepY];
    return [(i + 0.5) * stepX, (j + 0.5) * stepY];
  }

  function traceCell(ctx, shape, layout, size, i, j, x, y, inset) {
    var k, angle, px, py;
    if (shape === "hexagon") {
      var r = layout.radius - inset;
      for (k = 0; k < 6; k++) {
        angle = (Math.PI / 3) * k;
        px = x + r * Math.cos(angle);
        py = y + r * Math.sin(angle);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (shape === "triangle") {
      var up = (((i + j) % 2) + 2) % 2 === 0;
      var half = layout.side / 2 - inset * 1.7;
      var h = size - inset * 2.6;
      var top = up ? y - h * (2 / 3) : y + h * (2 / 3);
      var base = up ? y + h / 3 : y - h / 3;
      ctx.moveTo(x, top);
      ctx.lineTo(x + half, base);
      ctx.lineTo(x - half, base);
      ctx.closePath();
    } else if (shape === "diamond") {
      var rr = size / 2 - inset;
      ctx.moveTo(x, y - rr);
      ctx.lineTo(x + rr, y);
      ctx.lineTo(x, y + rr);
      ctx.lineTo(x - rr, y);
      ctx.closePath();
    } else if (shape === "circle") {
      ctx.moveTo(x + size / 2 - inset, y);
      ctx.arc(x, y, Math.max(0.5, size / 2 - inset), 0, Math.PI * 2);
    } else if (shape === "tile") {
      var sh = size / 2 - Math.max(inset, size * 0.06);
      var rad = Math.min(sh, size * 0.22);
      if (ctx.roundRect) ctx.roundRect(x - sh, y - sh, sh * 2, sh * 2, rad);
      else ctx.rect(x - sh, y - sh, sh * 2, sh * 2);
    } else if (shape === "cross") {
      var arm = size * 0.16 + inset;
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y + arm);
    } else if (shape === "dot") {
      var dr = size * 0.05 + inset;
      ctx.moveTo(x + dr, y);
      ctx.arc(x, y, dr, 0, Math.PI * 2);
    } else {
      var sh2 = size / 2 - inset;
      ctx.rect(x - sh2, y - sh2, sh2 * 2, sh2 * 2);
    }
  }

  function ShapeGrid(host, options) {
    if (!host) return;
    this.host = host;
    this.options = {};
    this.dead = false;
    this._boot(options || {});
  }

  ShapeGrid.prototype._boot = function (options) {
    var self = this;
    var host = this.host;
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.settings = {
      shape: "square",
      cellSize: 40,
      lineWidth: 1,
      direction: "diagonal",
      speed: 0.5,
      lineColor: "#272834",
      hoverColor: "#ffffff",
      hoverFillColor: null,
      fillOpacity: 0.15,
      radius: 1.5,
      trail: 0.6,
      glow: 0.35,
      twinkle: 0,
      fade: 1,
      clickCascade: true,
      intro: true,
      opacity: 1,
      backgroundColor: "transparent",
      paused: false,
      dpr: null
    };

    this.setOptions(options);

    var canvas = document.createElement("canvas");
    canvas.className = "shape-grid__canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      this.dead = true;
      return;
    }

    this.canvas = canvas;
    this.ctx = ctx;

    var state = {
      raf: 0,
      last: 0,
      time: 0,
      visible: true,
      width: 1,
      height: 1,
      ratio: 1,
      offsetX: 0,
      offsetY: 0,
      startedAt: 0,
      inside: false,
      spotX: 0,
      spotY: 0,
      spotPower: 0,
      lit: new Map(),
      hues: new Map(),
      cascades: []
    };
    this.state = state;
    this.reduce = reduce;

    var resize = function () {
      var s = self.settings;
      var width = Math.max(1, host.clientWidth);
      var height = Math.max(1, host.clientHeight);
      var ratio = s.dpr != null ? s.dpr : Math.min(window.devicePixelRatio || 1, 2);
      var pixels = width * height * ratio * ratio;
      if (pixels > MAX_PIXELS) ratio *= Math.sqrt(MAX_PIXELS / pixels);
      state.width = width;
      state.height = height;
      state.ratio = ratio;
      var pw = Math.max(1, Math.round(width * ratio));
      var ph = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    };
    this.resize = resize;
    resize();

    /* --- نوردهی ---------------------------------------------------------- */
    var nearestCell = function (s, layout, wx, wy) {
      var ci = Math.round(wx / layout.stepX);
      var cj = Math.round(wy / layout.stepY);
      var best = Infinity;
      var cell = [ci, cj];
      for (var i = ci - 2; i <= ci + 2; i++) {
        for (var j = cj - 2; j <= cj + 2; j++) {
          var c = centerOf(s.shape, layout, i, j);
          var d = (c[0] - wx) * (c[0] - wx) + (c[1] - wy) * (c[1] - wy);
          if (d < best) {
            best = d;
            cell = [i, j];
          }
        }
      }
      return cell;
    };

    var illuminate = function (s, layout, dt) {
      var decay = Math.exp(-dt / s.trail);
      state.lit.forEach(function (value, key) {
        var next = value * decay;
        if (next < 0.004) {
          state.lit.delete(key);
          state.hues.delete(key);
        } else state.lit.set(key, next);
      });

      if (state.spotPower < 0.01) return;

      var wx = state.spotX + state.offsetX;
      var wy = state.spotY + state.offsetY;
      var reach = Math.max(s.radius, 0.5) * s.cellSize;
      var cell = nearestCell(s, layout, wx, wy);
      var hi = cell[0];
      var hj = cell[1];
      var spanI = Math.ceil(reach / layout.stepX) + 2;
      var spanJ = Math.ceil(reach / layout.stepY) + 2;
      var hue = state.time * 120;

      for (var i = hi - spanI; i <= hi + spanI; i++) {
        for (var j = hj - spanJ; j <= hj + spanJ; j++) {
          var c = centerOf(s.shape, layout, i, j);
          var distance = Math.hypot(c[0] - wx, c[1] - wy);
          var value = s.radius > 0 ? smoothstep(reach, reach * 0.15, distance) : 0;
          if (i === hi && j === hj) value = Math.max(value, 1);
          value *= state.spotPower;
          if (value <= 0.004) continue;
          var key = keyOf(i, j);
          if (value > (state.lit.get(key) || 0)) {
            state.lit.set(key, value);
            state.hues.set(key, hue + ((c[0] + c[1]) / s.cellSize) * 12);
          }
        }
      }
    };

    var cascadeAt = function (s, x, y) {
      var value = 0;
      var hue = 0;
      for (var k = 0; k < state.cascades.length; k++) {
        var cascade = state.cascades[k];
        var ring = Math.round(Math.hypot(x - cascade.x, y - cascade.y) / s.cellSize);
        var local = state.time - cascade.time - ring * 0.055;
        if (local < 0) continue;
        var pulse =
          Math.exp(-Math.pow(local / 0.085, 2)) *
          cascade.power *
          Math.max(0, 1 - ring / cascade.reach);
        if (pulse > value) {
          value = pulse;
          hue = cascade.hue + ring * 16;
        }
      }
      cascadeAt.hue = hue;
      return value;
    };

    /* --- ترسیم ------------------------------------------------------------ */
    var draw = function () {
      var s = self.settings;
      var layout = layoutFor(s.shape, s.cellSize);
      var ratio = state.ratio;
      var width = state.width;
      var height = state.height;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (s.backgroundColor && s.backgroundColor !== "transparent") {
        ctx.fillStyle = s.backgroundColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.globalAlpha = s.opacity;

      var size = s.cellSize;
      var margin = size * 2;
      var i0 = Math.floor((state.offsetX - margin) / layout.stepX) - 1;
      var i1 = Math.ceil((state.offsetX + width + margin) / layout.stepX) + 1;
      var j0 = Math.floor((state.offsetY - margin) / layout.stepY) - 1;
      var j1 = Math.ceil((state.offsetY + height + margin) / layout.stepY) + 1;

      var elapsed = state.time - state.startedAt;
      var introRadius = s.intro && !reduce ? elapsed * Math.hypot(width, height) * 1.8 : Infinity;

      ctx.lineWidth = s.lineWidth;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = s.lineColor;
      ctx.fillStyle = s.lineColor;
      ctx.beginPath();

      if (s.shape === "square") {
        for (var i = i0; i <= i1; i++) {
          var x = i * layout.stepX - state.offsetX;
          ctx.moveTo(x, -size);
          ctx.lineTo(x, height + size);
        }
        for (var j = j0; j <= j1; j++) {
          var y = j * layout.stepY - state.offsetY;
          ctx.moveTo(-size, y);
          ctx.lineTo(width + size, y);
        }
      } else {
        for (var a = i0; a <= i1; a++) {
          for (var b = j0; b <= j1; b++) {
            var c = centerOf(s.shape, layout, a, b);
            traceCell(ctx, s.shape, layout, size, a, b, c[0] - state.offsetX, c[1] - state.offsetY, 0);
          }
        }
      }
      if (s.shape === "dot") ctx.fill();
      else ctx.stroke();

      /* ورودِ شعاعی از مرکز */
      if (introRadius !== Infinity) {
        var ox = width / 2;
        var oy = height / 2;
        var gradient = ctx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(1, introRadius));
        gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
        gradient.addColorStop(0.82, "rgba(0, 0, 0, 1)");
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.globalCompositeOperation = "destination-in";
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
        ctx.globalCompositeOperation = "source-over";
      }

      /* سلول‌های روشن */
      var litColor = s.hoverColor;
      var fillColor = s.hoverFillColor || s.hoverColor;

      for (var li = i0; li <= i1; li++) {
        for (var lj = j0; lj <= j1; lj++) {
          var cc = centerOf(s.shape, layout, li, lj);
          var key = keyOf(li, lj);
          var value = state.lit.get(key) || 0;
          if (state.cascades.length) {
            var pulse = cascadeAt(s, cc[0], cc[1]);
            if (pulse > value) value = pulse;
          }
          if (s.twinkle > 0 && !reduce) {
            var seed = hash(li, lj);
            var wave = Math.sin(state.time * (0.35 + seed * 0.5) + seed * 40);
            var sparkle = s.twinkle * 0.7 * Math.pow(Math.max(0, wave), 18);
            if (sparkle > value) value = sparkle;
          }
          if (value <= 0.004) continue;

          var px = cc[0] - state.offsetX;
          var py = cc[1] - state.offsetY;
          var alpha = clamp(value, 0, 1);

          if (s.glow > 0) {
            ctx.globalAlpha = s.opacity * alpha * s.glow * 0.5;
            ctx.strokeStyle = litColor;
            ctx.lineWidth = s.lineWidth + 3;
            ctx.beginPath();
            traceCell(ctx, s.shape, layout, size, li, lj, px, py, 0);
            ctx.stroke();
          }

          if (s.fillOpacity > 0) {
            ctx.globalAlpha = s.opacity * alpha * s.fillOpacity;
            ctx.fillStyle = fillColor;
            ctx.beginPath();
            traceCell(ctx, s.shape, layout, size, li, lj, px, py, 1.2);
            ctx.fill();
          }

          ctx.globalAlpha = s.opacity * alpha;
          ctx.strokeStyle = litColor;
          ctx.lineWidth = s.lineWidth + 0.6;
          ctx.beginPath();
          traceCell(ctx, s.shape, layout, size, li, lj, px, py, 0);
          ctx.stroke();
        }
      }

      ctx.globalAlpha = 1;
    };

    /* --- حلقه ------------------------------------------------------------- */
    var frame = function (now) {
      state.raf = 0;
      if (self.dead) return;
      var s = self.settings;
      if (!state.last) state.last = now;
      var dt = Math.min(0.05, Math.max(0, (now - state.last) / 1000));
      state.last = now;
      if (!state.startedAt) state.startedAt = state.time;

      var dir = DIRECTIONS[s.direction] || DIRECTIONS.diagonal;
      if (!s.paused) {
        state.time += dt;
        state.offsetX += dir[0] * s.speed * 12 * dt;
        state.offsetY += dir[1] * s.speed * 12 * dt;
        for (var k = state.cascades.length - 1; k >= 0; k--) {
          if (state.time - state.cascades[k].time > 1.6) state.cascades.splice(k, 1);
        }
      }

      illuminate(s, layoutFor(s.shape, s.cellSize), dt);
      draw();

      var moving = !s.paused && (dir[0] !== 0 || dir[1] !== 0);
      if (state.visible && (moving || state.lit.size || state.cascades.length)) {
        state.raf = window.requestAnimationFrame(frame);
      } else if (!moving && !state.lit.size && !state.cascades.length) {
        /* بی‌حرکت: یک فریم کافی است */
        state.raf = 0;
      }
    };

    var wake = function () {
      if (state.raf || self.dead || !state.visible) return;
      state.last = 0;
      state.raf = window.requestAnimationFrame(frame);
    };
    this.wake = wake;

    /* --- اشاره‌گر ---------------------------------------------------------- */
    var point = function (event) {
      var rect = host.getBoundingClientRect();
      state.spotX = event.clientX - rect.left;
      state.spotY = event.clientY - rect.top;
    };

    host.addEventListener(
      "pointermove",
      function (event) {
        point(event);
        state.inside = true;
        state.spotPower = 1;
        wake();
      },
      { passive: true }
    );

    host.addEventListener(
      "pointerleave",
      function () {
        state.inside = false;
        state.spotPower = 0;
        wake();
      },
      { passive: true }
    );

    host.addEventListener("pointerdown", function (event) {
      if (!self.settings.clickCascade) return;
      point(event);
      state.cascades.push({
        x: state.spotX + state.offsetX,
        y: state.spotY + state.offsetY,
        time: state.time,
        power: 1,
        reach: 14,
        hue: Math.random() * 360
      });
      wake();
    });

    var resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(function () {
        resize();
        wake();
      });
      resizeObserver.observe(host);
    } else {
      window.addEventListener("resize", resize);
    }

    var intersection = null;
    if (typeof IntersectionObserver === "function") {
      intersection = new IntersectionObserver(function (entries) {
        state.visible = entries[0] ? entries[0].isIntersecting : true;
        if (state.visible) wake();
      });
      intersection.observe(host);
    }

    var onVisibility = function () {
      if (!document.hidden) wake();
    };
    document.addEventListener("visibilitychange", onVisibility);

    this.destroy = function () {
      self.dead = true;
      if (state.raf) window.cancelAnimationFrame(state.raf);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener("resize", resize);
      if (intersection) intersection.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.remove();
    };

    wake();
    /* اولین رنگ‌آمیزی حتی وقتی حرکت خاموش است */
    window.requestAnimationFrame(function () {
      if (!self.dead) draw();
    });
  };

  ShapeGrid.prototype.setOptions = function (options) {
    var s = this.settings;
    if (!s) return;
    for (var key in options) {
      if (!Object.prototype.hasOwnProperty.call(options, key)) continue;
      if (key === "shape" && SHAPES.indexOf(options[key]) === -1) continue;
      if (key === "direction" && !DIRECTIONS[options[key]]) continue;
      s[key] = options[key];
    }
    if (this.resize) this.resize();
    if (this.wake) this.wake();
  };

  window.ShapeGrid = ShapeGrid;
})();
