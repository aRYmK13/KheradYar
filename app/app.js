/* خردیار — رفتار صفحهٔ فرود
   بدون شبکه، بدون کتابخانه، سازگار با file://  */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------------------------------------------------------- نوار پیشرفت */
  var bar = document.getElementById("progressBar");
  var ticking = false;

  function paintProgress() {
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    if (bar) bar.style.transform = "scaleX(" + ratio + ")";
    ticking = false;
  }

  if (bar) {
    paintProgress();
    window.addEventListener(
      "scroll",
      function () {
        if (!ticking) {
          ticking = true;
          window.requestAnimationFrame(paintProgress);
        }
      },
      { passive: true }
    );
    window.addEventListener("resize", paintProgress, { passive: true });
  }

  /* ---------------------------------------------------------------- ظاهر شدن با اسکرول */
  var revealItems = document.querySelectorAll(".reveal");

  if ("IntersectionObserver" in window && !reduceMotion) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    );
    Array.prototype.forEach.call(revealItems, function (el) {
      io.observe(el);
    });
  } else {
    Array.prototype.forEach.call(revealItems, function (el) {
      el.classList.add("is-in");
    });
  }

  /* ---------------------------------------------------------------- دموی پرسش از متن */
  /* دموی متن از هیرو برداشته شد؛ این بلوک با نبودِ #demo خودش را خاموش می‌کند
     و اگر روزی دمو برگشت، بدون تغییر دوباره راه می‌افتد. */
  (function initTextDemo() {
    var demo = document.getElementById("demo");
    var demoText = document.getElementById("demoText");
    var toolbar = document.getElementById("toolbar");
    var answerBox = document.getElementById("demoAnswer");
    var quoteEl = document.getElementById("demoQuote");
    var bodyEl = document.getElementById("demoAnswerBody");
    var srEl = document.getElementById("demoAnswerSr");
    var closeBtn = document.getElementById("demoClose");

    if (!demo || !demoText || !toolbar || !answerBox) return;

    var CITE = "جزوهٔ تو، فصل ۱، ص ۲۴";
    var currentQuote = "";
    var activeMark = null;

    var ANSWERS = {
      chloroplast: {
        explain:
          "کلروپلاست کارگاه فتوسنتز است؛ رنگدانهٔ سبز کلروفیل در آن نور را می‌گیرد و انرژی لازم برای تبدیل آب و کربن‌دی‌اکسید به قند را فراهم می‌کند. خروجی کار، قند و اکسیژن است.",
        example:
          "برگ درخت در آفتاب را در نظر بگیر: اگر چند روز جلوی نور را بگیری، ساخت قند کم می‌شود و برگ رنگ‌پریده می‌شود؛ چون ورودی نوری کارگاه کلروپلاست قطع شده است.",
        simpler:
          "گیاه یک آشپزخانهٔ کوچک دارد که سوختش نور خورشید است. آب و هوا را می‌گیرد و از آن‌ها غذا می‌سازد؛ اکسیژن هم اضافه می‌آید."
      },
      stages: {
        explain:
          "مرحلهٔ نوری با گرفتن نور، انرژی لازم را می‌سازد. مرحلهٔ کالوین همان انرژی را مصرف می‌کند تا از آب و کربن‌دی‌اکسید، قند بسازد. خروجی هر دو مرحله با هم، قند و اکسیژن است.",
        example:
          "مثل دو کارگر در یک کارگاه: اولی برق را وصل می‌کند، دومی با آن برق غذا می‌پزد. اگر برق قطع شود، پخت هم می‌ایستد.",
        simpler:
          "اول نور انرژی جمع می‌کند؛ بعد با همان انرژی، قند ساخته می‌شود. مرحلهٔ اول «باتری پرکن» است، مرحلهٔ دوم «آشپزی»."
      }
    };

    function topicFor(text) {
      if (/کالوین|نوری|مرحله/.test(text)) return "stages";
      return "chloroplast";
    }

    function trimQuote(text) {
      var clean = text.replace(/\s+/g, " ").trim();
      return clean.length > 110 ? clean.slice(0, 110).replace(/\s\S*$/, "") + "…" : clean;
    }

    function placeToolbar(rect) {
      var cardRect = demo.getBoundingClientRect();
      var center = rect.left - cardRect.left + rect.width / 2;
      var top = rect.top - cardRect.top;

      toolbar.hidden = false;
      toolbar.style.transform = "";

      var w = toolbar.offsetWidth;
      var h = toolbar.offsetHeight;
      var pad = 10;
      var maxCenter = cardRect.width - pad - w / 2;
      var safeCenter = Math.min(Math.max(center, pad + w / 2), Math.max(pad + w / 2, maxCenter));

      toolbar.style.left = safeCenter + "px";

      if (top - h - 12 < 0) {
        toolbar.style.transform = "translate(-50%, 12px)";
        toolbar.style.top = rect.bottom - cardRect.top + "px";
      } else {
        toolbar.style.top = top + "px";
      }
    }

    function openToolbarFor(rect, quote, mark) {
      currentQuote = quote;
      activeMark = mark || null;
      placeToolbar(rect);
    }

    function hideToolbar() {
      toolbar.hidden = true;
      Array.prototype.forEach.call(toolbar.querySelectorAll("button"), function (b) {
        b.removeAttribute("aria-pressed");
      });
    }

    function hideAnswer() {
      answerBox.hidden = true;
    }

    /* انتخاب با موس یا لمس */
    function handleSelectionEnd() {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

      var text = sel.toString().replace(/\s+/g, " ").trim();
      if (!text) return;

      var anchor = sel.anchorNode;
      var focus = sel.focusNode;
      if (!anchor || !focus) return;
      if (!demoText.contains(anchor) || !demoText.contains(focus)) return;

      var rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;

      openToolbarFor(rect, trimQuote(text), null);
    }

    demoText.addEventListener("mouseup", handleSelectionEnd);
    demoText.addEventListener("touchend", function () {
      window.setTimeout(handleSelectionEnd, 30);
    });

    document.addEventListener("keyup", function (event) {
      if (!event.shiftKey) return;
      if (event.key && event.key.indexOf("Arrow") === 0) handleSelectionEnd();
    });

    /* عبارت‌های هایلایت */
    Array.prototype.forEach.call(demoText.querySelectorAll(".mark"), function (mark) {
      mark.addEventListener("click", function (event) {
        hideAnswer();
        openToolbarFor(mark.getBoundingClientRect(), trimQuote(mark.textContent), mark);

        if (event.detail === 0) {
          var first = toolbar.querySelector("button");
          if (first) first.focus();
        }
      });
    });

    /* کنش‌های نوار */
    Array.prototype.forEach.call(toolbar.querySelectorAll("button[data-action]"), function (button) {
      button.addEventListener("click", function () {
        var action = button.getAttribute("data-action");
        var topic = topicFor(currentQuote);
        var pack = ANSWERS[topic] || ANSWERS.chloroplast;
        var text = pack[action] || pack.explain;

        Array.prototype.forEach.call(toolbar.querySelectorAll("button"), function (b) {
          b.removeAttribute("aria-pressed");
        });
        button.setAttribute("aria-pressed", "true");

        quoteEl.textContent = "«" + currentQuote + "»";
        if (srEl) srEl.textContent = text;
        bodyEl.textContent = "";
        if (window.__khMotion && window.__khMotion.type) {
          window.__khMotion.type(bodyEl, text);
        } else {
          bodyEl.textContent = text;
        }
        answerBox.hidden = false;

        hideToolbar();

        if (activeMark) activeMark.focus();
        else if (closeBtn) closeBtn.focus({ preventScroll: true });
      });
    });

    /* حرکت با کلید در نوار (RTL: چپ = بعدی) */
    toolbar.addEventListener("keydown", function (event) {
      var buttons = Array.prototype.slice.call(toolbar.querySelectorAll("button"));
      var index = buttons.indexOf(document.activeElement);
      if (index === -1) return;

      var next = -1;
      if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = index + 1;
      else if (event.key === "ArrowRight" || event.key === "ArrowUp") next = index - 1;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = buttons.length - 1;

      if (next !== -1) {
        event.preventDefault();
        buttons[(next + buttons.length) % buttons.length].focus();
      }
    });

    /* بستن */
    closeBtn.addEventListener("click", function () {
      hideAnswer();
      if (activeMark) activeMark.focus();
    });

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (!toolbar.hidden) {
        hideToolbar();
        if (activeMark) activeMark.focus();
        return;
      }
      if (!answerBox.hidden) {
        hideAnswer();
        if (activeMark) activeMark.focus();
      }
    });

    document.addEventListener("pointerdown", function (event) {
      if (toolbar.hidden) return;
      if (toolbar.contains(event.target)) return;
      if (event.target.closest && event.target.closest(".mark")) return;
      hideToolbar();
    });

  })();

})();

