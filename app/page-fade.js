/* ======================================================================
   خردیار — گذارِ نرمِ صفحه
   فقط محتوای اصلی (.page-fade) محو می‌شود؛ هدر و فوتر می‌مانند تا جابه‌جایی
   شبیهِ یک اپلیکیشن پیوسته دیده شود. ورود با انیمیشن CSS انجام می‌شود
   (بدون جاوااسکریپت هم کار می‌کند)، خروج اینجا مدیریت می‌شود.
   ====================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  if (!root.classList.contains("has-fade")) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var main = document.querySelector(".page-fade");
  if (!main) return;

  var OUT = 170;
  var leaving = false;

  /* انیمیشنِ ورود که تمام شد، جای خود را به گذارِ صریح می‌دهد تا محوشدن
     پیش از رفتن به صفحهٔ بعد واقعاً انیمیشن داشته باشد. */
  window.setTimeout(function () {
    main.classList.add("is-settled");
  }, 320);

  function samePage(url) {
    return url.pathname === location.pathname && url.search === location.search;
  }

  function isInternal(link) {
    if (!link || link.hasAttribute("download")) return false;
    if (link.target && link.target !== "_self") return false;

    var href = link.getAttribute("href");
    if (!href) return false;
    if (href.charAt(0) === "#") return false;
    if (/^(mailto:|tel:|javascript:|data:|blob:)/i.test(href)) return false;

    var url;
    try {
      url = new URL(link.href, location.href);
    } catch (e) {
      return false;
    }

    if (url.protocol !== location.protocol) return false;
    /* لنگرِ همین صفحه را به مرورگر می‌سپاریم تا اسکرولِ نرم خراب نشود */
    if (samePage(url)) return false;
    return true;
  }

  function restore() {
    leaving = false;
    main.classList.remove("is-leaving");
  }

  document.addEventListener("click", function (event) {
    if (leaving || event.defaultPrevented) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    var target = event.target;
    var link = target && target.closest ? target.closest("a") : null;
    if (!isInternal(link)) return;

    event.preventDefault();
    leaving = true;
    main.classList.add("is-leaving");

    var href = link.href;
    window.setTimeout(function () {
      location.href = href;
    }, OUT);

    /* اگر ناوبری به هر دلیلی انجام نشد، صفحه تاریک نماند */
    window.setTimeout(restore, 1400);
  });

  /* برگشت از حافظهٔ مرور: صفحه نباید محو بماند */
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) restore();
  });
})();
