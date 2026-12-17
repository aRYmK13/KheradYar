/* خردیار — CircularCarousel
   پورتِ بدون‌وابستگی از کامپوننت React Bits به جاوااسکریپت خالص.
   بدون شبکه، بدون کتابخانه، سازگار با file://

   تفاوت‌های عمدی با نسخهٔ اصلی:
   • props به‌صورت options یک سازندهٔ ساده پاس داده می‌شوند، نه JSX.
   • حالت «تعویض آرایه با کراس‌فید» حذف شد؛ فهرست کارت‌ها ثابت است.
   • ارقام شمارنده فارسی‌اند (۰۱/۰۴) نه لاتین.
   • ناحیهٔ aria-live فقط برای جابه‌جایی‌های کاربر اعلام می‌کند،
     نه برای چرخش خودکار؛ وگرنه صفحه‌خوان با هر پله قطع می‌شد. */
(function (global) {
  "use strict";

  var PRESETS = {
    cylinder: {
      axis: "y", tilt: -5, perspective: 2500, curve: 1, spread: 1,
      inward: false, billboard: false, backfaces: true, window: 0
    },
    orbit: {
      axis: "y", tilt: -16, perspective: 1500, curve: 0, spread: 1.45,
      inward: false, billboard: true, backfaces: false, window: 0
    },
    wheel: {
      axis: "x", tilt: 0, perspective: 1800, curve: 0, spread: 1,
      inward: false, billboard: false, backfaces: true, window: 1.7
    },
    panorama: {
      axis: "y", tilt: 0, perspective: 0, curve: 1, spread: 1,
      inward: true, billboard: false, backfaces: false, window: 0
    }
  };

  var INTRO_LENGTH = { assemble: 1500, rise: 1400, spin: 1800, none: 0 };
  var TILES = 8;
  var OVERLAP = 2.5;
  var DRAG_THRESHOLD = 5;
  var SPRING = 118;
  var SETTLE_SPEED = 9;
  var CAPTION_SPACE = 76;
  var TO_RAD = Math.PI / 180;
  var FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function num(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }

  function wrap(degrees) {
    return ((((degrees + 180) % 360) + 360) % 360) - 180;
  }

  function easeOut(t) {
    return 1 - Math.pow(1 - t, 4);
  }

  function easeOutQuint(t) {
    return 1 - Math.pow(1 - t, 5);
  }

  function rotateX(p, degrees) {
    var r = degrees * TO_RAD;
    var c = Math.cos(r);
    var s = Math.sin(r);
    return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
  }

  function rotateY(p, degrees) {
    var r = degrees * TO_RAD;
    var c = Math.cos(r);
    var s = Math.sin(r);
    return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  }

  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function Carousel(root, options) {
    var opts = options || {};
    this.root = root;
    this.options = opts;
    this.items = opts.items || [];
    this.count = this.items.length;

    if (this.count < 3) {
      throw new Error("CircularCarousel به حداقل سه آیتم نیاز دارد.");
    }

    var shape = PRESETS[opts.preset] ? opts.preset : "cylinder";
    this.shape = shape;
    this.layout = PRESETS[shape];
    this.axis = this.layout.axis;

    this.cardW = Math.max(40, num(opts.cardWidth, 220));
    this.cardH = this.cardW / clamp(num(opts.aspectRatio, 1), 0.2, 5);
    this.along = this.axis === "x" ? this.cardH : this.cardW;
    this.step = 360 / this.count;
    this.curveValue = this.layout.billboard ? 0 : clamp(num(opts.curve, this.layout.curve), 0, 1);
    this.tiltValue = num(opts.tilt, this.layout.tilt);
    this.gap = num(opts.gap, 25);
    this.cornerRadius = Math.max(0, num(opts.cornerRadius, 12));
    this.radius = this._radius();

    this.reduced = false;
    this.active = -1;
    this.ready = false;
    this.dragging = false;

    this.state = {
      angle: 0,
      velocity: 0,
      target: null,
      dir: 0,
      press: null,
      drag: false,
      hover: false,
      pointer: { inside: false, x: 0, y: 0 },
      yaw: 0,
      pitch: 0,
      intro: null,
      introDone: false,
      holdUntil: 0,
      stepAt: 0,
      suppressClick: false,
      wheelTimer: 0,
      fit: 1,
      shift: 0,
      drop: 0,
      last: 0,
      announce: false
    };

    this._raf = 0;
    this._visible = true;
    this._boundFrame = this._frame.bind(this);

    this._build();
    this._bindMotion();
    this._attach();
    this._loadImages();
    this._loop();
  }

  Carousel.prototype._settings = function () {
    var opts = this.options;
    return {
      count: this.count,
      step: this.step,
      radius: this.radius,
      layout: this.layout,
      axis: this.axis,
      tilt: this.tiltValue,
      perspective: this.layout.inward ? this.radius : num(opts.perspective, this.layout.perspective),
      cardW: this.cardW,
      cardH: this.cardH,
      intro: this.reduced ? "none" : (opts.intro in INTRO_LENGTH ? opts.intro : "rise"),
      autoplay: this.reduced ? "off" : (opts.autoplay || "drift"),
      speed: num(opts.speed, 14),
      interval: Math.max(0.5, num(opts.interval, 3)),
      draggable: opts.draggable !== false,
      momentum: clamp(num(opts.momentum, 0.6), 0, 1),
      snap: opts.snap !== false,
      pauseOnHover: opts.pauseOnHover !== false,
      parallax: this.reduced ? 0 : clamp(num(opts.parallax, 0.3), 0, 1),
      stretch: this.reduced ? 0 : clamp(num(opts.stretch, 0.5), 0, 1),
      depthFade: clamp(num(opts.depthFade, 0.55), 0, 1),
      captions: opts.captions === true,
      reduced: this.reduced
    };
  };

  /* ---------------------------------------------------------------- ساخت DOM */
  Carousel.prototype._build = function () {
    var root = this.root;
    var opts = this.options;

    /* کلاس‌های میزبان حفظ می‌شوند؛ فقط کلاس کامپوننت اضافه می‌شود */
    var keep = (root.getAttribute("class") || "").split(/\s+/).filter(function (name) {
      return name && name !== "circular-carousel";
    });
    root.className = ["circular-carousel"].concat(keep).concat(opts.className ? [opts.className] : []).join(" ");
    root.setAttribute("role", "region");
    root.setAttribute("aria-roledescription", "carousel");
    root.setAttribute("aria-label", opts.label || "کاروسل");
    root.tabIndex = 0;
    root.setAttribute("data-axis", this.axis);
    root.setAttribute("data-shape", this.shape);
    if (opts.draggable !== false) root.setAttribute("data-draggable", "");
    root.style.setProperty("--cc-fade", opts.fadeColor || "#000000");
    root.style.setProperty("--cc-radius", this.cornerRadius + "px");
    root.style.setProperty("--cc-inner", (1 - clamp(num(opts.innerShade, 0.6), 0, 1)).toFixed(3));

    var view = el("div", "circular-carousel__view");
    this.stage = el("div", "circular-carousel__stage");
    this.camera = el("div", "circular-carousel__camera");
    this.ring = el("div", "circular-carousel__ring");

    this.camera.appendChild(this.ring);
    this.stage.appendChild(this.camera);
    view.appendChild(this.stage);
    root.appendChild(view);

    this.cardEls = [];
    this._buildCards();

    if (opts.captions) {
      this.caption = el("div", "circular-carousel__caption");
      this.caption.setAttribute("aria-hidden", "true");
      this.captionTitle = el("span", "circular-carousel__title");
      this.captionCount = el("span", "circular-carousel__count");
      this.caption.appendChild(this.captionTitle);
      this.caption.appendChild(this.captionCount);
      root.appendChild(this.caption);
    }

    this.live = el("div", "circular-carousel__live");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("aria-atomic", "true");
    root.appendChild(this.live);
  };

  Carousel.prototype._radius = function () {
    var n = Math.max(this.count, 3);
    var pitch = (this.along + this.gap) * this.layout.spread;
    var chord = pitch / (2 * Math.sin(Math.PI / n));
    var arc = (n * pitch) / (2 * Math.PI);
    return Math.max(chord + (arc - chord) * this.curveValue, this.along * 0.6);
  };

  Carousel.prototype._buildCards = function () {
    var self = this;
    var root = this.root;
    var opts = this.options;

    while (this.ring.firstChild) this.ring.removeChild(this.ring.firstChild);
    this.cardEls = [];

    this.items.forEach(function (item, index) {
      var card = el("div", "circular-carousel__card");
      card.setAttribute("data-cc-index", String(index));
      card.setAttribute("role", "group");
      card.setAttribute("aria-roledescription", "slide");
      card.setAttribute("aria-label", item.label || (item.title || "") + "، " + (index + 1) + " از " + self.count);

      self._renderTiles(card, item);
      self.ring.appendChild(card);
      self.cardEls.push(card);
    });

    if (opts.captions) self._paintCaption(true);
  };

  Carousel.prototype._renderTiles = function (card, item) {
    var axis = this.axis;
    var along = this.along;
    var cardW = this.cardW;
    var cardH = this.cardH;
    var curveValue = this.curveValue;
    var radius = this.radius;
    var total = curveValue > 0.001 ? TILES : 1;
    var length = along / total;
    var bend = curveValue > 0.001 ? radius / curveValue : 0;
    var back = this.layout.backfaces;

    for (var t = 0; t < total; t += 1) {
      var start = t * length - (t > 0 ? OVERLAP / 2 : 0);
      var end = (t + 1) * length + (t < total - 1 ? OVERLAP / 2 : 0);
      var center = (start + end) / 2 - along / 2;
      var alpha = bend ? center / bend : 0;
      var shift = bend ? bend * Math.sin(alpha) : center;
      var sink = bend ? bend * (1 - Math.cos(alpha)) : 0;
      var depth = this.layout.inward ? sink : -sink;
      var turn = ((this.layout.inward ? -alpha : alpha) * 180) / Math.PI;
      var move = axis === "x"
        ? "translate3d(0px, " + shift + "px, " + depth + "px) rotateX(" + -turn + "deg)"
        : "translate3d(" + shift + "px, 0px, " + depth + "px) rotateY(" + turn + "deg)";

      this._makeTile(card, item, t, total, start, end, end - start, move, false);
      if (back) {
        this._makeTile(card, item, t, total, start, end, end - start, move, true);
      }
    }
  };

  Carousel.prototype._makeTile = function (card, item, index, total, start, end, size, move, back) {
    var axis = this.axis;
    var cardW = this.cardW;
    var cardH = this.cardH;
    var along = this.along;
    var r = "var(--cc-radius)";

    var strip = back ? total - 1 - index : index;
    var first = strip === 0;
    var last = strip === total - 1;

    var frameRadius = axis === "x"
      ? (first ? r : 0) + " " + (first ? r : 0) + " " + (last ? r : 0) + " " + (last ? r : 0)
      : (first ? r : 0) + " " + (last ? r : 0) + " " + (last ? r : 0) + " " + (first ? r : 0);

    var offset = back ? along - end : start;

    var tile = el("div", "circular-carousel__tile");
    tile.setAttribute("aria-hidden", "true");
    tile.style.transform = move + (back ? (axis === "x" ? " rotateX(180deg)" : " rotateY(180deg)") : "");

    if (axis === "x") {
      tile.style.left = -cardW / 2 + "px";
      tile.style.top = -size / 2 + "px";
      tile.style.width = cardW + "px";
      tile.style.height = size + "px";
    } else {
      tile.style.left = -size / 2 + "px";
      tile.style.top = -cardH / 2 + "px";
      tile.style.width = size + "px";
      tile.style.height = cardH + "px";
    }

    var frame = el("div", "circular-carousel__frame");
    frame.style.height = (axis === "x" ? size : cardH) + "px";
    frame.style.borderRadius = frameRadius;

    var img = el("img", "circular-carousel__photo");
    img.src = item.src;
    img.alt = "";
    img.draggable = false;
    img.decoding = "async";
    if (axis === "x") {
      img.style.left = "0px";
      img.style.top = -offset + "px";
      img.style.width = cardW + "px";
      img.style.height = cardH + "px";
    } else {
      img.style.left = -offset + "px";
      img.style.top = "0px";
      img.style.width = cardW + "px";
      img.style.height = cardH + "px";
    }

    frame.appendChild(img);
    if (back) frame.appendChild(el("div", "circular-carousel__inner"));
    frame.appendChild(el("div", "circular-carousel__shade"));
    tile.appendChild(frame);
    card.appendChild(tile);
  };

  /* ---------------------------------------------------------------- تصاویر */
  Carousel.prototype._loadImages = function () {
    var self = this;

    function load(src) {
      return new Promise(function (resolve) {
        var image = new Image();
        image.decoding = "async";
        image.onload = function () {
          if (image.decode) image.decode().then(resolve, resolve);
          else resolve();
        };
        image.onerror = resolve;
        image.src = src;
      });
    }

    var sources = this.items.slice(0, 16).map(function (item) {
      return item.src;
    });
    var timeout = new Promise(function (resolve) {
      setTimeout(resolve, 2400);
    });

    Promise.race([Promise.all(sources.map(load)), timeout]).then(function () {
      self.ready = true;
      self.root.setAttribute("data-ready", "");
      self.state.introDone = false;
      self.state.intro = null;
      self._loop();
    });
  };

  /* ---------------------------------------------------------------- اندازه */
  Carousel.prototype._measure = function () {
    var s = this._settings();
    var rect = this.root.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var room = s.captions ? CAPTION_SPACE : 0;
    var width = rect.width * 0.94;
    var height = (rect.height - room) * 0.92;
    var P = s.perspective;
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;

    if (s.layout.inward) {
      minX = -width / 2;
      maxX = width / 2;
      minY = -s.cardH / 2;
      maxY = s.cardH / 2;
    } else {
      var corners = [
        [-s.cardW / 2, -s.cardH / 2],
        [s.cardW / 2, -s.cardH / 2],
        [-s.cardW / 2, s.cardH / 2],
        [s.cardW / 2, s.cardH / 2]
      ];
      var limit = s.layout.window ? s.layout.window * s.step : 180;
      for (var a = -limit; a <= limit; a += limit / 24) {
        for (var c = 0; c < corners.length; c += 1) {
          var cx = corners[c][0];
          var cy = corners[c][1];
          var p;
          if (s.axis === "x") {
            p = rotateY(rotateX([cx, cy, s.radius], -a), s.tilt);
          } else if (s.layout.billboard) {
            var center = rotateY([0, 0, s.radius], a);
            p = rotateX([center[0] + cx, cy, center[2]], s.tilt);
          } else {
            p = rotateX(rotateY([cx, cy, s.radius], a), s.tilt);
          }
          p = [p[0], p[1], p[2] - s.radius];
          if (p[2] >= P * 0.95) continue;
          var k = P / (P - p[2]);
          minX = Math.min(minX, p[0] * k);
          maxX = Math.max(maxX, p[0] * k);
          minY = Math.min(minY, p[1] * k);
          maxY = Math.max(maxY, p[1] * k);
        }
      }
    }

    var spanX = Math.max(maxX - minX, 1);
    var spanY = Math.max(maxY - minY, 1);
    var fit = Math.min(1, width / spanX, height / spanY);

    this.state.fit = fit;
    this.state.shift = -((minY + maxY) / 2) * fit - room / 2;
    this.state.drop = s.axis === "x"
      ? (rect.width / fit) * 0.55 + s.cardW
      : (rect.height / fit) * 0.55 + s.cardH;

    this.stage.style.perspective = P + "px";
    this.stage.style.transform = "translate3d(0, " + this.state.shift + "px, 0) scale(" + fit + ")";
  };

  /* ---------------------------------------------------------------- فیزیک */
  Carousel.prototype._introCard = function (elapsed, landing) {
    var state = this.state;
    if (!state.intro) return { radius: 1, lift: 0 };

    var type = state.intro.type;
    var reach = Math.abs(wrap(landing + state.angle));

    if (type === "assemble") {
      var delay = (reach / 180) * 420;
      var p = easeOut(clamp((elapsed - delay) / 1080, 0, 1));
      return { radius: 1 + 0.6 * (1 - p), lift: 0 };
    }
    if (type === "rise") {
      var delay2 = (reach / 180) * 480;
      var p2 = easeOutQuint(clamp((elapsed - delay2) / 900, 0, 1));
      return { radius: 1, lift: (1 - p2) * state.drop };
    }
    if (type === "spin") {
      var p3 = easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1));
      return { radius: 1 + 0.28 * (1 - p3), lift: 0 };
    }
    return { radius: 1, lift: 0 };
  };

  Carousel.prototype._nearest = function (angle) {
    return Math.round(angle / this.step) * this.step;
  };

  Carousel.prototype._advance = function (s, dt, now) {
    var state = this.state;

    if (!state.introDone && this.ready) {
      if (!state.intro) {
        if (s.intro === "none") state.introDone = true;
        else state.intro = { type: s.intro, start: now };
      }
      if (state.intro && now - state.intro.start >= INTRO_LENGTH[state.intro.type]) {
        state.intro = null;
        state.introDone = true;
      }
    }

    var paused = (s.pauseOnHover && state.hover) || state.drag || now < state.holdUntil;
    var cruise = s.autoplay === "drift" && !paused && !state.intro ? s.speed * state.dir : 0;
    var busy = Boolean(state.intro) || state.drag;

    if (state.drag || state.intro) {
      state.velocity = state.drag ? state.velocity : 0;
    } else if (state.target !== null) {
      var remaining = dt;
      var damping = 2 * Math.sqrt(SPRING);
      while (remaining > 0) {
        var h = Math.min(remaining, 1 / 240);
        var accel = SPRING * (state.target - state.angle) - damping * state.velocity;
        state.velocity += accel * h;
        state.angle += state.velocity * h;
        remaining -= h;
      }
      if (Math.abs(state.target - state.angle) < 0.004 && Math.abs(state.velocity) < 0.03) {
        state.angle = state.target;
        state.velocity = 0;
        state.target = null;
      }
      busy = true;
    } else {
      var tau = 0.18 + s.momentum * 1.5;
      state.velocity += (cruise - state.velocity) * (1 - Math.exp(-dt / tau));
      state.angle += state.velocity * dt;
      if (cruise === 0 && s.snap && Math.abs(state.velocity) < SETTLE_SPEED) {
        state.target = this._nearest(state.angle);
      }
      busy = busy || cruise !== 0 || Math.abs(state.velocity) > 0.01 || state.target !== null;
    }

    if (s.autoplay === "step" && !paused && !state.intro && state.introDone) {
      if (!state.stepAt) state.stepAt = now + s.interval * 1000;
      if (now >= state.stepAt) {
        state.target = (state.target === null ? this._nearest(state.angle) : state.target) + s.step * state.dir;
        state.stepAt = now + s.interval * 1000;
      }
      busy = true;
    } else {
      state.stepAt = 0;
    }

    if (now < state.holdUntil) busy = true;

    var ease = 1 - Math.exp(-dt / 0.35);
    var aimYaw = state.pointer.inside ? state.pointer.x * s.parallax * 9 : 0;
    var aimPitch = state.pointer.inside ? -state.pointer.y * s.parallax * 6 : 0;
    state.yaw += (aimYaw - state.yaw) * ease;
    state.pitch += (aimPitch - state.pitch) * ease;
    if (Math.abs(aimYaw - state.yaw) > 0.01 || Math.abs(aimPitch - state.pitch) > 0.01) busy = true;

    return busy;
  };

  Carousel.prototype._render = function (s, now) {
    var state = this.state;
    var elapsed = state.intro ? now - state.intro.start : 0;
    var swell = 1 + s.stretch * 0.12 * Math.min(1, Math.abs(state.velocity) / 420);
    var spinOffset = 0;

    if (state.intro && state.intro.type === "spin") {
      var p = easeOut(clamp(elapsed / INTRO_LENGTH.spin, 0, 1));
      spinOffset = -300 * state.dir * (1 - p);
    } else if (state.intro && state.intro.type === "assemble") {
      var p2 = easeOut(clamp(elapsed / INTRO_LENGTH.assemble, 0, 1));
      spinOffset = -32 * state.dir * (1 - p2);
    }

    var angle = state.angle + spinOffset;
    var R = s.radius * swell;

    if (s.axis === "x") {
      this.camera.style.transform =
        "translate3d(0, 0, " + -R + "px) rotateY(" + (s.tilt + state.yaw) + "deg) rotateX(" + state.pitch + "deg)";
      this.ring.style.transform = "rotateX(" + -angle + "deg)";
    } else if (s.layout.inward) {
      this.camera.style.transform =
        "translate3d(0, 0, " + (s.perspective - 1) + "px) rotateX(" + (s.tilt + state.pitch) + "deg) rotateY(" + state.yaw + "deg)";
      this.ring.style.transform = "rotateY(" + angle + "deg)";
    } else {
      this.camera.style.transform =
        "translate3d(0, 0, " + -R + "px) rotateX(" + (s.tilt + state.pitch) + "deg) rotateY(" + state.yaw + "deg)";
      this.ring.style.transform = "rotateY(" + angle + "deg)";
    }

    for (var index = 0; index < s.count; index += 1) {
      var card = this.cardEls[index];
      if (!card) continue;

      var base = index * s.step;
      var mod = this._introCard(elapsed, base);
      var r = R * mod.radius;
      var transform;

      if (s.axis === "x") {
        transform = "rotateX(" + -base + "deg) translateZ(" + r + "px)";
      } else if (s.layout.inward) {
        transform = "rotateY(" + base + "deg) translateZ(" + -r + "px)";
      } else {
        transform = "rotateY(" + base + "deg) translateZ(" + r + "px)";
        if (s.layout.billboard) transform += " rotateY(" + -(base + angle) + "deg)";
      }
      if (mod.lift) transform += s.axis === "x" ? " translateX(" + mod.lift + "px)" : " translateY(" + mod.lift + "px)";

      card.style.transform = transform;

      var world = wrap(base + angle);
      var facing = Math.cos(world * TO_RAD);
      if (s.layout.inward) card.style.visibility = Math.abs(world) > 86 ? "hidden" : "";
      var fade = s.depthFade * Math.pow((1 - facing) / 2, 1.25);
      card.style.setProperty("--cc-depth", fade.toFixed(3));
    }

    var next = ((Math.round(-state.angle / s.step) % s.count) + s.count) % s.count || 0;
    if (next !== this.active) this._setActive(next);
  };

  Carousel.prototype._setActive = function (index) {
    var changed = index !== this.active;
    this.active = index;
    if (!changed) return;

    if (this.options.captions) this._paintCaption();
    if (this.state.announce) this._announce();
    this.state.announce = false;
    if (typeof this.options.onChange === "function") this.options.onChange(index);
  };

  Carousel.prototype._paintCaption = function (force) {
    if (!this.caption) return;
    var item = this.items[this.active < 0 ? 0 : this.active];
    if (!item) return;

    var title = this.captionTitle;
    while (title.firstChild) title.removeChild(title.firstChild);

    var label = el("span");
    label.textContent = item.title || "";
    title.appendChild(label);

    if (item.subtitle) {
      var sub = el("span", "circular-carousel__subtitle");
      sub.textContent = item.subtitle;
      title.appendChild(sub);
    }

    var count = this.captionCount;
    while (count.firstChild) count.removeChild(count.firstChild);

    var current = this.active < 0 ? 0 : this.active;
    count.appendChild(this._digits(current + 1));
    var slash = el("span", "circular-carousel__slash");
    slash.textContent = "/";
    count.appendChild(slash);
    var total = el("span");
    total.textContent = this._fa(String(this.count));
    count.appendChild(total);

    if (!force) {
      /* انیمیشن ورود عنوان، مثل نسخهٔ اصلی */
      title.style.animation = "none";
      void title.offsetWidth;
      title.style.animation = "";
    }
  };

  Carousel.prototype._fa = function (value) {
    return String(value).replace(/[0-9]/g, function (d) {
      return FA_DIGITS.charAt(Number(d));
    });
  };

  Carousel.prototype._digits = function (value) {
    var wrapEl = el("span", "circular-carousel__digits");
    var padded = this._fa(String(value).length < 2 ? "0" + value : String(value));

    for (var i = 0; i < padded.length; i += 1) {
      var slot = el("span", "circular-carousel__digit");
      var reel = el("span", "circular-carousel__reel");
      reel.style.transform = "translateY(" + -FA_DIGITS.indexOf(padded.charAt(i)) * 10 + "%)";
      for (var n = 0; n < FA_DIGITS.length; n += 1) {
        var digit = el("span");
        digit.textContent = FA_DIGITS.charAt(n);
        reel.appendChild(digit);
      }
      slot.appendChild(reel);
      wrapEl.appendChild(slot);
    }
    return wrapEl;
  };

  Carousel.prototype._announce = function () {
    if (!this.live) return;
    var item = this.items[this.active] || this.items[0];
    if (!item) return;
    var text = (item.label || item.title || "") + "، " + (this.active + 1) + " از " + this.count;
    this.live.textContent = text;
  };

  /* ---------------------------------------------------------------- حلقه */
  Carousel.prototype._frame = function (now) {
    this._raf = 0;
    var s = this._settings();
    var state = this.state;
    var dt = state.last ? Math.min((now - state.last) / 1000, 0.05) : 1 / 60;
    state.last = now;

    var busy = this._advance(s, dt, now);
    this._render(s, now);

    if (busy && this._visible && !document.hidden) {
      this._raf = global.requestAnimationFrame(this._boundFrame);
    } else {
      state.last = 0;
    }
  };

  Carousel.prototype._loop = function () {
    if (!this._raf && this._visible && !document.hidden) {
      this._raf = global.requestAnimationFrame(this._boundFrame);
    }
  };

  /* ---------------------------------------------------------------- رویدادها */
  Carousel.prototype._attach = function () {
    var self = this;
    var root = this.root;
    var state = this.state;

    this._onWheel = function (event) {
      var s = self._settings();
      if (!s.draggable) return;
      var delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : 0;
      if (!delta) return;
      event.preventDefault();
      var perPixel = 180 / (Math.PI * s.radius * state.fit);
      state.target = null;
      state.angle -= delta * perPixel * (s.layout.inward ? -1 : 1);
      state.velocity = -delta * perPixel * (s.layout.inward ? -1 : 1) * 30;
      state.holdUntil = performance.now() + 1600;
      clearTimeout(state.wheelTimer);
      state.wheelTimer = setTimeout(function () {
        if (self._settings().snap) state.target = self._nearest(state.angle + state.velocity * 0.12);
        self._loop();
      }, 140);
      self._loop();
    };

    this._onVisibility = function () {
      if (document.hidden) {
        cancelAnimationFrame(self._raf);
        self._raf = 0;
        state.last = 0;
      } else {
        self._loop();
      }
    };

    this._resize = new ResizeObserver(function () {
      self._measure();
      self._loop();
    });
    this._resize.observe(root);

    this._io = new IntersectionObserver(function (entries) {
      self._visible = entries[0].isIntersecting;
      if (self._visible) {
        self._loop();
      } else {
        cancelAnimationFrame(self._raf);
        self._raf = 0;
        state.last = 0;
      }
    });
    this._io.observe(root);

    this._onPointerDown = function (event) {
      state.suppressClick = false;
      if (!self._settings().draggable || event.button !== 0) return;
      state.press = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        angle: state.angle,
        moved: false,
        origin: 0,
        samples: [{ time: performance.now(), angle: state.angle }]
      };
    };

    this._onPointerMove = function (event) {
      if (event.pointerType === "mouse") {
        state.pointer.inside = true;
        var rect = root.getBoundingClientRect();
        state.pointer.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        state.pointer.y = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      }

      var press = state.press;
      if (!press || press.id !== event.pointerId) {
        self._loop();
        return;
      }

      var s = self._settings();
      var delta = s.axis === "x" ? event.clientY - press.y : event.clientX - press.x;
      var cross = s.axis === "x" ? event.clientX - press.x : event.clientY - press.y;

      if (!press.moved) {
        if (Math.abs(delta) < DRAG_THRESHOLD) return;
        if (Math.abs(cross) > Math.abs(delta) * 1.2 && event.pointerType !== "mouse") {
          state.press = null;
          return;
        }
        press.moved = true;
        press.origin = delta;
        state.drag = true;
        state.target = null;
        state.velocity = 0;
        self.dragging = true;
        root.setAttribute("data-dragging", "");
        try {
          root.setPointerCapture(event.pointerId);
        } catch (e) { /* بی‌اهمیت */ }
      }

      var perPixel = 180 / (Math.PI * s.radius * state.fit);
      state.angle = press.angle + (delta - press.origin) * perPixel * (s.layout.inward ? -1 : 1);

      var now = performance.now();
      press.samples.push({ time: now, angle: state.angle });
      while (press.samples.length > 2 && now - press.samples[0].time > 110) press.samples.shift();
      self._loop();
    };

    this._onPointerUp = function (event) {
      var press = state.press;
      if (!press || press.id !== event.pointerId) return;
      state.press = null;
      if (!press.moved) return;

      state.drag = false;
      self.dragging = false;
      root.removeAttribute("data-dragging");
      state.suppressClick = true;
      state.announce = true;

      var s = self._settings();
      var first = press.samples[0];
      var last = press.samples[press.samples.length - 1];
      var span = (last.time - first.time) / 1000;
      var velocity = span > 0.008 ? clamp((last.angle - first.angle) / span, -1400, 1400) : 0;
      state.velocity = velocity;
      if (Math.abs(velocity) > 60) state.dir = velocity < 0 ? -1 : 1;

      var coasting = s.autoplay === "drift" && !(s.pauseOnHover && state.hover && event.pointerType === "mouse");
      if (s.snap && !coasting) {
        var tau = 0.18 + s.momentum * 1.5;
        state.target = Math.round((state.angle + velocity * tau * 0.55) / s.step) * s.step;
      }
      self._loop();
    };

    this._onPointerEnter = function (event) {
      if (event.pointerType !== "mouse") return;
      state.hover = true;
      self._loop();
    };

    this._onPointerLeave = function (event) {
      if (event.pointerType === "mouse") {
        state.hover = false;
        state.pointer.inside = false;
      }
      self._loop();
    };

    this._onClick = function (event) {
      if (state.suppressClick) {
        state.suppressClick = false;
        return;
      }
      var card = event.target.closest ? event.target.closest("[data-cc-index]") : null;
      if (!card) return;
      var index = Number(card.getAttribute("data-cc-index"));
      state.announce = true;
      if (self.options.focusOnClick !== false) self.goTo(index);
      if (typeof self.options.onItemClick === "function") self.options.onItemClick(self.items[index], index);
    };

    this._onKeyDown = function (event) {
      var forward = self.axis === "x" ? "ArrowDown" : "ArrowLeft";
      var backward = self.axis === "x" ? "ArrowUp" : "ArrowRight";
      if (event.key === forward) self.stepBy(1);
      else if (event.key === backward) self.stepBy(-1);
      else if (event.key === "Home") self.goTo(0);
      else if (event.key === "End") self.goTo(self.count - 1);
      else if (event.key === "Enter" || event.key === " ") {
        if (typeof self.options.onItemClick === "function") {
          self.options.onItemClick(self.items[self.active], self.active);
        } else {
          return;
        }
      } else return;
      event.preventDefault();
    };

    root.addEventListener("wheel", this._onWheel, { passive: false });
    root.addEventListener("pointerdown", this._onPointerDown);
    root.addEventListener("pointermove", this._onPointerMove);
    root.addEventListener("pointerup", this._onPointerUp);
    root.addEventListener("pointercancel", this._onPointerUp);
    root.addEventListener("pointerenter", this._onPointerEnter);
    root.addEventListener("pointerleave", this._onPointerLeave);
    root.addEventListener("click", this._onClick);
    root.addEventListener("keydown", this._onKeyDown);
    document.addEventListener("visibilitychange", this._onVisibility);

    this._measure();
    this._render(this._settings(), performance.now());
    this._loop();
  };

  Carousel.prototype._bindMotion = function () {
    var self = this;
    this._motionQuery = global.matchMedia("(prefers-reduced-motion: reduce)");

    function sync() {
      self.reduced = self._motionQuery.matches;
      self._measure();
      self._loop();
    }

    this._onMotionChange = sync;
    sync();

    if (this._motionQuery.addEventListener) {
      this._motionQuery.addEventListener("change", sync);
    } else if (this._motionQuery.addListener) {
      this._motionQuery.addListener(sync);
    }
  };

  /* ---------------------------------------------------------------- API عمومی */
  Carousel.prototype.goTo = function (index) {
    var state = this.state;
    var s = this._settings();
    var target = -index * s.step;
    target += 360 * Math.round((state.angle - target) / 360);
    state.target = target;
    state.holdUntil = performance.now() + 2800;
    this._loop();
  };

  Carousel.prototype.stepBy = function (delta) {
    var state = this.state;
    var s = this._settings();
    var base = state.target === null ? Math.round(state.angle / s.step) * s.step : state.target;
    state.target = base - delta * s.step * (s.layout.inward ? -1 : 1);
    state.holdUntil = performance.now() + 2800;
    state.announce = true;
    this._loop();
  };

  Carousel.prototype.destroy = function () {
    cancelAnimationFrame(this._raf);
    clearTimeout(this.state.wheelTimer);
    if (this._resize) this._resize.disconnect();
    if (this._io) this._io.disconnect();

    var root = this.root;
    root.removeEventListener("wheel", this._onWheel);
    root.removeEventListener("pointerdown", this._onPointerDown);
    root.removeEventListener("pointermove", this._onPointerMove);
    root.removeEventListener("pointerup", this._onPointerUp);
    root.removeEventListener("pointercancel", this._onPointerUp);
    root.removeEventListener("pointerenter", this._onPointerEnter);
    root.removeEventListener("pointerleave", this._onPointerLeave);
    root.removeEventListener("click", this._onClick);
    root.removeEventListener("keydown", this._onKeyDown);
    document.removeEventListener("visibilitychange", this._onVisibility);

    if (this._motionQuery) {
      if (this._motionQuery.removeEventListener) this._motionQuery.removeEventListener("change", this._onMotionChange);
      else if (this._motionQuery.removeListener) this._motionQuery.removeListener(this._onMotionChange);
    }
  };

  global.CircularCarousel = Carousel;
})(window);