/* ======================================================================
   لایهٔ حرکت: تقسیم تیتر، تایپ پاسخ، شمارش، تابش کارت، پارالاکس
   ====================================================================== */
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FA = "۰۱۲۳۴۵۶۷۸۹";

  /* --- ماشین‌تحریر پاسخ ------------------------------------------------ */
  var typeToken = 0;

  function typeText(el, text) {
    if (!el) return;
    if (reduce) {
      el.textContent = text;
      return;
    }

    var token = ++typeToken;
    var step = Math.max(10, Math.min(24, 1200 / Math.max(text.length, 1)));

    el.textContent = "";
    el.classList.add("typing");

    var i = 0;
    function tick() {
      if (token !== typeToken) return;
      i += 1;
      el.textContent = text.slice(0, i);
      if (i < text.length) {
        window.setTimeout(tick, step);
      } else {
        el.classList.remove("typing");
      }
    }
    window.setTimeout(tick, 120);
  }

  window.__khMotion = { type: typeText };

  /* --- تقسیم تیتر به واژه ---------------------------------------------- */
  function splitElement(el) {
    var label = (el.textContent || "").replace(/\s+/g, " ").trim();
    var nodes = Array.prototype.slice.call(el.childNodes);
    var frag = document.createDocumentFragment();
    var index = 0;

    function addWord(node) {
      var word = document.createElement("span");
      word.className = "w";
      word.style.setProperty("--i", index);
      index += 1;
      word.appendChild(node);
      frag.appendChild(word);
    }

    nodes.forEach(function (node) {
      if (node.nodeType === 3) {
        node.textContent.split(/(\s+)/).forEach(function (part) {
          if (!part) return;
          if (!part.trim()) {
            frag.appendChild(document.createTextNode(" "));
            return;
          }
          addWord(document.createTextNode(part));
        });
      } else if (node.nodeType === 1) {
        addWord(node.cloneNode(true));
      }
    });

    el.textContent = "";
    el.appendChild(frag);
    el.classList.add("split");
    if (label) el.setAttribute("aria-label", label);
  }

  var splitEls = Array.prototype.slice.call(document.querySelectorAll("[data-split]"));

  splitEls.forEach(splitElement);

  if (splitEls.length) {
    if ("IntersectionObserver" in window) {
      var splitIO = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-in");
              splitIO.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.18 }
      );
      splitEls.forEach(function (el) {
        splitIO.observe(el);
      });
    } else {
      splitEls.forEach(function (el) {
        el.classList.add("is-in");
      });
    }
  }

  /* موج وزن روی تیتر با هاور */
  var lastWave = 0;

  splitEls.forEach(function (el) {
    el.addEventListener("mouseenter", function () {
      if (reduce) return;
      var now = Date.now();
      if (now - lastWave < 800) return;
      lastWave = now;

      el.classList.remove("wave");
      void el.offsetWidth;
      el.classList.add("wave");

      var total = 1150 + el.querySelectorAll(".w").length * 55;
      window.setTimeout(function () {
        el.classList.remove("wave");
      }, total);
    });
  });

  /* --- شمارش اعداد داشبورد -------------------------------------------- */
  var counted = false;

  function countUp(el) {
    var node = null;
    var i;

    for (i = 0; i < el.childNodes.length; i += 1) {
      var child = el.childNodes[i];
      if (child.nodeType === 3 && /[0-9۰-۹]/.test(child.textContent)) {
        node = child;
        break;
      }
    }
    if (!node) return;

    var raw = node.textContent;
    if (raw.indexOf(":") !== -1 || raw.indexOf("/") !== -1) return;

    var digitCount = (raw.match(/[0-9۰-۹]/g) || []).length;
    if (!digitCount) return;

    var plain = raw.replace(/[^0-9۰-۹]/g, "").replace(/[۰-۹]/g, function (d) {
      return String(FA.indexOf(d));
    });
    var target = parseInt(plain, 10);
    if (!isFinite(target) || target === 0) return;
    if (reduce) return;

    var start = 0;
    var duration = 950;

    function frame(now) {
      if (!start) start = now;
      var p = Math.min(1, (now - start) / duration);
      var eased = 1 - Math.pow(1 - p, 3);
      var value = String(Math.round(target * eased));
      while (value.length < digitCount) value = "0" + value;

      var k = 0;
      node.textContent = raw.replace(/[0-9۰-۹]/g, function () {
        return FA.charAt(parseInt(value.charAt(k++), 10));
      });

      if (p < 1) window.requestAnimationFrame(frame);
    }

    window.requestAnimationFrame(frame);
  }

  var frameEl = document.getElementById("analysisFrame");

  if (frameEl && "IntersectionObserver" in window) {
    var countIO = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting || counted) return;
          counted = true;
          Array.prototype.forEach.call(document.querySelectorAll(".stat__value"), countUp);
          countIO.disconnect();
        });
      },
      { threshold: 0.2 }
    );
    countIO.observe(frameEl);
  }

  /* --- آبشار هیت‌مپ ----------------------------------------------------- */
  Array.prototype.forEach.call(document.querySelectorAll(".heat__cell"), function (cell, i) {
    cell.style.transitionDelay = i * 9 + "ms";
  });

  /* --- تابش سه‌بعدی کارت‌ها -------------------------------------------- */
  function attachTilt(selector, max) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (card) {
      var queued = null;

      card.addEventListener("pointermove", function (event) {
        if (reduce || event.pointerType === "touch") return;
        if (queued) return;

        queued = window.requestAnimationFrame(function () {
          queued = null;
          var box = card.getBoundingClientRect();
          var px = (event.clientX - box.left) / box.width - 0.5;
          var py = (event.clientY - box.top) / box.height - 0.5;

          card.style.transform =
            "perspective(800px) rotateX(" +
            (-py * max).toFixed(2) +
            "deg) rotateY(" +
            (px * max).toFixed(2) +
            "deg)";
          card.style.setProperty("--mx", ((px + 0.5) * 100).toFixed(1) + "%");
          card.style.setProperty("--my", ((py + 0.5) * 100).toFixed(1) + "%");
        });
      });

      card.addEventListener("pointerleave", function () {
        if (queued) {
          window.cancelAnimationFrame(queued);
          queued = null;
        }
        card.style.transform = "";
      });
    });
  }

  /* کارت‌های «روش‌ها» کج‌شدن خودشان را دارند (FlipCard)؛ اینجا نه. */

  /* --- نور دکمه‌ها ------------------------------------------------------ */
  Array.prototype.forEach.call(document.querySelectorAll(".btn-primary"), function (button) {
    button.addEventListener("pointermove", function (event) {
      var box = button.getBoundingClientRect();
      button.style.setProperty("--mx", (((event.clientX - box.left) / box.width) * 100).toFixed(1) + "%");
      button.style.setProperty("--my", (((event.clientY - box.top) / box.height) * 100).toFixed(1) + "%");
    });
  });

  /* --- هدر فشرده و پارالاکس پس‌زمینهٔ هیرو ----------------------------- */
  var header = document.querySelector(".site-header");
  var hero = document.querySelector(".hero");
  var knot = document.querySelector(".hero__knot");
  var waves = document.querySelector(".hero__waves");
  var scrollQueued = false;

  function onScroll() {
    if (scrollQueued) return;
    scrollQueued = true;

    window.requestAnimationFrame(function () {
      scrollQueued = false;
      var y = window.scrollY || window.pageYOffset || 0;

      if (header) header.classList.toggle("is-scrolled", y > 16);
      if (reduce) return;

      /* اگر موج WebGL زنده است، همان لایه را جابه‌جا کن؛ وگرنه گرهِ SVG */
      var live = hero && hero.classList.contains("has-waves");
      var drift = live ? waves : knot;
      if (!drift) return;

      var cap = live ? 30 : 72;
      var rate = live ? 0.08 : 0.16;
      drift.style.transform = "translate3d(0," + Math.min(y * rate, cap).toFixed(1) + "px,0)";
    });
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
})();

