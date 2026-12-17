/* ======================================================================
   خردیار — نشان الکتریکی (قابل استفاده در هر صفحه)
   هر ظرفی با [data-emblem] دو لایه می‌گیرد: گاوِ بالدار در جلو، نیلوفر در عمق.
   هر دو در یک صحنهٔ preserve-3d با عمق‌های متفاوت می‌نشینند تا با حرکت
   اشاره‌گر پارالاکس بسازند. اگر WebGL2 نبود، همان ماسکِ شکل با گرادیان
   بنفش جای‌گزین می‌شود.

   <div class="emblem" data-emblem="hero">
     <div class="emblem__stage" data-emblem-stage>
       <div class="emblem__aura"></div>
       <div class="emblem__float">
         <div class="emblem__lotus" data-electric-logo="lotus"></div>
         <div class="emblem__crest" data-electric-logo="crest"></div>
       </div>
     </div>
   </div>
   ====================================================================== */
(function () {
  "use strict";

  var hosts = document.querySelectorAll("[data-emblem]");
  if (!hosts.length) return;

  var logos = window.KH_LOGOS || {};
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* اندازهٔ بوم و شلوغیِ رشته‌ها به اندازهٔ ظرف بسته است */
  var PRESETS = {
    hero: {
      crest: {
        color: "#e4e5f2",
        glowColor: "#474da4",
        /* bleed بوم را ۱٫۴۸ برابر می‌کند تا هاله بیرونِ کادر جا داشته باشد؛
           در عوض scale به همان نسبت کم می‌شود تا اندازهٔ دیده‌شده ثابت بماند. */
        bleed: 0.24,
        scale: 0.635,
        intensity: 1.05,
        glow: 0.62,
        thickness: 1.42,
        strands: 3,
        bend: 0.55,
        crackle: 1.35,
        arcs: 1,
        flicker: 0.55,
        fill: 0.05,
        speed: 2.4,
        interactive: true,
        cursorIntensity: 0.8,
        cursorRadius: 190,
        pixelBudget: 1.2e6,
        maxDpr: 1.25
      },
      lotus: {
        color: "#c8cae4",
        glowColor: "#4147a1",
        bleed: 0.24,
        scale: 0.642,
        intensity: 0.6,
        glow: 0.45,
        thickness: 1.05,
        strands: 2,
        bend: 0.45,
        crackle: 1,
        arcs: 0.45,
        flicker: 0.4,
        fill: 0,
        speed: 1.3,
        interactive: false,
        pixelBudget: 3.5e5,
        maxDpr: 1.2
      }
    },
    aside: {
      crest: {
        color: "#e4e5f2",
        glowColor: "#474da4",
        bleed: 0.24,
        scale: 0.635,
        intensity: 1,
        glow: 0.58,
        thickness: 1.36,
        strands: 3,
        bend: 0.55,
        crackle: 1.25,
        arcs: 0.9,
        flicker: 0.5,
        fill: 0.05,
        speed: 2.1,
        interactive: true,
        cursorIntensity: 0.7,
        cursorRadius: 160,
        pixelBudget: 6e5,
        maxDpr: 1.3
      },
      lotus: {
        color: "#c8cae4",
        glowColor: "#4147a1",
        bleed: 0.24,
        scale: 0.642,
        intensity: 0.58,
        glow: 0.42,
        thickness: 1.02,
        strands: 2,
        bend: 0.45,
        crackle: 0.95,
        arcs: 0.4,
        flicker: 0.38,
        fill: 0,
        speed: 1.2,
        interactive: false,
        pixelBudget: 2.2e5,
        maxDpr: 1.2
      }
    }
  };

  var idle = window.requestIdleCallback
    ? function (fn) {
        window.requestIdleCallback(fn, { timeout: 1200 });
      }
    : function (fn) {
        window.setTimeout(fn, 320);
      };

  function clone(source) {
    var out = {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
    }
    return out;
  }

  function staticFallback(host, key) {
    if (!host || !logos[key]) return;
    host.style.setProperty("--emblem-mask", 'url("' + logos[key] + '")');
    host.classList.add("is-static");
  }

  function mount(host, key, options) {
    if (!host || !logos[key] || !window.ElectricLogo) return null;
    options.src = logos[key];
    options.onFail = function () {
      staticFallback(host, key);
    };
    var instance = new window.ElectricLogo(host, options);
    host.__electric = instance;
    return instance;
  }

  /* چرخش سه‌بعدی با اشاره‌گر -------------------------------------------- */
  function tilt(host, stage) {
    if (!stage || reduce || !fine) return;

    var MAX_X = 6;
    var MAX_Y = 11;
    var targetX = 0;
    var targetY = 0;
    var curX = 0;
    var curY = 0;
    var raf = 0;

    function step() {
      raf = 0;
      curX += (targetX - curX) * 0.13;
      curY += (targetY - curY) * 0.13;
      stage.style.setProperty("--em-x", curX.toFixed(2) + "deg");
      stage.style.setProperty("--em-y", curY.toFixed(2) + "deg");
      if (Math.abs(targetX - curX) > 0.04 || Math.abs(targetY - curY) > 0.04) {
        raf = window.requestAnimationFrame(step);
      }
    }

    function kick() {
      if (!raf) raf = window.requestAnimationFrame(step);
    }

    host.addEventListener(
      "pointermove",
      function (event) {
        var rect = host.getBoundingClientRect();
        var nx = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        var ny = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        targetY = -nx * 2 * MAX_Y;
        targetX = ny * 2 * MAX_X;
        kick();
      },
      { passive: true }
    );

    host.addEventListener(
      "pointerleave",
      function () {
        targetX = 0;
        targetY = 0;
        kick();
      },
      { passive: true }
    );
  }

  function boot(host) {
    var preset = PRESETS[host.getAttribute("data-emblem")] || PRESETS.hero;
    var stage = host.querySelector("[data-emblem-stage]");
    var crestHost = host.querySelector('[data-electric-logo="crest"]');
    var lotusHost = host.querySelector('[data-electric-logo="lotus"]');

    mount(crestHost, "crest", clone(preset.crest));

    /* لایهٔ عمق سنگین‌تر نیست، ولی دیرتر شروع می‌شود تا محتوا سریع بیاید */
    idle(function () {
      mount(lotusHost, "lotus", clone(preset.lotus));
    });

    tilt(host, stage);
  }

  /* همه در بارگذاری سوار می‌شوند — حتی اگر ظرف پنهان باشد.
     دلیل: ردیابیِ شکل و ساختِ برنامهٔ شیدر گران است؛ اگر سوارشدن را به
     لحظهٔ نمایش بسپاریم، جابه‌جاییِ نما با یک وقفهٔ محسوس شروع می‌شود.
     کامپوننت خودش ResizeObserver دارد و به‌محضِ اندازه گرفتن، دوباره می‌کشد. */
  Array.prototype.forEach.call(hosts, boot);
})();
