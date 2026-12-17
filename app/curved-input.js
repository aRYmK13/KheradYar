/* ======================================================================
   خردیار — CurvedInput (پورتِ وانیلا از React Bits)
   متن روی کمان می‌نشیند، مکان‌نما عمود بر مماسِ کمان می‌ایستد و با هر
   جابه‌جایی دوباره چشمک می‌زند.

   نکتهٔ مهم: ورودیِ واقعی حذف نمی‌شود؛ فقط نامرئی می‌شود. برای همین
   label[for]، autofill، صفحه‌خوان، اعتبارسنجیِ auth.js و form.reset
   همه بی‌تغییر کار می‌کنند.
   استفاده:  new CurvedInput(hostElement)
   ====================================================================== */
(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var uid = 0;

  function el(name, attrs) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
      }
    }
    return node;
  }

  function CurvedInput(host, options) {
    if (!host) return;

    var input = host.querySelector("input");
    if (!input) return;

    this.host = host;
    this.input = input;
    this.id = ++uid;
    this.geo = { w: 0, h: 0 };
    this.dead = false;

    this.opts = { height: 78, pad: 16, bulge: 22 };
    if (options) {
      for (var key in options) {
        if (Object.prototype.hasOwnProperty.call(options, key) && key in this.opts) this.opts[key] = options[key];
      }
    }

    this.build();
    this.bind();
    this.layout();
    this.render();
    host.classList.add("is-ready");
  }

  /* --- ساختِ صحنه --------------------------------------------------------- */

  CurvedInput.prototype.build = function () {
    var gradId = "curved-grad-" + this.id;
    var pathId = "curved-path-" + this.id;

    var svg = el("svg", {
      class: "curved__svg",
      "aria-hidden": "true",
      focusable: "false",
      preserveAspectRatio: "none"
    });

    var defs = el("defs");

    var grad = el("linearGradient", {
      id: gradId,
      gradientUnits: "userSpaceOnUse",
      x1: "0",
      y1: "0",
      x2: "600",
      y2: "0"
    });
    [
      [0, "#2b3087", 0],
      [0.2, "#303698", 0.62],
      [0.8, "#6c71b6", 0.62],
      [1, "#6c71b6", 0]
    ].forEach(function (stop) {
      grad.appendChild(
        el("stop", { offset: String(stop[0]), "stop-color": stop[1], "stop-opacity": String(stop[2]) })
      );
    });

    var path = el("path", { id: pathId, fill: "none" });
    defs.appendChild(grad);
    defs.appendChild(path);

    var stroke = "url(#" + gradId + ")";
    var glow = el("use", { class: "curved__glow", href: "#" + pathId, stroke: stroke });
    var rail = el("use", { class: "curved__rail", href: "#" + pathId, stroke: stroke });

    var text = el("text", { class: "curved__text" });
    var textPath = el("textPath", { href: "#" + pathId, startOffset: "100%", "text-anchor": "end" });
    text.appendChild(textPath);

    var placeholder = el("text", { class: "curved__placeholder" });
    var placePath = el("textPath", { href: "#" + pathId, startOffset: "100%", "text-anchor": "end" });
    placeholder.appendChild(placePath);

    var caret = el("line", { class: "curved__caret", x1: "0", y1: "0", x2: "0", y2: "0" });

    /* عنصرِ اندازه‌گیری: دیده نمی‌شود، فقط عرضِ پیشوندها را می‌دهد */
    var measure = el("text", { class: "curved__measure", x: "0", y: "0" });

    svg.appendChild(defs);
    svg.appendChild(glow);
    svg.appendChild(rail);
    svg.appendChild(text);
    svg.appendChild(placeholder);
    svg.appendChild(caret);
    svg.appendChild(measure);

    this.host.insertBefore(svg, this.input);

    this.svg = svg;
    this.grad = grad;
    this.path = path;
    this.textPath = textPath;
    this.placePath = placePath;
    this.caret = caret;
    this.measureEl = measure;
  };

  /* --- چیدمان ------------------------------------------------------------- */

  CurvedInput.prototype.layout = function () {
    if (this.dead) return;

    var w = Math.max(140, this.host.clientWidth);
    var h = Math.max(64, this.host.clientHeight || this.opts.height);
    if (w === this.geo.w && h === this.geo.h) return;

    var pad = Math.min(this.opts.pad + 6, w * 0.07);
    var base = h - 22;
    var bulge = Math.min(this.opts.bulge, w * 0.055);

    this.geo = { w: w, h: h, pad: pad, base: base, bulge: bulge };

    this.path.setAttribute(
      "d",
      "M " + pad + " " + base + " Q " + w / 2 + " " + (base - bulge * 2) + " " + (w - pad) + " " + base
    );
    this.svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    this.grad.setAttribute("x2", String(w));

    /* متن دقیقاً به انتهای مسیر چسبیده بود و جوهرِ آخرین حرف از خط بیرون
       می‌زد؛ ۱۶ پیکسل عقب می‌کشیم تا متن روی خط بنشیند نه بعد از آن */
    var total = 0;
    try {
      total = this.path.getTotalLength();
    } catch (e) {
      total = w;
    }
    this.textEnd = Math.max(0, total - 16);
    this.textPath.setAttribute("startOffset", this.textEnd.toFixed(1));
    this.placePath.setAttribute("startOffset", this.textEnd.toFixed(1));

    this.render();
  };

  /* --- متن و مکان‌نما ------------------------------------------------------ */

  CurvedInput.prototype.render = function () {
    if (this.dead) return;

    var value = this.input.value || "";
    var empty = value.length === 0;

    this.host.classList.toggle("is-empty", empty);
    this.textPath.textContent = empty ? "" : value;
    this.placePath.textContent = this.input.getAttribute("placeholder") || "";
    this.updateCaret();
  };

  CurvedInput.prototype.widthOf = function (str) {
    if (!str) return 0;
    this.measureEl.textContent = str;
    try {
      return this.measureEl.getComputedTextLength();
    } catch (e) {
      return 0;
    }
  };

  CurvedInput.prototype.updateCaret = function () {
    var input = this.input;
    var caret = this.caret;

    if (this.dead || document.activeElement !== input) {
      caret.setAttribute("opacity", "0");
      return;
    }

    var value = input.value || "";
    var total = this.path.getTotalLength();
    var end = typeof this.textEnd === "number" ? this.textEnd : total;
    if (!total) {
      caret.setAttribute("opacity", "0");
      return;
    }

    var index = input.selectionStart;
    if (index == null) index = value.length;

    /* متن با انتهای مسیر تراز است، پس فاصلهٔ مکان‌نما از سرِ مسیر:
       نقطهٔ پایانِ متن منهای عرضِ نویسه‌های سمتِ راستِ مکان‌نما */
    var offset = end - this.widthOf(value.slice(0, index));
    offset = Math.max(0, Math.min(total, offset));

    var p = this.path.getPointAtLength(offset);
    var q = this.path.getPointAtLength(Math.min(total, offset + 2));
    if (q.x === p.x && q.y === p.y) q = this.path.getPointAtLength(Math.max(0, offset - 2));

    var dx = q.x - p.x;
    var dy = q.y - p.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    /* نرمالِ رو به بالا */
    var nx = dy / len;
    var ny = -dx / len;

    caret.setAttribute("x1", (p.x + nx * 17).toFixed(2));
    caret.setAttribute("y1", (p.y + ny * 17).toFixed(2));
    caret.setAttribute("x2", (p.x - nx * 6).toFixed(2));
    caret.setAttribute("y2", (p.y - ny * 6).toFixed(2));
    caret.setAttribute("opacity", "1");

    /* چشمک از صفر شروع شود تا مکان‌نما بعد از هر حرکت دیده شود */
    caret.style.animation = "none";
    caret.getBoundingClientRect();
    caret.style.animation = "";
  };

  /* --- رویدادها ----------------------------------------------------------- */

  CurvedInput.prototype.bind = function () {
    var self = this;
    var input = this.input;

    var render = function () {
      self.render();
    };

    this.handlers = {
      input: render,
      keyup: render,
      click: render,
      select: render,
      change: render,
      focus: function () {
        self.host.classList.add("is-focused");
        self.updateCaret();
      },
      blur: function () {
        self.host.classList.remove("is-focused");
        self.updateCaret();
      }
    };

    for (var type in this.handlers) {
      if (Object.prototype.hasOwnProperty.call(this.handlers, type)) {
        input.addEventListener(type, this.handlers[type]);
      }
    }

    /* form.reset مقدار را خالی می‌کند ولی رویدادِ input نمی‌آید */
    this.form = input.form;
    this.onReset = function () {
      window.setTimeout(render, 0);
    };
    if (this.form) this.form.addEventListener("reset", this.onReset);

    this.onResize = function () {
      self.layout();
    };
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(this.onResize);
      this.resizeObserver.observe(this.host);
    } else {
      window.addEventListener("resize", this.onResize);
    }
  };

  CurvedInput.prototype.destroy = function () {
    this.dead = true;

    for (var type in this.handlers) {
      if (Object.prototype.hasOwnProperty.call(this.handlers, type)) {
        this.input.removeEventListener(type, this.handlers[type]);
      }
    }
    if (this.form) this.form.removeEventListener("reset", this.onReset);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    else window.removeEventListener("resize", this.onResize);

    if (this.svg) this.svg.remove();
    this.host.classList.remove("is-ready", "is-empty", "is-focused");
  };

  window.CurvedInput = CurvedInput;
})();