/* ======================================================================
   مسیر آمادگی: کاروسل سه‌بعدی چهار پله + پنل جزئیات هم‌زمان
   اگر هر شرطی برقرار نباشد، شبکهٔ خوانای بدون جاوااسکریپت می‌ماند.
   ====================================================================== */
(function () {
  "use strict";

  var section = document.getElementById("journey");
  var fallback = document.getElementById("stepsFallback");
  var host = document.getElementById("journeyCarousel");
  var list = document.getElementById("journeyList");

  if (!section || !host || !list || !window.CircularCarousel) return;

  var items = [
    {
      src: "assets/steps/step-1.svg",
      alt: "سند جزوه با فلش رو به بالا، نماد دادن فایل به خردیار",
      title: "جزوه را بده",
      subtitle: "پلهٔ ۱ — ورودی",
      label: "پلهٔ ۱، جزوه را بده"
    },
    {
      src: "assets/steps/step-2.svg",
      alt: "کتاب باز با خطوط متن و تیک، نماد ساختن درسنامه",
      title: "درسنامه بگیر",
      subtitle: "پلهٔ ۲ — ساختار",
      label: "پلهٔ ۲، درسنامه بگیر"
    },
    {
      src: "assets/steps/step-3.svg",
      alt: "صفحهٔ متن با حباب گفت‌وگو، نماد پرسش از متن و تمرین",
      title: "بپرس و تمرین کن",
      subtitle: "پلهٔ ۳ — پرسش",
      label: "پلهٔ ۳، بپرس و تمرین کن"
    },
    {
      src: "assets/steps/step-4.svg",
      alt: "پله‌های صعودی با فلش، نماد آزمون و رسیدن به آمادگی",
      title: "آزمون بده",
      subtitle: "پلهٔ ۴ — سنجش",
      label: "پلهٔ ۴، آزمون بده"
    }
  ];

  var entries = Array.prototype.slice.call(list.querySelectorAll(".journey__item"));
  var carousel = null;

  function markActive(index) {
    entries.forEach(function (entry, i) {
      var on = i === index;
      entry.classList.toggle("is-active", on);
      if (on) entry.setAttribute("aria-current", "step");
      else entry.removeAttribute("aria-current");
    });
  }

  function select(index, fromCarousel) {
    markActive(index);
    if (carousel && !fromCarousel) carousel.goTo(index);
  }

  /* اگر فایل تصویر در دسترس نبود، همان شبکهٔ خوانا می‌ماند */
  function probe(done) {
    var pending = items.length;
    var failed = false;

    items.forEach(function (item) {
      var image = new Image();
      image.onload = function () {
        pending -= 1;
        if (pending === 0) done(failed);
      };
      image.onerror = function () {
        failed = true;
        pending -= 1;
        if (pending === 0) done(failed);
      };
      image.src = item.src;
    });
  }

  probe(function (failed) {
    if (failed) {
      section.hidden = true;
      if (fallback) fallback.hidden = false;
      return;
    }

    /* ابتدا آشکار کن تا عرض واقعی خوانده شود، بعد بساز */
    section.hidden = false;

    var width = host.clientWidth || window.innerWidth;
    var cardWidth = width < 400 ? 196 : width < 560 ? 216 : width < 900 ? 226 : width < 1200 ? 260 : 316;
    var gap = width < 400 ? 10 : width < 560 ? 16 : 36;

    try {
      carousel = new window.CircularCarousel(host, {
        items: items,
        preset: "orbit",
        intro: "rise",
        cardWidth: cardWidth,
        aspectRatio: 1,
        gap: gap,
        tilt: -14,
        speed: 7,
        autoplay: "drift",
        direction: "left",
        draggable: true,
        snap: true,
        pauseOnHover: true,
        focusOnClick: true,
        parallax: 0.22,
        stretch: 0.34,
        depthFade: 0.46,
        fadeColor: "#090911",
        innerShade: 0.6,
        cornerRadius: 18,
        captions: true,
        label: "چهار پلهٔ مسیر آمادگی",
        onChange: function (index) {
          markActive(index);
        },
        onItemClick: function (item, index) {
          select(index, true);
        }
      });
    } catch (error) {
      carousel = null;
      section.hidden = true;
      if (fallback) fallback.hidden = false;
      return;
    }

    /* کاروسل بالا آمد؛ شبکهٔ خوانای قدیمی پنهان می‌شود */
    if (fallback) fallback.hidden = true;

    entries.forEach(function (entry) {
      entry.addEventListener("click", function () {
        select(Number(entry.getAttribute("data-step")), false);
      });
    });
  });
})();

