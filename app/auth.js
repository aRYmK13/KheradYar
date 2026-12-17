/* ==========================================================================
   خردیار — ورود و ثبت‌نام
   اعتبارسنجی فرم و اتصال به حساب روی سرور.
   هیچ رمزی ذخیره نمی‌شود؛ فقط نام و شناسه، برای نمایشِ «وارد شده‌اید».
   ========================================================================== */
(function () {
  "use strict";


  var HINT = "حداقل ۸ نویسه، با حرف و رقم.";
  var LEVELS = ["", "ضعیف", "متوسط", "خوب", "قوی"];

  var panel = document.getElementById("authPanel");
  var tabsWrap = document.getElementById("authTabs");
  var tabLogin = document.getElementById("tabLogin");
  var tabSignup = document.getElementById("tabSignup");
  var formLogin = document.getElementById("panelLogin");
  var formSignup = document.getElementById("panelSignup");
  var done = document.getElementById("authDone");
  var doneTitle = document.getElementById("authDoneTitle");
  var status = document.getElementById("authStatus");
  var legal = panel ? panel.querySelector(".auth__legal") : null;

  if (!panel || !formLogin || !formSignup || !done) return;

  /* --- ابزارهای کوچک ----------------------------------------------------- */

  /* رقم‌های فارسی و عربی را به لاتین برمی‌گرداند تا ورودیِ فارسی هم قبول شود */
  function toLatin(value) {
    return String(value)
      .replace(/[\u06F0-\u06F9]/g, function (d) {
        return String(d.charCodeAt(0) - 0x06f0);
      })
      .replace(/[\u0660-\u0669]/g, function (d) {
        return String(d.charCodeAt(0) - 0x0660);
      });
  }

  function normalizeId(raw) {
    if (raw.includes("@")) return raw.trim().toLowerCase();
    var v = toLatin(raw).trim().replace(/[\s\-()]/g, "");
    if (!v) return "";
    if (v.indexOf("@") !== -1) return v.toLowerCase();
    if (v.indexOf("+98") === 0) v = "0" + v.slice(3);
    else if (v.indexOf("0098") === 0) v = "0" + v.slice(4);
    else if (v.length === 12 && v.indexOf("98") === 0) v = "0" + v.slice(2);
    return v;
  }

  function isEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  }

  function isPhone(v) {
    return /^09\d{9}$/.test(v);
  }

  /* --- خطاها ------------------------------------------------------------- */

  function fieldOf(input) {
    return input.closest("[data-field]");
  }

  function setError(input, message) {
    var field = fieldOf(input);
    var box = field ? field.querySelector(".field__error") : null;
    if (field) field.classList.add("is-invalid");
    if (box) {
      box.textContent = message;
      box.hidden = false;
    }
    input.setAttribute("aria-invalid", "true");
  }

  function clearError(input) {
    var field = fieldOf(input);
    var box = field ? field.querySelector(".field__error") : null;
    if (field) field.classList.remove("is-invalid");
    if (box) {
      box.textContent = "";
      box.hidden = true;
    }
    input.removeAttribute("aria-invalid");
  }

  /* اگر پیام خالی باشد، خطا پاک می‌شود و true برمی‌گردد */
  function apply(input, message) {
    if (message) {
      setError(input, message);
      return false;
    }
    clearError(input);
    return true;
  }

  function clearForm(form) {
    Array.prototype.forEach.call(form.querySelectorAll("input"), clearError);
  }

  /* --- قاعده‌ها ----------------------------------------------------------- */

  function checkName(input) {
    var v = input.value.trim().replace(/\s+/g, " ");
    if (!v) return "نامت را بنویس.";
    if (v.length < 3) return "نام باید حداقل ۳ نویسه باشد.";
    if (!/[\u0600-\u06FFA-Za-z]/.test(v)) return "نام باید حرف داشته باشد، نه فقط رقم.";
    return "";
  }

  function checkId(input) {
    var v = normalizeId(input.value);
    if (!v) return "ایمیل یا شمارهٔ موبایل را بنویس.";
    if (!isEmail(v) && !isPhone(v)) return "ایمیل یا شمارهٔ موبایل معتبر نیست.";
    return "";
  }

  function checkPass(input, strong) {
    var v = input.value;
    if (!v) return "رمز عبور را بنویس.";
    if (!strong) return "";
    if (v.length < 8) return "رمز باید حداقل ۸ نویسه باشد.";
    if (!/[A-Za-z\u0600-\u06FF]/.test(v) || !/[0-9]/.test(v)) {
      return "رمز باید هم حرف داشته باشد هم رقم.";
    }
    return "";
  }

  function checkConfirm(input, pass) {
    if (!input.value) return "رمز را دوباره بنویس.";
    if (input.value !== pass.value) return "رمزها یکی نیستند.";
    return "";
  }

  /* --- اعتبارسنجیِ زنده --------------------------------------------------- */

  function live(input, rule) {
    input.addEventListener("blur", function () {
      if (input.value) apply(input, rule(input));
    });
    input.addEventListener("input", function () {
      if (input.getAttribute("aria-invalid") === "true" && !rule(input)) clearError(input);
    });
  }

  var loginId = document.getElementById("loginId");
  var loginPass = document.getElementById("loginPass");
  var loginRemember = document.getElementById("loginRemember");
  var signupName = document.getElementById("signupName");
  var signupId = document.getElementById("signupId");
  var signupPass = document.getElementById("signupPass");
  var signupConfirm = document.getElementById("signupConfirm");
  var signupTerms = document.getElementById("signupTerms");

  live(loginId, checkId);
  live(loginPass, function (input) {
    return checkPass(input, false);
  });
  live(signupName, checkName);
  live(signupId, checkId);
  live(signupPass, function (input) {
    return checkPass(input, true);
  });
  live(signupConfirm, function (input) {
    return checkConfirm(input, signupPass);
  });

  signupPass.addEventListener("input", function () {
    if (signupConfirm.value) {
      apply(signupConfirm, checkConfirm(signupConfirm, signupPass));
    }
    updateStrength();
  });

  signupTerms.addEventListener("change", function () {
    if (signupTerms.checked) clearError(signupTerms);
  });

  /* --- سنجهٔ قدرت رمز ----------------------------------------------------- */

  var meter = panel.querySelector("[data-meter]");
  var bar = panel.querySelector("[data-strength-bar]");
  var hint = document.getElementById("signupPassHint");
  var lastLevel = -1;

  function score(value) {
    if (!value) return 0;
    var n = 0;
    if (value.length >= 8) n += 1;
    if (value.length >= 12) n += 1;
    if (/[A-Za-z]/.test(value) && /[0-9]/.test(value)) n += 1;
    if (/[^A-Za-z0-9]/.test(value)) n += 1;
    return Math.min(4, Math.max(1, n));
  }

  function updateStrength() {
    if (!meter || !bar) return;
    var n = score(signupPass.value);
    bar.style.width = n * 25 + "%";
    meter.setAttribute("data-level", String(n));
    /* فقط وقتی سطح عوض می‌شود متن را می‌نویسیم تا صفحه‌خوان با هر کلید حرف نزند */
    if (n !== lastLevel) {
      lastLevel = n;
      if (hint) hint.textContent = n ? "قدرت رمز: " + LEVELS[n] : HINT;
    }
  }

  /* --- نمایش/پنهان‌کردن رمز ----------------------------------------------- */

  Array.prototype.forEach.call(document.querySelectorAll("[data-toggle-pass]"), function (button) {
    button.addEventListener("click", function () {
      var input = document.getElementById(button.getAttribute("data-toggle-pass"));
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
      button.setAttribute("aria-label", show ? "پنهان‌کردن رمز عبور" : "نمایش رمز عبور");
      var eye = button.querySelector("[data-icon-eye]");
      var eyeOff = button.querySelector("[data-icon-eye-off]");
      if (eye) eye.hidden = show;
      if (eyeOff) eyeOff.hidden = !show;
      input.focus();
    });
  });

  /* --- نشست --------------------------------------------------------------- */

  function busy(form, on, label) {
    var button = form.querySelector(".auth__submit");
    if (!button) return;
    if (on) {
      button.dataset.label = button.textContent;
      button.textContent = label;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    } else {
      if (button.dataset.label) button.textContent = button.dataset.label;
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  function showDone(session, moveFocus) {
    panel.classList.add("is-done");
    formLogin.hidden = true;
    formSignup.hidden = true;
    if (tabsWrap) tabsWrap.hidden = true;
    if (legal) legal.hidden = true;
    done.hidden = false;
    status.textContent = "";

    var who = session && session.name ? String(session.name) : "";
    doneTitle.textContent = who ? "خوش آمدی، " + who + "." : "خوش آمدی.";

    if (moveFocus) {
      doneTitle.focus();
    }
  }

  function showForms() {
    panel.classList.remove("is-done");
    done.hidden = true;
    if (tabsWrap) tabsWrap.hidden = false;
    if (legal) legal.hidden = false;
  }

  function activate(mode, moveFocus) {
    var signup = mode === "signup";
    tabLogin.setAttribute("aria-selected", String(!signup));
    tabSignup.setAttribute("aria-selected", String(signup));
    tabLogin.classList.toggle("is-active", !signup);
    tabSignup.classList.toggle("is-active", signup);
    tabLogin.tabIndex = signup ? -1 : 0;
    tabSignup.tabIndex = signup ? 0 : -1;
    /* در حالت «وارد شده» فرم‌ها پنهان می‌مانند؛ عوض‌کردن زبانه نباید بازشان کند */
    if (!panel.classList.contains("is-done")) {
      formLogin.hidden = signup;
      formSignup.hidden = !signup;
    }
    status.textContent = "";
    clearForm(formLogin);
    clearForm(formSignup);
    panel.setAttribute("data-mode", signup ? "signup" : "login");

    /* روی file:// نمی‌شود تاریخچه را بازنویسی کرد؛ خطایش را می‌بلعیم */
    try {
      history.replaceState(null, "", signup ? "#signup" : "#login");
    } catch (e) {}

    if (moveFocus) {
      var first = signup ? signupName : loginId;
      if (first) first.focus();
    }
  }

  /* --- زبانه‌ها ------------------------------------------------------------ */

  function onTabKey(event) {
    var key = event.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
    event.preventDefault();
    var signup = key === "Home" ? false : key === "End" ? true : panel.getAttribute("data-mode") !== "signup";
    activate(signup ? "signup" : "login", false);
    (signup ? tabSignup : tabLogin).focus();
  }

  tabLogin.addEventListener("click", function () {
    activate("login", false);
  });
  tabSignup.addEventListener("click", function () {
    activate("signup", false);
  });
  tabLogin.addEventListener("keydown", onTabKey);
  tabSignup.addEventListener("keydown", onTabKey);

  Array.prototype.forEach.call(panel.querySelectorAll("[data-goto]"), function (button) {
    button.addEventListener("click", function () {
      activate(button.getAttribute("data-goto"), true);
    });
  });

  var forgot = panel.querySelector("[data-forgot]");
  if (forgot) {
    forgot.addEventListener("click", function () {
      status.textContent =
        "بازیابی خودکار رمز هنوز فعال نیست.";
    });
  }

  /* --- ارسال -------------------------------------------------------------- */

  formLogin.addEventListener("submit", function (event) {
    event.preventDefault();

    var bad = [];
    if (!apply(loginId, checkId(loginId))) bad.push(loginId);
    if (!apply(loginPass, checkPass(loginPass, false))) bad.push(loginPass);
    if (bad.length) {
      bad[0].focus();
      return;
    }

    submitAccount(formLogin,"login",{id:normalizeId(loginId.value),password:loginPass.value,remember:loginRemember.checked});
  });

  function submitAccount(form,action,data) {
    busy(form,true,"کمی صبر کن…");
    KY.api(action,data).then(function(){
      form.reset();
      location.replace("path.html");
    }).catch(function(error){
      status.textContent=error.message;
      busy(form,false,"");
    });
  }

  formSignup.addEventListener("submit", function (event) {
    event.preventDefault();

    var bad = [];
    if (!apply(signupName, checkName(signupName))) bad.push(signupName);
    if (!apply(signupId, checkId(signupId))) bad.push(signupId);
    if (!apply(signupPass, checkPass(signupPass, true))) bad.push(signupPass);
    if (!apply(signupConfirm, checkConfirm(signupConfirm, signupPass))) bad.push(signupConfirm);
    if (!apply(signupTerms, signupTerms.checked ? "" : "برای ساختن حساب باید قوانین را بپذیری.")) {
      bad.push(signupTerms);
    }
    if (bad.length) {
      bad[0].focus();
      return;
    }

    submitAccount(formSignup,"signup",{name:signupName.value.trim(),id:normalizeId(signupId.value),
      password:signupPass.value,consent:signupTerms.checked,remember:true});
  });
  document.querySelectorAll("[data-signout]").forEach(function(button){
    button.onclick = function(){
      KY.api("logout").then(()=>location.reload()).catch(KY.warn);
    };
  });
  activate(location.hash === "#signup" ? "signup" : "login", false);
  updateStrength();
  KY.ready.then(user=>{if(user.uid) showDone(user,false)});
})();
