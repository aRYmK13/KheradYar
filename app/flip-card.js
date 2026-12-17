/* ==========================================================================
   خردیار — FlipCard (پورت جاوااسکریپت خالص از React Bits)
   کارت دو رو: کلیک، کشیدن یا کلید، رو را عوض می‌کند.
   بدون وابستگی؛ فنرها با یک حلقهٔ rAF مشترک جلو می‌روند.
   ========================================================================== */
(function (global) {
  "use strict";

  var SLOP = { fine: 4, coarse: 8 };
  var FLING = 0.16;
  var HISTORY_MS = 90;
  var TILT = { stiffness: 240, damping: 24 };
  var LIFT = { stiffness: 320, damping: 26 };

  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }

  function snap(deg) {
    return Math.round(deg / 180) * 180;
  }

  function isBack(deg) {
    return Math.abs(Math.round(deg / 180)) % 2 === 1;
  }

  function num(value, fallback) {
    return typeof value === "number" && isFinite(value) ? value : fallback;
  }

  /* --- فنر خطی ---------------------------------------------------------- */
  function Spring(value, stiffness, damping) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
    this.active = false;
  }

  Spring.prototype.set = function (value) {
    this.value = this.target = value;
    this.velocity = 0;
    this.active = false;
  };

  Spring.prototype.to = function (target, velocity) {
    this.target = target;
    this.velocity = velocity || 0;
    this.active = true;
  };

  Spring.prototype.step = function (dt) {
    if (!this.active) return false;
    var steps = Math.max(1, Math.ceil(dt / 0.008));
    var h = dt / steps;
    for (var i = 0; i < steps; i += 1) {
      var accel = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }
    if (Math.abs(this.value - this.target) < 0.04 && Math.abs(this.velocity) < 0.04) {
      this.value = this.target;
      this.velocity = 0;
      this.active = false;
    }
    return this.active;
  };

  /* --- حلقهٔ مشترک ------------------------------------------------------ */
  var pool = [];
  var frame = 0;
  var last = 0;

  function tick(now) {
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    var alive = false;
    for (var i = 0; i < pool.length; i += 1) {
      if (pool[i]._step(dt)) alive = true;
    }
    if (alive) {
      frame = global.requestAnimationFrame(tick);
    } else {
      frame = 0;
      last = 0;
    }
  }

  function wake() {
    if (frame) return;
    last = 0;
    frame = global.requestAnimationFrame(tick);
  }

  /* --- سازنده ----------------------------------------------------------- */
  function FlipCard(host, options) {
    this.host = host;
    this.options = options || {};
    this.reduce = global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.axis = this.options.axis === "x" ? "x" : "y";
    this.disabled = this.options.disabled === true;
    this.grip = null;
    this.shown = this.options.defaultFlipped === true;
    this.dirty = true;
    this.width = 300;
    this.height = 400;
    this._init();
  }

  FlipCard.prototype._init = function () {
    var self = this;
    var host = this.host;
    var opts = this.options;

    var front = host.querySelector('[data-face="front"]');
    var back = host.querySelector('[data-face="back"]');
    if (!front || !back) return;

    this.front = front;
    this.back = back;

    var shadow = document.createElement("span");
    shadow.className = "flip-card__shadow";
    shadow.setAttribute("aria-hidden", "true");

    var rotor = document.createElement("div");
    rotor.className = "flip-card__rotor";

    front.classList.add("flip-card__face", "flip-card__face--front");
    back.classList.add("flip-card__face", "flip-card__face--back");

    if (opts.glare !== false) {
      [front, back].forEach(function (face) {
        var glare = document.createElement("span");
        glare.className = "flip-card__glare";
        glare.setAttribute("aria-hidden", "true");
        face.appendChild(glare);
      });
    }

    rotor.appendChild(front);
    rotor.appendChild(back);
    host.appendChild(shadow);
    host.appendChild(rotor);

    this.shadow = shadow;
    this.rotor = rotor;

    host.classList.add("flip-card");
    host.setAttribute("role", "button");
    host.tabIndex = this.disabled ? -1 : 0;
    host.setAttribute("aria-pressed", this.shown ? "true" : "false");
    if (opts.ariaLabel) host.setAttribute("aria-label", opts.ariaLabel);
    if (this.disabled) host.setAttribute("aria-disabled", "true");
    if (this.axis === "x") host.dataset.axis = "x";
    if (opts.draggable !== false && !this.disabled && !this.reduce) host.dataset.draggable = "";
    if (this.disabled) host.dataset.disabled = "";

    if (opts.radius != null) host.style.setProperty("--fc-radius", opts.radius + "px");
    if (opts.glareOpacity != null) host.style.setProperty("--fc-glare", opts.glareOpacity);

    var stiffness = num(opts.stiffness, 170);
    var damping = num(opts.damping, 20);
    this.turn = new Spring(this.shown ? 180 : 0, stiffness, damping);
    this.tiltX = new Spring(0, TILT.stiffness, TILT.damping);
    this.tiltY = new Spring(0, TILT.stiffness, TILT.damping);
    this.lift = new Spring(1, LIFT.stiffness, LIFT.damping);
    this.sheen = new Spring(0, LIFT.stiffness, LIFT.damping);
    this.gx = 50;
    this.gy = 50;

    if (this.reduce) host.dataset.fade = this.shown ? "back" : "front";
    this._publish(this.shown, true);

    this._onDown = this._onPointerDown.bind(this);
    this._onMove = this._onPointerMove.bind(this);
    this._onUp = this._onPointerUp.bind(this);
    this._onCancel = this._onPointerCancel.bind(this);
    this._onEnter = this._onPointerEnter.bind(this);
    this._onLeave = this._onPointerLeave.bind(this);
    this._onKey = this._onKeyDown.bind(this);

    host.addEventListener("pointerdown", this._onDown);
    host.addEventListener("pointermove", this._onMove);
    host.addEventListener("pointerup", this._onUp);
    host.addEventListener("pointercancel", this._onCancel);
    host.addEventListener("lostpointercapture", this._onCancel);
    host.addEventListener("pointerenter", this._onEnter);
    host.addEventListener("pointerleave", this._onLeave);
    host.addEventListener("keydown", this._onKey);
    host.addEventListener("dragstart", function (event) {
      event.preventDefault();
    });

    pool.push(this);
  };

  /* --- چاپ حالت --------------------------------------------------------- */
  FlipCard.prototype._paint = function () {
    if (this.reduce || !this.rotor) return;

    var turn = this.turn.value;
    var facing = Math.abs(Math.cos((turn * Math.PI) / 180));
    var perspective = num(this.options.perspective, 1100);

    this.rotor.style.transform =
      "perspective(" +
      perspective +
      "px) scale(" +
      this.lift.value.toFixed(4) +
      ") rotateX(" +
      this.tiltX.value.toFixed(3) +
      "deg) rotateY(" +
      (turn + this.tiltY.value).toFixed(3) +
      "deg)";

    if (this.shadow) {
      this.shadow.style.transform = "scaleX(" + (0.08 + 0.92 * facing).toFixed(4) + ")";
      this.shadow.style.opacity = (0.1 + 0.9 * facing * facing).toFixed(3);
    }

    this.rotor.style.setProperty("--fc-gx", this.gx.toFixed(2) + "%");
    this.rotor.style.setProperty("--fc-gy", this.gy.toFixed(2) + "%");
    this.rotor.style.setProperty("--fc-sheen", this.sheen.value.toFixed(3));
  };

  FlipCard.prototype._publish = function (next, silent) {
    this.shown = next;
    this.host.setAttribute("aria-pressed", next ? "true" : "false");
    this.front.setAttribute("aria-hidden", next ? "true" : "false");
    this.back.setAttribute("aria-hidden", next ? "false" : "true");
    this.front.inert = next;
    this.back.inert = !next;
    if (this.reduce) this.host.dataset.fade = next ? "back" : "front";
    if (!silent && typeof this.options.onFlipChange === "function") {
      this.options.onFlipChange(next);
    }
  };

  FlipCard.prototype._step = function (dt) {
    var moving = false;
    moving = this.turn.step(dt) || moving;
    moving = this.tiltX.step(dt) || moving;
    moving = this.tiltY.step(dt) || moving;
    moving = this.lift.step(dt) || moving;
    moving = this.sheen.step(dt) || moving;
    if (moving || this.dirty) {
      this._paint();
      this.dirty = false;
    }
    return moving;
  };

  FlipCard.prototype._settle = function (to, velocity, instant) {
    this.turn.target = to;
    if (instant || this.reduce) {
      this.turn.set(to);
    } else {
      this.turn.to(to, velocity);
    }
    this.dirty = true;
    wake();

    var next = isBack(to);
    if (next !== this.shown) this._publish(next);
  };

  FlipCard.prototype._flip = function (instant) {
    var base = snap(this.turn.value);
    this._settle(isBack(base) ? base - 180 : base + 180, 0, instant);
  };

  FlipCard.prototype._rest = function () {
    this.tiltX.to(0, 0);
    this.tiltY.to(0, 0);
    this.sheen.to(0, 0);
    this.lift.to(1, 0);
    wake();
  };

  FlipCard.prototype._measure = function () {
    this.width = this.host.offsetWidth || 300;
    this.height = this.host.offsetHeight || 400;
  };

  /* --- اشاره‌گر ---------------------------------------------------------- */
  FlipCard.prototype._onPointerDown = function (event) {
    if (this.disabled || event.button !== 0 || this.grip) return;
    try {
      this.host.setPointerCapture(event.pointerId);
    } catch (error) {
      /* بی‌اهمیت */
    }
    this.turn.active = false;
    this.turn.velocity = 0;
    this._measure();

    this.grip = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      base: this.turn.value,
      moved: false,
      slop: event.pointerType === "touch" ? SLOP.coarse : SLOP.fine,
      hist: []
    };

    if (!this.reduce) {
      this.lift.to(num(this.options.hoverScale, 1.03), 0);
      wake();
    }
  };

  FlipCard.prototype._onPointerMove = function (event) {
    var grip = this.grip;

    if (grip && grip.id === event.pointerId) {
      var delta = this.axis === "x" ? event.clientY - grip.y : event.clientX - grip.x;

      if (!grip.moved) {
        if (Math.abs(delta) < grip.slop || this.options.draggable === false || this.reduce) return;
        grip.moved = true;
        this.host.dataset.dragging = "";
        this.tiltX.set(0);
        this.tiltY.set(0);
        this.sheen.set(0);
      }

      var span =
        num(this.options.dragDistance, 0) > 0
          ? num(this.options.dragDistance, 0)
          : this.axis === "x"
            ? this.height
            : this.width;

      var deg = grip.base + (this.axis === "x" ? -1 : 1) * (delta / span) * 180;
      this.turn.value = deg;
      this.turn.active = false;
      this.dirty = true;

      var now = performance.now();
      grip.hist.push({ t: now, v: deg });
      while (grip.hist.length > 2 && now - grip.hist[0].t > HISTORY_MS) grip.hist.shift();

      wake();
      return;
    }

    if (this.options.tilt === false || this.reduce || this.disabled) return;
    if (event.pointerType === "touch") return;

    var rect = this.host.getBoundingClientRect();
    var px = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    var py = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    var max = num(this.options.tiltMax, 12);

    this.tiltX.to((0.5 - py) * 2 * max, 0);
    this.tiltY.to((px - 0.5) * 2 * max, 0);
    this.gx = px * 100;
    this.gy = py * 100;
    this.sheen.to(1, 0);
    wake();
  };

  FlipCard.prototype._release = function (event, cancelled) {
    var grip = this.grip;
    if (!grip || grip.id !== event.pointerId) return;
    this.grip = null;

    try {
      if (this.host.hasPointerCapture(event.pointerId)) {
        this.host.releasePointerCapture(event.pointerId);
      }
    } catch (error) {
      /* بی‌اهمیت */
    }

    delete this.host.dataset.dragging;

    if (event.pointerType === "touch" || !this.host.matches(":hover")) this._rest();

    if (!grip.moved) {
      if (!cancelled && this.options.flipOnClick !== false) this._flip(false);
      else this._settle(this.turn.target, 0, false);
      return;
    }

    var here = this.turn.value;
    var velocity = 0;
    var first = grip.hist[0];
    var final = grip.hist[grip.hist.length - 1];

    if (!cancelled && first && final && final.t > first.t && performance.now() - final.t < 60) {
      velocity = ((final.v - first.v) / (final.t - first.t)) * 1000;
    }

    var to = cancelled
      ? snap(grip.base)
      : clamp(snap(here + velocity * FLING), snap(here) - 180, snap(here) + 180);

    this._settle(to, velocity, false);
  };

  FlipCard.prototype._onPointerUp = function (event) {
    this._release(event, false);
  };

  FlipCard.prototype._onPointerCancel = function (event) {
    this._release(event, true);
  };

  FlipCard.prototype._onPointerEnter = function (event) {
    if (this.reduce || this.disabled || event.pointerType === "touch") return;
    this.lift.to(num(this.options.hoverScale, 1.03), 0);
    wake();
  };

  FlipCard.prototype._onPointerLeave = function () {
    if (!this.grip) this._rest();
  };

  FlipCard.prototype._onKeyDown = function (event) {
    if (this.disabled) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) this._flip(false);
  };

  /* --- API -------------------------------------------------------------- */
  FlipCard.prototype.flip = function () {
    this._flip(false);
  };

  FlipCard.prototype.setFlipped = function (next) {
    this._settle(next ? 180 : 0, 0, false);
  };

  FlipCard.prototype.destroy = function () {
    var index = pool.indexOf(this);
    if (index !== -1) pool.splice(index, 1);

    this.host.removeEventListener("pointerdown", this._onDown);
    this.host.removeEventListener("pointermove", this._onMove);
    this.host.removeEventListener("pointerup", this._onUp);
    this.host.removeEventListener("pointercancel", this._onCancel);
    this.host.removeEventListener("lostpointercapture", this._onCancel);
    this.host.removeEventListener("pointerenter", this._onEnter);
    this.host.removeEventListener("pointerleave", this._onLeave);
    this.host.removeEventListener("keydown", this._onKey);
  };

  global.FlipCard = FlipCard;
})(window);