/* ======================================================================
   پس‌زمینهٔ موزاییک هولوگرافیک دعوت نهایی
   اگر WebGL2 نباشد یا شیدر کامپایل نشود، بخش با گرادیان و گره‌چینی می‌ماند.
   ====================================================================== */
(function () {
  "use strict";

  var host = document.getElementById("ctaHolo");
  if (!host || !window.HoloMosaic) return;

  try {
    window.__khHolo = new window.HoloMosaic(host, {
      color: "#0a0b1f",
      metalColor: "#e9eaf4",
      spectrum: "pearl",
      tileSize: 1.1,
      gap: 0.1,
      roundness: 0.22,
      bevel: 0.42,
      rotation: 0,
      scatter: 0.45,
      tilt: 0.5,
      swirl: 0.9,
      ripple: 0.7,
      bands: 1.35,
      softness: 0.62,
      intensity: 1.55,
      saturation: 0.6,
      glitter: 0.6,
      sheen: 0.85,
      grain: 0.06,
      speed: 0.45,
      fade: 0.32,
      opacity: 1,
      dpr: Math.min(window.devicePixelRatio || 1, 1.6),
      intro: true,
      mouseInteraction: true,
      flipOnClick: true
    });
  } catch (error) {
    host.setAttribute("data-holo", "off");
  }
})();

