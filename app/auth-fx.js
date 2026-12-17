/* ======================================================================
   خردیار — جلوه‌های صفحهٔ ورود
   چهار جزءِ React Bits که به وانیلا پورت شده‌اند، اینجا سوار می‌شوند:
     ShapeGrid  → پس‌زمینهٔ شبکه‌ای
     GooeyNav   → زبانهٔ ورود/ثبت‌نام
     StarBorder → ستارهٔ روی لبهٔ دکمه‌ها
     CurvedInput→ فیلدِ قوسیِ نام
   اگر هر اسکریپتی نیامده باشد، آن یکی رد می‌شود و بقیهٔ صفحه سالم می‌مانَد.
   ====================================================================== */
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fx = {};

  /* ۱) پس‌زمینه ------------------------------------------------------------ */
  var auth = document.querySelector(".auth");
  if (auth && window.ShapeGrid) {
    fx.grid = new window.ShapeGrid(auth, {
      shape: "square",
      cellSize: 46,
      lineWidth: 1,
      lineColor: "rgba(149, 152, 202, 0.17)",
      hoverColor: "#cfd1e7",
      hoverFillColor: "#303698",
      fillOpacity: 0.16,
      glow: 0.55,
      radius: 1.8,
      trail: 0.5,
      speed: reduce ? 0 : 0.2,
      direction: "diagonal",
      twinkle: reduce ? 0 : 0.16,
      opacity: 0.95,
      intro: !reduce
    });
  }

  /* ۲) زبانه‌ها ------------------------------------------------------------ */
  var tabs = document.getElementById("authTabs");
  if (tabs && window.GooeyNav) fx.gooey = new window.GooeyNav(tabs);

  /* ۳) دکمه‌ها ------------------------------------------------------------- */
  if (window.StarBorder) {
    fx.stars = [];
    Array.prototype.forEach.call(document.querySelectorAll(".btn"), function (button) {
      var star = window.StarBorder(button, { accent: "#c4c5e1", color: "#ffffff" });
      if (star) fx.stars.push(star);
    });
  }

  /* ۴) فیلدِ قوسی ---------------------------------------------------------- */
  var curved = document.querySelector("[data-curved]");
  if (curved && window.CurvedInput) fx.curved = new window.CurvedInput(curved);

  /* برای تست و برای خاموش‌کردنِ دستیِ جلوه‌ها از کنسول */
  window.KH_FX = fx;
})();
