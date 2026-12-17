/* ======================================================================
   خردیار — GooeyNav (پورتِ وانیلا از React Bits)
   زبانه‌های ورود/ثبت‌نام: یک حبابِ چسبناک که با فیلترِ goo جابه‌جا می‌شود
   و قطره‌های دنباله‌اش داخلش آب می‌شوند.

   چرا SVG/goo و نه شیدر؟ افکتِ چسبندگی از جنسِ آلفاست: بلور + تقویتِ آلفا.
   همان کاری که نسخهٔ اصلی با فیلترِ SVG می‌کند، بدونِ هزینهٔ یک بافتِ WebGL.
   استفاده:  new GooeyNav(hostElement)
   ====================================================================== */
(function () {
  "use strict";

  var FILTER_ID = "gooey-tabs-filter";
  var NS = "http://www.w3.org/2000/svg";

  function svgEl(name, attrs) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
      }
    }
    return node;
  }

  /* فیلتر یک‌بار در سند ساخته می‌شود و همهٔ نمونه‌ها از آن استفاده می‌کنند */
  function ensureFilter() {
    if (document.getElementById(FILTER_ID)) return;

    var root = svgEl("svg", { "aria-hidden": "true", focusable: "false", width: "0", height: "0" });
    root.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";

    var filter = svgEl("filter", {
      id: FILTER_ID,
      x: "-40%",
      y: "-90%",
      width: "180%",
      height: "280%",
      "color-interpolation-filters": "sRGB"
    });

    /* ۶ پیکسل بلور، بعد آلفا با شیبِ تند به صفر و یک می‌رسد:
       هرچه به هم نزدیک باشد، یکی می‌شود؛ هرچه دور، جدا می‌مانَد. */
    filter.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "6", result: "blur" }));
    filter.appendChild(
      svgEl("feColorMatrix", {
        in: "blur",
        type: "matrix",
        values: "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10",
        result: "goo"
      })
    );

    root.appendChild(filter);
    document.body.appendChild(root);
  }

  function GooeyNav(host) {
    if (!host) return;

    this.host = host;
    this.items = Array.prototype.slice.call(host.querySelectorAll('[role="tab"], [data-gooey-item]'));
    if (!this.items.length) return;

    host.classList.add("gooey");
    ensureFilter();
    this.build();
    this.bind();

    /* چیدمانِ اول بی‌درنگ و بی‌انیمیشن (کلاسِ ready هنوز نیامده)، بعد
       گذارها روشن می‌شوند تا حباب از گوشهٔ چپ سُر نخورد */
    this.sync();
    window.requestAnimationFrame(function () {
      host.classList.add("gooey--ready");
    });
  }

  GooeyNav.prototype.build = function () {
    var goo = document.createElement("span");
    goo.className = "gooey__goo";
    goo.setAttribute("aria-hidden", "true");

    this.blob = document.createElement("span");
    this.blob.className = "gooey__blob";
    this.dropA = document.createElement("span");
    this.dropA.className = "gooey__drop gooey__drop--a";
    this.dropB = document.createElement("span");
    this.dropB.className = "gooey__drop gooey__drop--b";

    goo.appendChild(this.blob);
    goo.appendChild(this.dropA);
    goo.appendChild(this.dropB);
    this.host.insertBefore(goo, this.host.firstChild);
    this.goo = goo;
  };

  GooeyNav.prototype.active = function () {
    var items = this.items;
    for (var i = 0; i < items.length; i++) {
      if (items[i].getAttribute("aria-selected") === "true" || items[i].classList.contains("is-active")) {
        return items[i];
      }
    }
    return items[0];
  };

  GooeyNav.prototype.sync = function () {
    var item = this.active();
    if (!item) return;

    var w = item.offsetWidth;
    var x = item.offsetLeft;
    /* زبانه پنهان است (حالتِ «وارد شده»)؛ بعد از نمایش دوباره صدا زده می‌شویم */
    if (!w) return;

    this.blob.style.width = w + "px";
    this.blob.style.transform = "translate3d(" + x + "px,0,0)";
    this.dropA.style.transform = "translate3d(" + (x + w / 2 - 8) + "px,0,0)";
    this.dropB.style.transform = "translate3d(" + (x + w / 2 - 5.5) + "px,0,0)";
  };

  GooeyNav.prototype.bind = function () {
    var self = this;

    /* زبانه‌ها بی‌درنگ هم‌گام می‌شوند، نه در فریمِ بعد: خواندنِ offsetLeft یک
       چیدمانِ اجباری است ولی همان لحظه انجام می‌شود و حباب بدونِ یک فریم
       تأخیر راه می‌افتد. گذارِ CSS از موقعیتِ قبلی شروع می‌شود، پس نرم می‌مانَد. */
    var syncNow = function () {
      self.sync();
    };

    /* تغییرِ اندازه می‌تواند حلقهٔ ResizeObserver را بچرخاند؛ آن یکی را به
       فریمِ بعد می‌سپاریم */
    var queued = 0;
    var syncLater = function () {
      if (queued) return;
      queued = window.requestAnimationFrame(function () {
        queued = 0;
        self.sync();
      });
    };

    this.onClick = syncNow;
    this.items.forEach(function (item) {
      item.addEventListener("click", syncNow);
    });

    /* کلیدهای جهت، «ثبت‌نام کن» و «خروج» زبانه را برنامه‌ای عوض می‌کنند */
    if (typeof MutationObserver === "function") {
      this.observer = new MutationObserver(syncNow);
      this.items.forEach(function (item) {
        self.observer.observe(item, { attributes: true, attributeFilter: ["class", "aria-selected"] });
      });
    }

    this.onResize = syncLater;
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(syncLater);
      this.resizeObserver.observe(this.host);
    } else {
      window.addEventListener("resize", syncLater);
    }
  };

  GooeyNav.prototype.destroy = function () {
    var self = this;
    this.items.forEach(function (item) {
      item.removeEventListener("click", self.onClick);
    });
    if (this.observer) this.observer.disconnect();
    if (this.resizeObserver) this.resizeObserver.disconnect();
    else window.removeEventListener("resize", this.onResize);
    if (this.goo) this.goo.remove();
    this.host.classList.remove("gooey", "gooey--ready");
  };

  window.GooeyNav = GooeyNav;
})();