/* ======================================================================
   پس‌زمینهٔ ASCII گرادیانی بخش «روش‌ها» — با پالت خود سایت
   اگر WebGL2 نباشد، بخش با همان پس‌زمینهٔ کاغذی می‌ماند.
   ====================================================================== */
(function () {
  "use strict";

  var host = document.getElementById("sciAscii");
  if (!host || !window.GradientASCII) return;

  /* روی موبایل شبکهٔ درشت‌تر و رزولوشن کمتر تا با شش بوم کاغذ جابه‌جا شود. */
  var compact = window.matchMedia("(max-width: 720px)").matches;

  try {
    window.__khAscii = new window.GradientASCII(host, {
      colors: ["#1a1d51", "#2b3087", "#6c71b6", "#F2B134"],
      shape: "horizon",
      characters: " =+xX0S8#@",
      cellSize: 18,
      density: 0.44,
      glyphOpacity: 0.45,
      gradientOpacity: 0.34,
      glow: 0.16,
      flicker: 0.18,
      softness: 0.55,
      scale: 1.3,
      flow: 0.6,
      speed: compact ? 0.45 : 0.6,
      grain: 0.06,
      variation: 2,
      mouseInteraction: true,
      scrambleRadius: 0.11,
      clickEffect: "wave",
      intro: true,
      dpr: Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.75)
    });
  } catch (error) {
    host.setAttribute("data-ascii", "off");
  }
})();

