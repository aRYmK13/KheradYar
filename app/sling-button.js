/* ==========================================================================
   SlingButton — پورتِ بدونِ ری‌اکت از React Bits
   ---------------------------------------------------------------------------
   چرا دستی؟ پروژه نه بیلد دارد نه npm؛ پس motion (فنر و velocity) و
   آیکون‌های Hugeicons با ~۱۲۰ خط کدِ خودمان جای‌گزین شده‌اند:
     • کششِ لاستیکی:  d = R·raw / (R + raw)      (همان فرمولِ کامپوننت)
     • فنرِ بازگشت:   انتگرالِ گیرنده-فنر با گامِ ثابت روی rAF
     • ذرات:          Web Animations API (dot.animate)
   سطحِ عمومی: window.createSlingButton(opts) → { node, setDisabled, destroy }
   ========================================================================== */

(function () {
  "use strict";

  var GAP = 4;
  var SLOP = { fine: 4, coarse: 8 };
  var FINGER_MAX = 3000;
  var HAND_MAX = 6000;
  var CANCEL = 0.5;
  var POWER_CAP = 1.5;
  var DOT_MS = 300;
  var EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function rubberband(o, dim, c) {
    c = c == null ? 0.55 : c;
    return (o * dim * c) / (dim + c * Math.abs(o));
  }

  /* فنرِ میراشده: همان حسِ spring با bounce در motion */
  function spring(opts) {
    var value = opts.from;
    var velocity = opts.velocity || 0;
    var target = opts.to;
    var stiffness = opts.stiffness;
    var damping = opts.damping;
    var onFrame = opts.onFrame;
    var onDone = opts.onDone;
    var raf = 0;
    var last = 0;

    function step(now) {
      raf = 0;
      if (!last) last = now;
      var dt = Math.min(1 / 30, (now - last) / 1000);
      last = now;
      var steps = Math.max(1, Math.ceil(dt * 240));
      var h = dt / steps;
      for (var i = 0; i < steps; i++) {
        velocity += (stiffness * (target - value) - damping * velocity) * h;
        value += velocity * h;
      }
      if (Math.abs(target - value) < 0.4 && Math.abs(velocity) < 8) {
        value = target;
        velocity = 0;
      }
      onFrame(value, velocity);
      if (value === target) {
        if (onDone) onDone();
        return;
      }
      raf = requestAnimationFrame(step);
    }

    raf = requestAnimationFrame(step);
    return {
      stop: function () {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      }
    };
  }

  var ARROW =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<path d="M12 19V5M6 11l6-6 6 6"/></svg>';

  function createSlingButton(o) {
    o = o || {};

    var size = o.size || 56;
    var strokeWidth = o.strokeWidth == null ? 3 : o.strokeWidth;
    var maxPull = o.maxPull == null ? 160 : o.maxPull;
    var R = maxPull;
    var ARM = Math.min(o.armAt == null ? 48 : o.armAt, 0.8 * R);
    var launchSpeed = o.launchSpeed == null ? 2600 : o.launchSpeed;
    var recoil = o.recoil == null ? 0.2 : o.recoil;
    var flight = o.flight == null ? 120 : o.flight;
    var count = Math.max(0, Math.round(o.particles == null ? 14 : o.particles));
    var spread = o.spread == null ? 60 : o.spread;
    var axis = o.axis || "any";
    var tapSends = o.tapSends !== false;
    var onSend = o.onSend;
    var disabled = !!o.disabled;
    var ariaLabel = o.ariaLabel || "فرستادن";

    var wellR = size / 2 + GAP + strokeWidth;
    var padR = size / 2 - strokeWidth / 2;
    var H = wellR + strokeWidth + 2;
    var DOT = Math.max(6, Math.round(size / 7));

    var reduce =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var root = document.createElement("span");
    root.className = "sling-button" + (o.className ? " " + o.className : "");
    root.style.setProperty("--sl-size", size + "px");
    root.style.setProperty("--sl-svg", 2 * H + "px");
    root.style.setProperty("--sl-pad", o.padColor || "#303698");
    root.style.setProperty("--sl-icon", o.iconColor || "#ffffff");
    root.style.setProperty("--sl-accent", o.accentColor || "#a7a9d3");
    root.style.setProperty("--sl-well", o.wellColor || "#181928");
    root.style.setProperty("--sl-band", o.bandColor || "#5b5fa6");
    root.style.setProperty("--sl-stroke", strokeWidth + "px");
    root.style.setProperty("--sl-dot", DOT + "px");

    var fx = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    fx.setAttribute("class", "sling-button__fx");
    fx.setAttribute("viewBox", -H + " " + -H + " " + 2 * H + " " + 2 * H);
    fx.setAttribute("aria-hidden", "true");

    var group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.setAttribute("class", "sling-button__tension");
    group.style.opacity = "0";

    var band = document.createElementNS("http://www.w3.org/2000/svg", "path");
    band.setAttribute("class", "sling-button__band");
    var hot = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hot.setAttribute("class", "sling-button__band sling-button__band--hot");

    group.appendChild(band);
    group.appendChild(hot);

    var well = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    well.setAttribute("class", "sling-button__well");
    well.setAttribute("r", wellR);

    var arc = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    arc.setAttribute("class", "sling-button__arc");
    arc.setAttribute("r", wellR);
    arc.setAttribute("pathLength", "1");
    arc.setAttribute("stroke-dasharray", "0 1");
    arc.style.opacity = "0";

    fx.appendChild(group);
    fx.appendChild(well);
    fx.appendChild(arc);
    root.appendChild(fx);

    var dots = [];
    for (var d = 0; d < count; d++) {
      var dot = document.createElement("span");
      dot.className = "sling-button__dot";
      dot.setAttribute("aria-hidden", "true");
      root.appendChild(dot);
      dots.push(dot);
    }

    var move = document.createElement("span");
    move.className = "sling-button__move";

    var pad = document.createElement("button");
    pad.type = "button";
    pad.className = "sling-button__pad";
    pad.setAttribute("aria-label", ariaLabel);
    pad.setAttribute("aria-describedby", "sl-hint");

    var face = document.createElement("span");
    face.className = "sling-button__face";
    var icon = document.createElement("span");
    icon.className = "sling-button__icon";
    icon.innerHTML = o.children || ARROW;
    face.appendChild(icon);
    pad.appendChild(face);
    move.appendChild(pad);
    root.appendChild(move);

    var sr = document.createElement("span");
    sr.className = "sling-button__sr";
    sr.id = "sl-hint";
    sr.textContent = "برای فرستادن Enter بزن، یا پد را بکش و رها کن.";
    root.appendChild(sr);

    /* ---------------------------------------------------------------- وضعیت */

    var pos = { x: 0, y: 0 };
    var dir = { ux: 0, uy: -1 };
    var grip = null;
    var armed = false;
    var anim = null;
    var queued = false;
    var skipClick = false;
    var power = 0;
    var dotTimer = 0;
    var dotPending = false;

    function paint() {
      queued = false;
      var x = pos.x;
      var y = pos.y;
      var proj = x * dir.ux + y * dir.uy;
      var p = clamp(proj / ARM, 0, 1);
      var dist = Math.hypot(x, y);
      var path = "";

      if (dist > 0.5) {
        var a = Math.atan2(y, x);
        var b = Math.acos(clamp((wellR - padR) / dist, -1, 1));
        path = [a + b, a - b]
          .map(function (t) {
            var cx = Math.cos(t);
            var cy = Math.sin(t);
            return (
              "M" +
              (wellR * cx).toFixed(2) +
              "," +
              (wellR * cy).toFixed(2) +
              "L" +
              (x + padR * cx).toFixed(2) +
              "," +
              (y + padR * cy).toFixed(2)
            );
          })
          .join("");
      }

      band.setAttribute("d", path);
      hot.setAttribute("d", path);
      hot.style.opacity = String(p);
      group.style.opacity = String(clamp(proj / 6, 0, 1));
      arc.setAttribute("stroke-dasharray", p + " " + (1 - p));
      arc.setAttribute("stroke-dashoffset", String(p / 2));
      arc.style.opacity = p > 0.01 ? "1" : "0";
      arc.setAttribute("transform", "rotate(" + (Math.atan2(-dir.uy, -dir.ux) * 180) / Math.PI + ")");

      move.style.transform = "translate(" + x.toFixed(2) + "px, " + y.toFixed(2) + "px)";

      /* آیکون به سمتِ کشش می‌چرخد */
      var angle = (Math.atan2(-dir.uy, -dir.ux) * 180) / Math.PI + 90;
      icon.style.transform = "rotate(" + angle * clamp(dist / 12, 0, 1) + "deg)";

      if (dotPending && proj <= size / 4) launchDot();
    }

    function schedule() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(paint);
    }

    function relaxIcon() {
      icon.style.transition = reduce ? "none" : "transform 360ms " + EASE_OUT;
      icon.style.transform = "rotate(0deg)";
    }

    function launchDot() {
      dotPending = false;
      clearTimeout(dotTimer);
      var base = Math.atan2(-dir.uy, -dir.ux);
      var cone = (spread * Math.PI) / 180;
      var push = 0.85 + 0.35 * power;

      dots.forEach(function (node, i) {
        var lead = i === 0;
        var angle = base + (lead ? 0 : (Math.random() + Math.random() - 1) * (cone / 2));
        var cx = Math.cos(angle);
        var cy = Math.sin(angle);
        var reach = (lead ? flight : flight * (0.3 + Math.random())) * push;
        var drift = lead ? 0 : (Math.random() - 0.5) * flight * 0.4;
        var scale = lead ? 1 : 0.3 + Math.random() * 0.6;
        var shrink = lead ? 0.6 : scale * (0.2 + Math.random() * 0.4);
        var duration = lead ? DOT_MS : DOT_MS * (0.7 + Math.random());
        var delay = lead ? 0 : Math.random() * 70;
        var to = wellR + reach;

        node.animate(
          [
            { transform: "translate(" + cx * wellR + "px, " + cy * wellR + "px) scale(" + scale + ")" },
            {
              transform:
                "translate(" +
                (cx * to - cy * drift) +
                "px, " +
                (cy * to + cx * drift) +
                "px) scale(" +
                shrink +
                ")"
            }
          ],
          { duration: duration, delay: delay, easing: EASE_OUT, fill: "none" }
        );
        node.animate(
          [
            { opacity: 1, offset: 0 },
            { opacity: 1, offset: 0.55 },
            { opacity: 0, offset: 1 }
          ],
          { duration: duration, delay: delay, easing: "linear", fill: "none" }
        );
      });
    }

    function setArmed(on) {
      armed = on;
      if (on) root.setAttribute("data-armed", "");
      else root.removeAttribute("data-armed");
      if (on) pad.setAttribute("data-armed", "");
      else pad.removeAttribute("data-armed");
    }

    function settle(vx, vy) {
      if (anim) anim.stop();
      if (reduce) {
        pos.x = 0;
        pos.y = 0;
        paint();
        return;
      }
      var alive = { x: true, y: true };
      anim = {
        stop: function () {
          alive.x = false;
          alive.y = false;
        }
      };
      var sx = spring({
        from: pos.x,
        velocity: vx,
        to: 0,
        stiffness: 240,
        damping: 17 + recoil * 0,
        onFrame: function (v) {
          if (!alive.x) return;
          pos.x = v;
          schedule();
        },
        onDone: function () {
          alive.x = false;
        }
      });
      var sy = spring({
        from: pos.y,
        velocity: vy,
        to: 0,
        stiffness: 240,
        damping: 17 + recoil * 0,
        onFrame: function (v) {
          if (!alive.y) return;
          pos.y = v;
          schedule();
        },
        onDone: function () {
          alive.y = false;
        }
      });
      anim.stop = function () {
        alive.x = false;
        alive.y = false;
        sx.stop();
        sy.stop();
      };
    }

    /* ---------------------------------------------------------------- رویداد */

    function onDown(e) {
      if (disabled || grip || e.button !== 0) return;
      var rect = root.getBoundingClientRect();
      var scale = rect.width / (root.offsetWidth || rect.width) || 1;
      if (anim) anim.stop();
      var dNow = Math.hypot(pos.x, pos.y);
      var dClamped = Math.min(dNow, 0.95 * R);
      var rawNow = dNow > 0.5 ? (R * dClamped) / (R - dClamped) : 0;
      grip = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scale: scale,
        moved: false,
        hist: [],
        rawOrigin: dNow > 0.5 ? { x: (rawNow * pos.x) / dNow, y: (rawNow * pos.y) / dNow } : { x: 0, y: 0 },
        slop: e.pointerType === "touch" ? SLOP.coarse : SLOP.fine
      };
      try {
        pad.setPointerCapture(e.pointerId);
      } catch (err) {
        /* بی‌صدا */
      }
      pad.setAttribute("data-held", "");
    }

    function onMove(e) {
      if (!grip || grip.id !== e.pointerId) return;
      var dx = (e.clientX - grip.startX) / grip.scale;
      var dy = (e.clientY - grip.startY) / grip.scale;
      var rx = grip.rawOrigin.x + dx;
      var ry = grip.rawOrigin.y + dy;
      if (axis === "horizontal") ry = rubberband(ry, size / 4);
      else if (axis === "vertical") rx = rubberband(rx, size / 4);
      if (!grip.moved && Math.hypot(dx, dy) > grip.slop) grip.moved = true;
      var raw = Math.hypot(rx, ry);
      if (raw < 0.01) return;
      var d = (R * raw) / (R + raw);
      var ux = rx / raw;
      var uy = ry / raw;
      dir = { ux: ux, uy: uy };
      pos.x = d * ux;
      pos.y = d * uy;
      schedule();

      var t = performance.now();
      grip.hist.push({ x: pos.x, y: pos.y, t: t });
      while (grip.hist.length > 4 || t - grip.hist[0].t > 80) grip.hist.shift();

      var nowArmed = d >= ARM;
      if (nowArmed !== armed) setArmed(nowArmed);
    }

    function release(pointerId, cancelled) {
      var g = grip;
      if (!g || g.id !== pointerId) return;
      grip = null;
      skipClick = true;
      try {
        pad.releasePointerCapture(pointerId);
      } catch (err) {
        /* بی‌صدا */
      }
      pad.removeAttribute("data-held");

      var d = Math.hypot(pos.x, pos.y);
      var p = d / ARM;
      var ux = dir.ux;
      var uy = dir.uy;
      var vx = 0;
      var vy = 0;

      if (!cancelled && g.hist.length > 1) {
        var a = g.hist[0];
        var b = g.hist[g.hist.length - 1];
        var dt = b.t - a.t;
        if (dt > 0 && performance.now() - b.t < 50) {
          vx = ((b.x - a.x) / dt) * 1000;
          vy = ((b.y - a.y) / dt) * 1000;
        }
      }
      var fm = Math.hypot(vx, vy);
      if (fm > FINGER_MAX) {
        vx *= FINGER_MAX / fm;
        vy *= FINGER_MAX / fm;
      }

      if (!g.moved) {
        relaxIcon();
        if (tapSends && !cancelled) fire();
      } else {
        var send = armed && !cancelled;
        var launch = send ? launchSpeed * Math.min(p, POWER_CAP) : CANCEL * launchSpeed * Math.min(p, 1);
        var v0x = vx - ux * launch;
        var v0y = vy - uy * launch;
        var m = Math.hypot(v0x, v0y);
        if (m > HAND_MAX) {
          v0x *= HAND_MAX / m;
          v0y *= HAND_MAX / m;
        }
        if (!send) relaxIcon();
        if (send) {
          fire();
          if (reduce) {
            root.setAttribute("data-sent", "");
            setTimeout(function () {
              root.removeAttribute("data-sent");
            }, 200);
          } else {
            power = clamp((Math.min(p, POWER_CAP) - 1) / (POWER_CAP - 1), 0, 1);
            dotPending = true;
            dotTimer = setTimeout(launchDot, 150);
          }
        }
        settle(v0x, v0y);
      }

      setArmed(false);
    }

    function fire() {
      if (disabled) return;
      if (onSend) onSend();
    }

    pad.addEventListener("pointerdown", onDown);
    pad.addEventListener("pointermove", onMove);
    pad.addEventListener("pointerup", function (e) {
      release(e.pointerId, false);
    });
    pad.addEventListener("pointercancel", function (e) {
      release(e.pointerId, true);
    });
    pad.addEventListener("lostpointercapture", function (e) {
      release(e.pointerId, true);
    });
    pad.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && grip) release(grip.id, true);
    });
    pad.addEventListener("click", function () {
      /* کلیکِ پس از کشش نباید دوباره بفرستد */
      if (skipClick) {
        skipClick = false;
        return;
      }
      fire();
    });

    paint();

    return {
      node: root,
      setDisabled: function (on) {
        disabled = !!on;
        if (disabled) pad.setAttribute("aria-disabled", "true");
        else pad.removeAttribute("aria-disabled");
      },
      destroy: function () {
        if (anim) anim.stop();
        clearTimeout(dotTimer);
      }
    };
  }

  window.createSlingButton = createSlingButton;
})();