/* ======================================================================
   کارت‌های «روش‌ها»: دو رو، با چرخش سه‌بعدی
   روی کارت روش، پشتش یک تمرین کوتاه. کلیک، کشیدن یا کلید، رو را عوض می‌کند.
   ====================================================================== */
(function () {
  "use strict";

  var cards = document.querySelectorAll(".sci-card[data-flip]");
  if (!cards.length || !window.FlipCard) return;

  Array.prototype.forEach.call(cards, function (card) {
    var titleEl = card.querySelector('[data-face="front"] h3');
    var title = titleEl ? titleEl.textContent.trim() : "کارت";

    card.__flip = new window.FlipCard(card, {
      axis: "y",
      flipOnClick: true,
      draggable: true,
      dragDistance: 0,
      tilt: true,
      tiltMax: 9,
      glare: true,
      glareOpacity: 0.16,
      hoverScale: 1.02,
      perspective: 1200,
      stiffness: 190,
      damping: 22,
      shadow: true,
      ariaLabel: "کارت «" + title + "» — برای دیدن پشت کارت، کلیک یا کشیدن کن"
    });
  });

  var grid = document.querySelector(".sci-grid");
  if (grid && !document.querySelector(".sci-flip-hint")) {
    var hint = document.createElement("p");
    hint.className = "sci-flip-hint";
    hint.textContent = "هر کارت دو روست: رویش روش، پشتش یک تمرین کوتاه. کلیک کن یا بکشش.";
    grid.parentNode.insertBefore(hint, grid.nextSibling);
  }
})();

/* ======================================================================
   تیترها با TechText: متن توپر، و داخل دایرهٔ نشانگر خط‌چینِ برداری
   متن اصلی در یک span پنهان می‌ماند تا صفحه‌خوان و جست‌وجو دست‌نخورده بمانند.
   ====================================================================== */
(function () {
  "use strict";

  var headings = document.querySelectorAll("h2[data-tech]");
  if (!headings.length || !window.TechText) return;

  Array.prototype.forEach.call(headings, function (heading) {
    heading.__tech = new window.TechText(heading, {
      text: heading.textContent.trim(),
      softness: 0.72,
      dashLength: 4,
      dashGap: 3,
      strokeWidth: 1.05,
      specks: 12,
      sweep: true,
      speed: 0.5,
      labels: true
    });
  });
})();

/* ======================================================================
   گویِ کریستالی بخش «تحلیل»
   پورتِ خالص است؛ اگر WebGL2 نبود، بی‌صدا کنار می‌رود.
   ====================================================================== */
(function () {
  "use strict";

  /* --- گوی: پالتِ بنفشِ خود سایت --- */
  var ballHost = document.querySelector("[data-crystal-ball]");
  if (ballHost && window.CrystalizedBall) {
    ballHost.__ball = new window.CrystalizedBall(ballHost, {
      preset: "nebula",
      color: "#5358a9",
      theme: "dark",
      size: 0.82,
      particleCount: 12000,
      fill: 0.5,
      motion: "rise",
      particleShape: "square",
      depth: 0.65,
      sway: 0.55,
      twinkle: 0.55,
      haze: 0.75,
      speed: 1,
      interactive: true,
      hoverStrength: 0.75,
      maxDpr: 1.6
    });
  }
})();
