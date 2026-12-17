/* ==========================================================================
   درس‌نامه‌ساز — مرحلهٔ ۱: تحلیل جزوه · مرحلهٔ ۲: درس‌نامهٔ آمادهٔ چاپ
   بدون کتابخانه، بدون بیلد. درخواستِ مدل از ورکرِ Cloudflare (ai-config.js)
   یا /api/llm سرور می‌رود؛ روی file:// مستقیم پشتیبانی نمی‌شود.
   ========================================================================== */
(function () {
  "use strict";

  /* ترتیبِ انتخابِ مسیرِ مدل:
     ۱) اگر در ai-config.js نشانیِ ورکر (window.KY_AI.worker) باشد → همهٔ درخواست‌ها
        از ورکر می‌روند و کلیدِ مدل فقط در ورکر می‌ماند.
     ۲) وگرنه روی سرور → /api/llm (پروکسیِ خودمان؛ کلیدِ مدل در سرور).
     ۳) وگرنه روی file:// → مستقیم از مرورگر جواب نمی‌گیرد؛ پیامِ راهنما. */
  var LOCAL = location.protocol === "file:";
  var AI = window.KY_AI || {};
  var WORKER = String(AI.worker || "").trim();
  var WORKER_TOKEN = String(AI.token || "").trim();
  var DIRECT = "";
  var VIA_WORKER = !!WORKER;
  var NO_DIRECT = LOCAL && !VIA_WORKER;
  /* ریشهٔ سایت از روی نشانیِ صفحه: /app/x.html → /  و /زیرپوشه/app/x.html → /زیرپوشه/ */
  var ROOT = location.pathname.replace(/\/app\/[^/]*$/, "/");
  var ENDPOINT = VIA_WORKER ? WORKER : LOCAL ? DIRECT : ROOT + "api/llm";
  var MODEL = "openai/gpt-oss-120b";
  /* تنظیماتِ مدل از پنلِ مدیریت (POST /api/ai-config): مدل، نشانیِ ورکر و توکنِ
     ورکر. تا رسیدنِ پاسخ، مقادیرِ ai-config.js و مدلِ پیش‌فرض به کار می‌روند. */
  function syncModelSelect() {
    if (!el || !el.model || !MODEL) return;
    var sel = el.model, found = false, i;
    for (i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === MODEL) { found = true; break; }
    }
    if (found) {
      sel.value = MODEL;
    } else {
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      var o = document.createElement("option");
      o.value = MODEL;
      o.textContent = MODEL;
      o.selected = true;
      sel.appendChild(o);
    }
  }
  function applyAiConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return false;
    var changed = false;
    if (typeof cfg.model === "string" && cfg.model.trim() && cfg.model.trim() !== MODEL) {
      MODEL = cfg.model.trim();
      changed = true;
    }
    if (typeof cfg.worker === "string") {
      WORKER = cfg.worker.trim();
      WORKER_TOKEN = String(cfg.token || "").trim();
      VIA_WORKER = !!WORKER;
      NO_DIRECT = LOCAL && !VIA_WORKER;
      ENDPOINT = VIA_WORKER ? WORKER : LOCAL ? DIRECT : ROOT + "api/llm";
      changed = true;
    }
    if (changed) syncModelSelect();
    return changed;
  }
  var AI_CFG_READY = (function () {
    if (LOCAL) return Promise.resolve(false);
    return fetch(ROOT + "api/ai-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return !!(j && j.ok && applyAiConfig(j)); })
      .catch(function () { return false; });
  })();

  /* کلیدِ پیش‌فرضِ نسخهٔ محلی (file://). روی سرور استفاده نمی‌شود. */
  var DEFAULT_KEY = "";

  var KEY_STORE = "kheradyar.groq.key";
  var DRAFT_STORE = "kheradyar.darsnameh.draft";

  /* سقفِ متنِ جزوه که به مدل می‌رود. مدل پنجرهٔ بزرگی دارد، ولی
     فرستادنِ کلِ یک کتاب هم گران است هم کند؛ و سرویسِ مدل روی بدنهٔ درخواست سقف
     دارد (۴۱۳). پس دو بودجهٔ جدا داریم و اگر باز هم ۴۱۳ خورد، خودکار کم می‌شود. */
  var RAW_LIMIT = 16000; /* پیش‌فرضِ برش وقتی بودجهٔ صریحی داده نشود */
  var ASK_1 = 10000; /* بودجهٔ مرحلهٔ ۱: تحلیلِ کلِ جزوه */
  var ASK_2 = 4200; /* بودجهٔ هر جلسه در مرحلهٔ ۲: فقط تکهٔ مربوط به همان جلسه */
  var ASK_FLOOR = 2200; /* کمتر از این، تحلیل بی‌معنا می‌شود */

  var $ = function (id) {
    return document.getElementById(id);
  };

  /* ---------------------------------------------------------------- کمکی‌ها */

  function toFa(n) {
    return String(n).replace(/\d/g, function (d) {
      return "۰۱۲۳۴۵۶۷۸۹"[+d];
    });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function abortError() {
    var e = new Error("aborted");
    e.name = "AbortError";
    return e;
  }

  /* خوابِ قابلِ توقف: اگر کاربر «توقف» را بزند، انتظار هم می‌شکند */
  function sleep(ms, ctl) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(resolve, ms);
      if (!ctl || !ctl.signal) return;
      if (ctl.signal.aborted) {
        clearTimeout(t);
        reject(abortError());
        return;
      }
      ctl.signal.addEventListener(
        "abort",
        function () {
          clearTimeout(t);
          reject(abortError());
        },
        { once: true }
      );
    });
  }

  /* -------------------------------------------------------- مارک‌داون → HTML
     فقط همان چیزی که مدل واقعاً تولید می‌کند: تیتر، بولت، جدول، نقل‌قول،
     کدِ سطری و بلوکی، خطِ جداکننده. نه بیشتر — و همه‌چیز اول escape می‌شود. */

  /* --------------------------------------------------------------- ریاضی */

  /* مدل فرمول را به LaTeX می‌نویسد و در متنِ راست‌به‌چپ، رشتهٔ چپ‌به‌راستِ
     فرمول به‌هم می‌ریزد («1.6-×10}^19-(\{»). دو کار لازم است: تبدیلِ LaTeX به
     ریاضیِ یونیکدِ خوانا، و جدا کردنِ جهتش از پاراگراف با `dir="ltr"` +
     `unicode-bidi: isolate`. */

  var SUP = {
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
    n: "ⁿ", i: "ⁱ", x: "ˣ", y: "ʸ", a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", k: "ᵏ",
    m: "ᵐ", o: "ᵒ", p: "ᵖ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", z: "ᶻ"
  };

  var SUB = {
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
    a: "ₐ", e: "ₑ", i: "ᵢ", o: "ₒ", x: "ₓ", n: "ₙ", k: "ₖ", p: "ₚ", s: "ₛ", t: "ₜ",
    m: "ₘ", l: "ₗ", r: "ᵣ", u: "ᵤ", v: "ᵥ", j: "ⱼ"
  };

  var GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
    pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ",
    psi: "ψ", omega: "ω", Delta: "Δ", Omega: "Ω", Sigma: "Σ", Pi: "Π",
    Theta: "Θ", Lambda: "Λ", Phi: "Φ", Psi: "Ψ", Gamma: "Γ"
  };

  var TEX_SYM = {
    times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", approx: "≈", neq: "≠",
    ne: "≠", leq: "≤", le: "≤", geq: "≥", ge: "≥", ll: "≪", gg: "≫",
    equiv: "≡", sim: "∼", simeq: "≃", to: "→", rightarrow: "→", leftarrow: "←",
    Rightarrow: "⇒", Leftarrow: "⇐", leftrightarrow: "↔", infty: "∞",
    partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫", oint: "∮",
    angle: "∠", perp: "⊥", parallel: "∥", circ: "∘", degree: "°",
    ldots: "…", cdots: "⋯", dots: "…", therefore: "∴", because: "∵",
    in: "∈", notin: "∉", subset: "⊂", supset: "⊃", cup: "∪", cap: "∩",
    emptyset: "∅", forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨"
  };

  function scriptRun(txt, map) {
    var out = "";
    for (var i = 0; i < txt.length; i++) {
      var c = txt.charAt(i);
      if (map[c] === undefined) return null;
      out += map[c];
    }
    return out;
  }

  /* LaTeX → متنِ یونیکد. هدف «خوانا بودن» است نه بازسازیِ دقیقِ صفحه‌آرایی. */
  function texToUnicode(src) {
    var s = String(src || "");

    s = s.replace(/\\\\/g, " ¶ "); /* \\ یعنی شکستنِ خط */

    /* توان و اندیس اول: آکولادِ خودشان را برمی‌دارند، پس \frac با صورتِ
       توان‌دار (مثلِ \frac{(1.6\times10^{-19})^2}{...}) هم جا می‌شود. */
    for (var sp = 0; sp < 2; sp++) {
      s = s.replace(/\^\{([^{}]*)\}/g, function (_, a) {
        var u = scriptRun(a, SUP);
        return u === null ? "^(" + a + ")" : u;
      });
      s = s.replace(/_\{([^{}]*)\}/g, function (_, a) {
        var u = scriptRun(a, SUB);
        return u === null ? "_(" + a + ")" : u;
      });
    }

    for (var pass = 0; pass < 3; pass++) {
      s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (_, a, b) {
        var k = a.trim() + "/" + b.trim();
        var half = { "1/2": "½", "1/3": "⅓", "2/3": "⅔", "1/4": "¼", "3/4": "¾", "1/5": "⅕" };
        return half[k] || "(" + a.trim() + ")/(" + b.trim() + ")";
      });
      s = s.replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, function (_, n, a) {
        return "√[" + n + "](" + a.trim() + ")";
      });
      s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, function (_, a) {
        return "√(" + a.trim() + ")";
      });
      s = s.replace(/\\sqrt\s*(\w)/g, "√$1");
    }

    /* توانِ بدونِ آکولاد، بعد از \frac تا با \frac قاطی نشود */
    s = s.replace(/\^(-?\w)/g, function (_, c) {
      var u = scriptRun(c, SUP);
      return u === null ? "^" + c : u;
    });
    s = s.replace(/_(\w)/g, function (_, c) {
      var u = scriptRun(c, SUB);
      return u === null ? "_" + c : u;
    });

    /* محیط‌های چندانتخابی (\begin{align} ... \end{align}) را بردار و
       & را فاصله کن؛ وگرنه «begin align» به‌صورتِ متن چاپ می‌شود. */
    s = s.replace(/\\begin\s*\{[^}]*\}|\\end\s*\{[^}]*\}/g, " ");
    s = s.replace(/&(?![a-zA-Z]+;|#\d+;)/g, " ");

    /* فاصله‌های دستوری و اندازه‌ها، پیش از نام‌های چندحرفی */
    s = s.replace(/\\(quad|qquad)\b/g, "  ");
    s = s.replace(/\\[,;: ]/g, " ");
    s = s.replace(/\\!/g, "");
    s = s.replace(/\\(left|right|big|Big|bigg|Bigg)\s*/g, "");

    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|textrm)\s*\{([^{}]*)\}/g, "$1");

    s = s.replace(/\\([a-zA-Z]+)/g, function (m, name) {
      if (TEX_SYM[name] !== undefined) return TEX_SYM[name];
      if (GREEK[name] !== undefined) return GREEK[name];
      return name;
    });

    s = s.replace(/\\\{/g, "{").replace(/\\\}/g, "}");
    s = s.replace(/\\%/g, "%").replace(/\\_/g, "_").replace(/\\&/g, "&").replace(/\\#/g, "#");
    s = s.replace(/[{}]/g, "");
    s = s.replace(/ ¶ /g, " ؛ ");
    s = s.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
    s = s.replace(/\s{2,}/g, " ");

    return s.trim();
  }

  function mathHtml(tex, block) {
    var t = texToUnicode(tex);
    if (!t) return "";
    return (
      '<span class="dn-math' + (block ? " dn-math--block" : "") + '" dir="ltr">' +
      t +
      "</span>"
    );
  }

  function inline(s) {
    /* اول امن‌سازی، بعد مارک‌داون — وگرنه «a < b» ساختار را می‌شکند */
    s = escapeHtml(s);

    /* ریاضی، پیش از کد و بولد تا دلِ فرمول دست‌نخورده بماند */
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, function (_, t) {
      return mathHtml(t, true);
    });
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, function (_, t) {
      return mathHtml(t, false);
    });
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, function (_, t) {
      return mathHtml(t, true);
    });
    s = s.replace(/\$([^$\n]+?)\$/g, function (_, t) {
      return mathHtml(t, false);
    });

    s = s.replace(/`([^`]+)`/g, function (_, c) {
      return "<code>" + c + "</code>";
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(«])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, t, u) {
      if (!/^(https?:|#|\/)/i.test(u)) return t;
      return '<a href="' + u + '" target="_blank" rel="noopener">' + t + "</a>";
    });
    return s;
  }

  /* ارقامِ فارسی هم باید نشانگرِ فهرست شناخته شوند، وگرنه «۱.» متنِ ساده
     می‌شود و شماره‌گذاری در پاراگراف گم می‌شود */
  var LIST_RE = /^(\s*)([-*+]|[0-9\u06F0-\u06F9\u0660-\u0669]+[.)])\s+(.*)$/;

  function listHtml(items) {
    var html = "";
    var stack = [];

    function open(it) {
      var tag = it.ordered ? "ol" : "ul";
      html += "<" + tag + ">";
      stack.push({ indent: it.indent, tag: tag });
      html += "<li>" + inline(it.text);
    }

    items.forEach(function (it) {
      while (stack.length && it.indent < stack[stack.length - 1].indent) {
        html += "</li></" + stack.pop().tag + ">";
        if (stack.length) html += "</li>";
      }
      if (!stack.length || it.indent > stack[stack.length - 1].indent) {
        open(it);
      } else {
        html += "</li><li>" + inline(it.text);
      }
    });

    while (stack.length) {
      html += "</li></" + stack.pop().tag + ">";
      if (stack.length) html += "</li>";
    }
    return html;
  }

  function render(src) {
    var lines = String(src || "").replace(/\r\n?/g, "\n").split("\n");
    var out = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      /* بلوکِ کد */
      var fence = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
      if (fence) {
        var mark = fence[1].charAt(0);
        var body = [];
        i++;
        while (i < lines.length && !new RegExp("^\\s*" + mark + "{3,}\\s*$").test(lines[i])) {
          body.push(lines[i]);
          i++;
        }
        i++;
        out.push(
          '<pre><code class="lang-' +
            escapeHtml(fence[2] || "text") +
            '">' +
            escapeHtml(body.join("\n")) +
            "</code></pre>"
        );
        continue;
      }

      /* خطِ خالی */
      if (!line.trim()) {
        i++;
        continue;
      }

      /* تیتر */
      var h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        var lv = Math.min(6, h[1].length);
        out.push("<h" + lv + ">" + inline(h[2].replace(/\s+#+\s*$/, "")) + "</h" + lv + ">");
        i++;
        continue;
      }

      /* خطِ جداکننده */
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push("<hr>");
        i++;
        continue;
      }

      /* جدول */
      if (line.indexOf("|") >= 0 && i + 1 < lines.length && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1])) {
        var cells = function (row) {
          return row
            .replace(/^\s*\|/, "")
            .replace(/\|\s*$/, "")
            .split("|")
            .map(function (c) {
              return c.trim();
            });
        };
        var head = cells(line);
        i += 2;
        var body2 = [];
        while (i < lines.length && lines[i].indexOf("|") >= 0 && lines[i].trim()) {
          body2.push(cells(lines[i]));
          i++;
        }
        var t = "<table><thead><tr>";
        head.forEach(function (c) {
          t += "<th>" + inline(c) + "</th>";
        });
        t += "</tr></thead><tbody>";
        body2.forEach(function (r) {
          t += "<tr>";
          for (var c = 0; c < head.length; c++) t += "<td>" + inline(r[c] || "") + "</td>";
          t += "</tr>";
        });
        out.push(t + "</tbody></table>");
        continue;
      }

      /* نقل‌قول */
      if (/^\s*>\s?/.test(line)) {
        var q = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          q.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        out.push("<blockquote>" + render(q.join("\n")) + "</blockquote>");
        continue;
      }

      /* فهرست */
      if (LIST_RE.test(line)) {
        var items = [];
        while (i < lines.length) {
          var m = LIST_RE.exec(lines[i]);
          if (m) {
            items.push({
              indent: m[1].replace(/\t/g, "  ").length,
              ordered: /[0-9\u06F0-\u06F9\u0660-\u0669]/.test(m[2]),
              text: m[3]
            });
            i++;
          } else if (lines[i].trim() && !/^\s*(#{1,6}\s|>|```)/.test(lines[i]) && items.length) {
            /* ادامهٔ بولتِ قبلی */
            items[items.length - 1].text += " " + lines[i].trim();
            i++;
          } else {
            break;
          }
        }
        out.push(listHtml(items));
        continue;
      }

      /* پاراگراف */
      var para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*(#{1,6}\s|>|```|~~~)/.test(lines[i]) &&
        !LIST_RE.test(lines[i]) &&
        !(lines[i].indexOf("|") >= 0 && i + 1 < lines.length && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1]))
      ) {
        para.push(lines[i].trim());
        i++;
      }
      if (para.length) out.push("<p>" + inline(para.join(" ")) + "</p>");
    }

    return out.join("\n");
  }

  function paint(el, md, streaming) {
    el.innerHTML = render(md);
    if (!streaming) return;
    var last = el.lastElementChild;
    if (last && /^(P|LI|H[1-6]|BLOCKQUOTE)$/.test(last.tagName)) {
      last.insertAdjacentHTML("beforeend", '<span class="dn-caret" aria-hidden="true"></span>');
    }
  }

  /* ------------------------------------------------------------------ حالت */

  var state = {
    analysis: "",
    docMd: "",
    sessMd: {}, /* مارک‌داونِ هر جلسه، کلید = شمارهٔ جلسه */
    plan: null,
    sessions: [],
    running: 0, /* ۰ هیچ، ۱ مرحلهٔ اول، ۲ مرحلهٔ دوم */
    aborter: null,
    stale: false
  };

  var el = {};
  var timers = {};

  function throttle(key, fn, wait) {
    if (timers[key]) return;
    timers[key] = setTimeout(function () {
      timers[key] = 0;
      fn();
    }, wait || 140);
  }

  /* ------------------------------------------------------------- وضعیتِ UI */

  function setStatus(text, kind) {
    el.status.textContent = text || "";
    el.status.className = "dn-status" + (kind ? " is-" + kind : "");
  }

  function setToolbar(text, kind) {
    el.state.textContent = text;
    el.dot.className = "dn-dot" + (kind ? " is-" + kind : "");
  }

  function busy(stage) {
    state.running = stage;
    var on = stage > 0;
    el.run1.classList.toggle("is-running", stage === 1);
    el.run2.classList.toggle("is-running", stage === 2);
    el.run1.querySelector(".dn-run__label").textContent = stage === 1 ? "در حال بررسی…" : "بررسی جزوه";
    el.run2.querySelector(".dn-run__label").textContent = stage === 2 ? "در حال نوشتن…" : "ساخت درس‌نامه";
    el.stop.hidden = !on;
    el.raw.disabled = on;
    el.run2.disabled = on || !state.analysis;
    el.fold1.disabled = on;
    [el.subject, el.grade, el.exam, el.sessions, el.level].forEach(function (f) {
      f.disabled = on;
    });
  }

  function step(n, mode) {
    Array.prototype.forEach.call(el.steps.children, function (li) {
      var idx = +li.getAttribute("data-step");
      li.classList.toggle("is-active", mode === "active" && idx === n);
      if (mode === "done") li.classList.toggle("is-done", idx <= n);
      if (mode === "active") {
        if (idx < n) li.classList.add("is-done");
      }
    });
  }

  function refreshOutputs() {
    var hasA = !!state.analysis.trim();
    var hasD = !!state.docMd.trim();
    el.empty.hidden = hasA || hasD;
    el.stage1.hidden = !hasA;
    el.stage2.hidden = !hasD;
    el.copy.disabled = !hasD;
    el.md.disabled = !hasD;
    el.print.disabled = !hasD;
  }

  /* --------------------------------------------------------------- درخواست */

  function key() {
    if (VIA_WORKER || !LOCAL) return "";
    try {
      return (localStorage.getItem(KEY_STORE) || DEFAULT_KEY || "").trim();
    } catch (e) {
      return (DEFAULT_KEY || "").trim();
    }
  }

  function requestBody(messages) {
    var body = {
      model: MODEL || (el.model && el.model.value),
      messages: messages,
      temperature: 1,
      top_p: 1,
      max_completion_tokens: Math.max(512, Math.min(16384, +el.tokens.value || 4096)),
      stream: true,
      stop: null
    };
    return body;
  }

  function describeError(status, payload) {
    var detail = "";
    if (payload) {
      if (payload.error && payload.error.message) detail = payload.error.message;
      else if (typeof payload === "string") detail = payload;
    }
    detail = String(detail).replace(/\s+/g, " ").trim().slice(0, 240);
    var tail = detail ? " — " + detail : "";

    if (status === 401)
      return (VIA_WORKER
        ? "درخواست پذیرفته نشد (۴۰۱). اگر روی ورکر KY_TOKEN گذاشته‌ای، همان را در ai-config.js بگذار؛ وگرنه کلیدِ مدل روی ورکر را بررسی کن."
        : LOCAL
          ? "درخواست پذیرفته نشد (۴۰۱)."
          : "کلیدِ سرویسِ مدل پذیرفته نشد (۴۰۱). به مدیرِ سایت خبر بده.") + tail;
    if (status === 402)
      return "اعتبارِ سرویسِ مدل تمام شده (۴۰۲)." + (detail ? " " + detail : " کلید یا حسابِ سرویس‌دهنده را بررسی کن.");
    if (status === 403) {
      if (VIA_WORKER)
        return "دسترسی بسته است (۴۰۳). یا مبدأِ سایت در ALLOWED_ORIGINS ورکر نیست، یا توکن اشتباه است، یا مدل برای این کلید باز نیست." + tail;
      var base = LOCAL
        ? "دسترسی به این مدل بسته است (۴۰۳). مدل دیگری را از تنظیمات انتخاب کن."
        : "دسترسی به این مدل بسته است (۴۰۳) یا دروازه بسته است. مدل دیگری را از تنظیمات انتخاب کن.";
      if (/forbidden/i.test(detail))
        base += " سرویس‌دهندهٔ مدل درخواستِ این هاست را رد می‌کند؛ در پنلِ مدیریت نشانی/کلید یا پروکسیِ دیگری بگذار، یا نشانیِ ورکر را در ai-config.js تنظیم کن.";
      return base + tail;
    }
    if (status === 404) return "مدل پیدا نشد (۴۰۴). نامِ مدل در تنظیمات را عوض کن." + tail;
    if (status === 413)
      return "حجمِ درخواست از سقفِ سرویسِ مدل بیشتر است (۴۱۳) و حتی با کوتاه‌کردن هم جا نشد. متنِ جزوه را کمی کوتاه‌تر کن." + tail;
    if (status === 429) {
      if (/capacity|concurrency/i.test(detail))
        return "مدلِ انتخاب‌شده الان پُر است (۴۲۹). چند لحظه صبر کن و دوباره بزن؛ اگر ادامه داشت کمی بعد امتحان کن یا کلیدِ سرویسِ مدل را بررسی کن." + tail;
      return "سهمیهٔ لحظه‌ای پر شد (۴۲۹). چند لحظه صبر کن و دوباره بزن." + tail;
    }
    if (status >= 500) return "سرورِ مدل پاسخ نداد (" + status + "). کمی بعد دوباره امتحان کن." + tail;
    return "خطای " + status + (detail ? " — " + detail : "");
  }

  /* یک درخواستِ استریمی؛ onDelta با هر تکه صدا زده می‌شود.
     تلاشِ دوباره فقط وقتی که هنوز هیچ متنی نرسیده باشد. */
  /* ۴۲۹ = سهمیهٔ لحظه‌ای. چند ثانیه صبرِ کوتاه فایده ندارد؛ پله‌ها باید
     از پنجرهٔ دقیقه‌ایِ سرویسِ مدل رد شوند. */
  var RATE_TRIES = 4;
  var RATE_WAITS = [6000, 18000, 35000, 55000];

  function stream(messages, onDelta, onReason, onWait) {
    return AI_CFG_READY.then(function () { return streamNow(messages, onDelta, onReason, onWait); });
  }

  function streamNow(messages, onDelta, onReason, onWait) {
    if (NO_DIRECT) {
      return Promise.reject(
        new Error("اجرای مستقیم از file:// پشتیبانی نمی‌شود؛ سایت را از روی سرور باز کن یا نشانیِ ورکر را در ai-config.js بگذار. با «نمونه» می‌توانی قالب را ببینی.")
      );
    }
    var attempt = 0;

    function once() {
      var controller = new AbortController();
      state.aborter = controller;
      var got = false;

      var headers = { "Content-Type": "application/json" };
      if (VIA_WORKER) {
        if (WORKER_TOKEN) headers["X-Ky-Token"] = WORKER_TOKEN;
      } else if (LOCAL) {
        headers.Authorization = "Bearer " + key();
      }

      return fetch(ENDPOINT, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(requestBody(messages)),
        signal: controller.signal
      })
        .then(function (res) {
          if (!res.ok) {
            return res
              .text()
              .then(function (txt) {
                var payload = null;
                try {
                  payload = JSON.parse(txt);
                } catch (e) {
                  payload = txt;
                }
                var err = new Error(describeError(res.status, payload));
                err.status = res.status;
                /* سرویسِ مدل برای ۴۲۹ معمولاً می‌گوید چند ثانیه صبر کنیم */
                var ra = res.headers && res.headers.get ? res.headers.get("retry-after") : null;
                if (ra) {
                  var secs = parseFloat(ra);
                  if (!isNaN(secs)) err.retryAfter = Math.min(90000, Math.max(0, secs * 1000));
                }
                err.retryable = (res.status === 429 || res.status >= 500) && !got;
                throw err;
              })
              .catch(function (e) {
                if (e instanceof Error && e.status) throw e;
                throw new Error(describeError(res.status, null));
              });
          }
          if (!res.body || !res.body.getReader) {
            return res.text().then(function (txt) {
              /* پاسخِ غیرِ استریمی (خیلی کم پیش می‌آید) */
              try {
                var j = JSON.parse(txt);
                var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
                if (c) {
                  got = true;
                  onDelta(c);
                }
              } catch (e) {
                /* بی‌صدا */
              }
            });
          }

          var reader = res.body.getReader();
          var dec = new TextDecoder("utf-8");
          var buf = "";

          function pump() {
            return reader.read().then(function (r) {
              if (r.done) return;
              buf += dec.decode(r.value, { stream: true });

              var cut;
              while ((cut = buf.indexOf("\n")) >= 0) {
                var line = buf.slice(0, cut).trim();
                buf = buf.slice(cut + 1);
                if (line.indexOf("data:") !== 0) continue;
                var payload = line.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                var json;
                try {
                  json = JSON.parse(payload);
                } catch (e) {
                  continue;
                }
                var delta = json.choices && json.choices[0] && json.choices[0].delta;
                if (!delta) continue;
                if (delta.content) {
                  got = true;
                  onDelta(delta.content);
                } else if (delta.reasoning && onReason) {
                  onReason(delta.reasoning);
                }
              }
              return pump();
            });
          }

          return pump();
        })
        .catch(function (err) {
          if (err && err.name === "AbortError") throw err;

          var rate = err && err.status === 429;
          var net = err && err.name === "TypeError";
          var max = rate ? RATE_TRIES : 2;

          if ((err.retryable || net) && attempt < max) {
            attempt++;
            /* ۴۲۹ سهمیه‌ای است نه خرابیِ گذرا: باید واقعاً صبر کرد. اگر
               سرور Retry-After داده باشد همان را می‌گیریم، وگرنه پله‌پله. */
            var wait = rate
              ? Math.max(err.retryAfter || 0, RATE_WAITS[Math.min(attempt - 1, RATE_WAITS.length - 1)])
              : attempt === 1
                ? 1400
                : 3200;
            var ctl = new AbortController();
            state.aborter = ctl;
            if (onWait) onWait(wait, attempt, max);
            return sleep(wait, ctl).then(once);
          }
          if (net) {
            throw new Error(
              VIA_WORKER
                ? "به ورکر نرسیدیم. یا اتصال قطع است، یا نشانیِ ورکر در ai-config.js اشتباه است، یا شبکه/افزونه‌ای درخواستِ مرورگر را می‌بندد (CORS). با «نمونه» می‌توانی قالب را ببینی."
                : LOCAL
                  ? "حالتِ مستقیم (file://) پشتیبانی نمی‌شود؛ از سرور یا ورکر استفاده کن. با «نمونه» می‌توانی قالب را ببینی."
                  : "به سرور نرسیدیم. یا اتصال قطع است یا سرور خاموش است. با «نمونه» می‌توانی قالب را ببینی."
            );
          }
          throw err;
        });
    }

    return once();
  }

  /* ----------------------------------------------------------------- پرامپت */

  /* ------------------------------------------------------- پایه و مقطع */

  /* هر پایه در یک «مقطع» می‌نشیند و مقطع تعیین می‌کند لحن، عمق، طولِ جلسه و
     جنسِ مثال چه باشد. یک پرامپتِ واحد برای اولِ دبستان تا دوازدهم یعنی
     خروجی برای بچّهٔ سومِ دبستان هم مثل جزوهٔ کنکور در می‌آید. */
  var BANDS = [
    {
      key: "دبستان",
      grades: ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم"],
      minutes: 45,
      tone:
        "مخاطب دانش‌آموزِ دبستانی است. جملهٔ کوتاه، واژهٔ روزمره، مثال از خانه، بازی و حیاطِ مدرسه. " +
        "هر جلسه حداکثر سه مفهومِ تازه. فرمول و نمادِ انتزاعی ننویس؛ اگر ناچار شدی، اول با شکل، شمارش یا یک داستانِ کوتاه توضیح بده. " +
        "تمرین‌ها یک‌خطی و بی‌ترفند.",
      length:
        "هر بخش را کوتاه نگه دار: «درس» دو تا سه پاراگرافِ سه‌خطی، «مثال حل‌شده» یک مثالِ ساده، «اشتباه‌های رایج» دو مورد."
    },
    {
      key: "متوسطهٔ اول",
      grades: ["هفتم", "هشتم", "نهم"],
      minutes: 60,
      tone:
        "مخاطب دانش‌آموزِ متوسطهٔ اول است. تعریفِ دقیق بده، ولی از فرمولِ سنگین و استدلالِ چندمرحله‌ای پرهیز کن؛ " +
        "هر مفهوم را با یک مثالِ ملموس شروع کن و بعد نامِ علمی‌اش را بگو.",
      length: "«درس» سه تا چهار پاراگراف، «مثال حل‌شده» دو گام، «اشتباه‌های رایج» سه مورد."
    },
    {
      key: "متوسطهٔ دوم",
      grades: ["دهم", "یازدهم", "دوازدهم"],
      minutes: 90,
      tone:
        "مخاطب دانش‌آموزِ متوسطهٔ دوم است و هدفش آزمونِ پایان‌ترم یا کنکور: تعریفِ دقیق، رابطهٔ علت و معلولی، و یک نکتهٔ آزمونی در هر مفهوم.",
      length: ""
    },
    {
      key: "بعد از دیپلم",
      grades: ["دانشگاه", "کنکور"],
      minutes: 90,
      tone:
        "مخاطب دانشجو یا داوطلبِ کنکور است: دقتِ اصطلاحات و عمق مهم است و می‌توانی به مباحثِ پیشرفته‌تر اشاره کنی، ولی همچنان بر پایهٔ جزوه بمان.",
      length: ""
    }
  ];

  function band() {
    var g = (el.grade && el.grade.value ? el.grade.value : "").trim();
    for (var i = 0; i < BANDS.length; i++) {
      if (BANDS[i].grades.indexOf(g) >= 0) return BANDS[i];
    }
    return BANDS[2];
  }

  /* مقطع را زیرِ فیلد نشان بده و گزینه‌های بی‌ربط را برای دبستان ببند
     («کنکور» برای پایهٔ سوم معنایی ندارد). */
  function syncBand() {
    var b = band();
    var node = $("dnBand");
    if (node) {
      node.textContent = b.key + " · " + toFa(b.minutes) + " دقیقه";
    }
    var opts = el.exam.options;
    for (var i = 0; i < opts.length; i++) {
      if (opts[i].textContent.trim() === "کنکور") {
        var off = b.key === "دبستان";
        opts[i].disabled = off;
        opts[i].hidden = off;
        if (off && el.exam.value === "کنکور") el.exam.value = "آزمون پایان‌ترم";
      }
    }
  }

  function facts() {
    return (
      "درس: " +
      (el.subject.value.trim() || "نامشخص") +
      " | پایه: " +
      el.grade.value +
      " | مقطع: " +
      band().key +
      " | هدف: " +
      el.exam.value +
      " | سطح: " +
      el.level.value +
      " | تعداد جلسهٔ هدف: " +
      (el.sessions.value || 6)
    );
  }

  function clip(text, budget) {
    var t = String(text || "").trim();
    var cap = budget || RAW_LIMIT;
    if (t.length <= cap) return t;
    return t.slice(0, cap) + "\n\n…(ادامهٔ جزوه بریده شد)";
  }

  /* تطبیقِ فارسی: نیم‌فاصله و شکل‌های عربیِ حرف‌ها نباید مانعِ پیدا شدن شوند */
  function flat(s) {
    return String(s || "")
      .replace(/\u200c|\u200f|\u200e/g, "")
      .replace(/\u064A/g, "\u06CC")
      .replace(/\u0643/g, "\u06A9")
      .replace(/[\u064B-\u065F\u0670]/g, "");
  }

  /* تکهٔ مربوط به یک جلسه: پاراگراف‌ها را با واژه‌های تیتر و مفهوم‌های جلسه
     می‌سنجیم و از پرامتیازترین‌ها تا پر شدنِ بودجه برمی‌داریم، بعد به ترتیبِ
     اصلی برمی‌گردانیم. فرستادنِ کلِ جزوه برای هر جلسه هم ۴۱۳ می‌آورد هم
     مدل را از موضوعِ همان جلسه دور می‌کند. */
  function pickForSession(text, s, budget) {
    var t = String(text || "").trim();
    var cap = budget || ASK_2;
    if (t.length <= cap) return t;

    var words = []
      .concat([s.title || ""])
      .concat(s.concepts || [])
      .join(" ")
      .split(/[\s،,؛;:.؟!()«»\-–—\/]+/)
      .map(flat)
      .filter(function (w) {
        return w.length >= 3;
      });

    var paras = t.split(/\n{2,}/).filter(function (p) {
      return p.trim();
    });
    if (!paras.length || !words.length) return clip(t, cap);

    var scored = paras.map(function (p, i) {
      var hay = flat(p);
      var score = 0;
      words.forEach(function (w) {
        if (hay.indexOf(w) >= 0) score++;
      });
      return { i: i, p: p, score: score };
    });

    /* پاراگرافِ اول (تیترِ جزوه) همیشه بماند تا زمینه از دست نرود */
    var keep = [scored[0]];
    var used = scored[0].p.length;

    scored
      .slice(1)
      .sort(function (a, b) {
        return b.score - a.score || a.i - b.i;
      })
      .forEach(function (x) {
        if (x.score === 0) return;
        if (used + x.p.length > cap) return;
        keep.push(x);
        used += x.p.length;
      });

    if (keep.length === 1) return clip(t, cap);

    keep.sort(function (a, b) {
      return a.i - b.i;
    });
    return keep
      .map(function (x) {
        return x.p;
      })
      .join("\n\n");
  }

  function system1() {
    return (
      "تو «خردیار» هستی؛ دستیار آموزشی فارسی‌زبانِ دانش‌آموزِ ایرانی (پایهٔ " +
      el.grade.value +
      "، مقطعِ " +
      band().key +
      ").\n" +
      "سطحِ مخاطب: " +
      band().tone +
      "\n" +
      "کارِ این مرحله «تحلیل جزوه» است، نه خلاصه‌کردن. جزوه را مثل معلمی می‌خوانی که می‌خواهد فردا از همین جزوه درس بدهد.\n" +
      "قواعدِ سخت:\n" +
      "۱) فقط بر پایهٔ متنِ جزوه. هر چیزی که در جزوه نیست، «نیست» یا «ناقص» گزارش می‌شود؛ از دانشِ عمومی پر نکن.\n" +
      "۲) فارسیِ روشن، جمله‌های کوتاه. بدونِ مقدمهٔ تعارفی و بدونِ جملهٔ پایانیِ تشریفاتی.\n" +
      "۳) خروجی خالصِ مارک‌داون. کلِ پاسخ را داخل بلوکِ کد نگذار.\n" +
      "۴) هر عبارتِ ریاضی را داخلِ \\( ... \\) بگذار (نه $ و نه $$) و نمادها را با LaTeX بنویس: " +
      "\\times، \\frac{a}{b}، 10^{-19}، \\approx. رقمِ لاتین، نه فارسی.\n" +
      "۵) هیچ عدد، آمار یا نقل‌قولی از خودت نساز."
    );
  }

  function promptStage1(budget) {
    return (
      facts() +
      "\n\nجزوه:\n\"\"\"\n" +
      clip(el.raw.value, budget || ASK_1) +
      "\n\"\"\"\n\n" +
      "خروجی را دقیقاً با این چهار بخش و همین تیترها بنویس:\n\n" +
      "## تصویر کلی\n" +
      "سه تا پنج خط: جزوه چه چیزی را پوشش می‌دهد، چه لحنی دارد، و برای چه سطحی نوشته شده.\n\n" +
      "## نقشهٔ مفهومی\n" +
      "بین ۶ تا ۱۲ بولت. هر بولت یک مفهومِ اصلی و در همان خط، مفهوم‌های وابسته‌اش با فلش:\n" +
      "`مفهوم اصلی → زیرمفهوم، زیرمفهوم`\n" +
      "اگر جزوه رابطهٔ دو مفهوم را نگفته، با «؟» علامت بزن.\n\n" +
      "## شکاف‌ها و ریسک‌ها\n" +
      "بولت‌های کوتاه در سه دسته: **ناقص** (آمده ولی نیمه‌کاره)، **غایب** (لازم است ولی نیست)، **مبهم** (دوپهلو).\n\n" +
      "## طرح جلسه‌ها\n" +
      "یک جدول مارک‌داون با ستون‌های: جلسه | عنوان | مفهوم‌های کلیدی | دقیقه\n" +
      "دقیقاً " +
      (el.sessions.value || 6) +
      " ردیف، به ترتیبِ منطقیِ یادگیری (نه ترتیبِ صفحه‌های جزوه). " +
      "هر جلسه حدودِ " +
      band().minutes +
      " دقیقه (مناسبِ مقطعِ " +
      band().key +
      ").\n" +
      "بعد از جدول، همین جلسه‌ها را در یک بلوکِ ```json ماشین‌خوان تکرار کن:\n" +
      '```json\n{"sessions":[{"n":1,"title":"…","concepts":["…"],"minutes":' +
      band().minutes +
      "}]}\n```"
    );
  }

  function system2() {
    return (
      "تو نویسندهٔ درس‌نامهٔ درسی هستی؛ مخاطبت دانش‌آموزِ پایهٔ " +
      el.grade.value +
      " (مقطعِ " +
      band().key +
      ") است که جزوه‌اش ناقص است و به معلم دسترسی ندارد.\n" +
      "سطحِ مخاطب: " +
      band().tone +
      (band().length ? "\nطول و حجم: " + band().length : "") +
      "\n" +
      "از تحلیل و متنِ جزوه، یک جلسهٔ کاملِ درس‌نامه می‌نویسی که با خواندنِ تنهای آن، درس فهمیده شود.\n" +
      "قواعدِ سخت:\n" +
      "۱) ریشه در جزوه. اگر جایی جزوه ساکت است، یک جملهٔ کوتاه بنویس که «جزوه این را نگفته» و بعد توضیحِ لازم را با برچسبِ «افزودهٔ خردیار» بیاور.\n" +
      "۲) فارسیِ روشن، جمله‌های کوتاه، مخاطب را «تو» صدا بزن. بدونِ تعارف و مقدمه؛ از تیترِ جلسه شروع کن.\n" +
      "۳) مارک‌داونِ تمیز. ## برای جلسه، ### برای بخش‌ها. جدول فقط وقتی که واقعاً کمک کند.\n" +
      "۴) مثال‌ها عددی و ملموس، نه «فرض کن x».\n" +
      "۵) هر عبارتِ ریاضی یا فرمول را داخلِ \\( ... \\) بگذار (نه $ و نه $$) و نمادها را با LaTeX بنویس: " +
      "\\times، \\div، \\frac{a}{b}، 10^{-19}، \\sqrt{2}، \\approx، \\times10^{9}. " +
      "عدد را با رقمِ لاتین بنویس (۱٫۶×۱۰⁻¹⁹ نه؛ 1.6×10⁻¹⁹ بله) و علامتِ منفی را داخلِ همان پرانتزِ فرمول نگه دار.\n" +
      "۶) هرگز از خودت آیه، حدیث، نقل‌قول یا آمار نساز."
    );
  }

  function promptStage2(s, total, budget) {
    return (
      facts() +
      "\nاین جلسهٔ " +
      s.n +
      " از " +
      total +
      " است: «" +
      s.title +
      "»\n" +
      "مفهوم‌های این جلسه: " +
      (s.concepts && s.concepts.length ? s.concepts.join("، ") : "از عنوان و تحلیل پیدا کن") +
      "\n\nتحلیلِ کلیِ جزوه (برای هماهنگیِ لحن و عمق):\n\"\"\"\n" +
      state.analysis.slice(0, 2400) +
      "\n\"\"\"\n\nمتنِ جزوه (تکهٔ مربوط به همین جلسه):\n\"\"\"\n" +
      pickForSession(el.raw.value, s, budget || ASK_2) +
      "\n\"\"\"\n\n" +
      "خروجی را با همین ساختار و همین تیترها بنویس:\n\n" +
      "## جلسهٔ " +
      s.n +
      " — " +
      s.title +
      "\n\n> در یک جمله: این جلسه چه چیزی را حل می‌کند.\n\n" +
      "### اهداف یادگیری\n۳ تا ۵ بولت، هر کدام با فعلِ رفتاری («توضیح بده»، «تشخیص بده»، «محاسبه کن»).\n\n" +
      "### پیش‌نیاز\nیک تا سه بولت. اگر پیش‌نیازی در جزوه نیست، همان‌جا بنویس.\n\n" +
      "### درس\nشرحِ پیوسته با زیرتیترهای `####`. هر مفهوم: اول یک مثالِ ملموس، بعد تعریف، بعد یک نکتهٔ آزمونی.\n\n" +
      "### مثال حل‌شده\nیک مثالِ کامل و گام‌به‌گام با عدد یا موردِ واقعی. هر گام یک بولت با دلیلِ «چرا».\n\n" +
      "### اشتباه‌های رایج\n۲ تا ۴ بولت: اشتباه ← چرا رخ می‌دهد ← چطور جلویش را بگیریم.\n\n" +
      "### تمرین\nسه تمرین با شماره: یکی آسان، یکی متوسط، یکی چالشی. صورتِ سؤال را بنویس، جواب را نده.\n\n" +
      "### پاسخ‌ها\nپاسخِ همان سه تمرین، هر کدام دو تا سه خط با اشاره به گامِ کلیدی.\n\n" +
      "### خلاصهٔ جلسه\nسه بولتِ کوتاه، به‌علاوهٔ سه فلش‌کارت به شکل «پرسش ← پاسخ»."
    );
  }

  /* ------------------------------------------------------------ استخراجِ طرح */

  function parsePlan(text) {
    var raw = null;

    var fence = /```json\s*([\s\S]*?)```/i.exec(text);
    if (fence) raw = fence[1];
    if (!raw) {
      var any = /```[a-z]*\s*(\{[\s\S]*?"sessions"[\s\S]*?\})\s*```/i.exec(text);
      if (any) raw = any[1];
    }
    if (!raw) {
      var brace = text.indexOf('{"sessions"');
      if (brace < 0) brace = text.indexOf('{ "sessions"');
      if (brace >= 0) {
        var depth = 0;
        for (var i = brace; i < text.length; i++) {
          if (text[i] === "{") depth++;
          else if (text[i] === "}") {
            depth--;
            if (!depth) {
              raw = text.slice(brace, i + 1);
              break;
            }
          }
        }
      }
    }

    var list = null;
    if (raw) {
      try {
        var obj = JSON.parse(raw.trim());
        if (obj && Array.isArray(obj.sessions)) list = obj.sessions;
      } catch (e) {
        list = null;
      }
    }

    /* اگر JSON خراب بود، از خودِ جدول بخوان */
    if (!list) list = tablePlan(text);

    if (!list || !list.length) return null;

    return list
      .slice(0, 12)
      .map(function (s, idx) {
        return {
          n: +s.n || idx + 1,
          title: String(s.title || "جلسهٔ " + toFa(idx + 1)).trim(),
          concepts: Array.isArray(s.concepts)
            ? s.concepts.map(String).slice(0, 8)
            : String(s.concepts || "")
                .split(/[،,]/)
                .map(function (c) {
                  return c.trim();
                })
                .filter(Boolean)
                .slice(0, 8),
          minutes: +s.minutes || band().minutes
        };
      })
      .sort(function (a, b) {
        return a.n - b.n;
      });
  }

  function tablePlan(text) {
    var at = text.search(/##\s*طرحِ?\s*جلسه/);
    if (at < 0) return null;
    var chunk = text.slice(at).split("\n");
    var rows = [];
    for (var i = 0; i < chunk.length; i++) {
      if (chunk[i].indexOf("|") < 0) {
        if (rows.length && !chunk[i].trim()) break;
        continue;
      }
      if (/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(chunk[i])) continue;
      var cells = chunk[i]
        .replace(/^\s*\|/, "")
        .replace(/\|\s*$/, "")
        .split("|")
        .map(function (c) {
          return c.trim().replace(/\*\*/g, "");
        });
      if (!cells.length) continue;
      if (/^جلسه$/.test(cells[0])) continue;
      rows.push({
        n: +String(cells[0]).replace(/[^\d۰-۹]/g, "").replace(/[۰-۹]/g, function (d) {
          return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
        }) || rows.length + 1,
        title: cells[1] || "",
        concepts: (cells[2] || "").split(/[،,]/),
        minutes: +String(cells[3] || "").replace(/[^\d]/g, "") || band().minutes
      });
    }
    return rows.length ? rows : null;
  }

  function fallbackPlan() {
    var n = Math.max(2, Math.min(12, +el.sessions.value || 6));
    var list = [];
    for (var i = 1; i <= n; i++) {
      list.push({ n: i, title: "بخش " + toFa(i) + " جزوه", concepts: [], minutes: band().minutes });
    }
    return list;
  }

  /* ------------------------------------------------------------------ مرحله ۱ */

  function runStage1() {
    if (state.running) return;

    var raw = el.raw.value.trim();
    if (raw.length < 120) {
      setStatus("متنِ جزوه خیلی کوتاه است — دست‌کم چند خط لازم است.", "error");
      el.raw.focus();
      return;
    }
    /* روی سرور کلید در خودِ سرور است و این‌جا چیزی برای بررسی نیست. */

    state.analysis = "";
    state.docMd = "";
    state.sessions = [];
    state.plan = null;
    el.doc.innerHTML = "";
    el.progress.textContent = "";
    refreshOutputs();
    el.stage1.hidden = false;
    el.analysisBody.innerHTML = "";
    el.analysisBody.setAttribute("aria-busy", "true");

    busy(1);
    step(1, "active");
    setToolbar("تحلیل جزوه…", "running");
    setStatus("جزوه را می‌خوانیم…");

    var first = true;
    var budget = ASK_1;

    /* اگر سرویسِ مدل بگوید درخواست بزرگ است (۴۱۳)، خودمان کم می‌کنیم و دوباره
       می‌فرستیم — کاربر نباید دستی متن را کوتاه کند. */
    function attempt() {
      return stream(
        [
          { role: "system", content: system1() },
          { role: "user", content: promptStage1(budget) }
        ],
        function (d) {
          state.analysis += d;
          if (first) {
            first = false;
            setStatus("در حال نوشتنِ تحلیل…");
          }
          throttle("a", function () {
            paint(el.analysisBody, state.analysis, true);
          }, 150);
        },
        function () {
          throttle("r", function () {
            setStatus("در حال استدلال…");
          }, 900);
        },
        function (ms, n, max) {
          setStatus(
            "سهمیهٔ لحظه‌ای پر شد؛ " +
              toFa(Math.round(ms / 1000)) +
              " ثانیه صبر می‌کنیم و دوباره می‌فرستیم (تلاشِ " +
              toFa(n) +
              " از " +
              toFa(max) +
              ")…",
            "wait"
          );
          setToolbar("در انتظارِ سهمیه…", "running");
        }
      ).catch(function (err) {
        if (err && err.status === 413 && budget > ASK_FLOOR) {
          budget = Math.max(ASK_FLOOR, Math.round(budget * 0.55));
          state.analysis = "";
          el.analysisBody.innerHTML = "";
          first = true;
          setStatus("متن برای یک درخواست بزرگ بود؛ " + toFa(budget) + " نویسه فرستادیم و دوباره تلاش می‌کنیم…", "");
          return attempt();
        }
        throw err;
      });
    }

    attempt()
      .then(function () {
        paint(el.analysisBody, state.analysis, false);
        el.analysisBody.removeAttribute("aria-busy");
        state.plan = parsePlan(state.analysis) || fallbackPlan();
        state.stale = false;
        step(1, "done");
        busy(0);
        refreshOutputs();
        setToolbar("تحلیل آماده است", "done");
        setStatus(
          "تحلیل تمام شد — " + toFa(state.plan.length) + " جلسه پیشنهاد شد. حالا «ساخت درس‌نامه» را بزن.",
          "ok"
        );
        el.run2.disabled = false;
        el.run2.focus({ preventScroll: true });
        save();
      })
      .catch(function (err) {
        el.analysisBody.removeAttribute("aria-busy");
        busy(0);
        refreshOutputs();
        if (err && err.name === "AbortError") {
          setToolbar("متوقف شد", "");
          setStatus("متوقف شد. هر چه نوشته شد ماند.", "");
          step(1, "active");
          return;
        }
        setToolbar("خطا", "error");
        setStatus((err && err.message) || "خطای نامشخص.", "error");
        if (state.analysis.trim()) paint(el.analysisBody, state.analysis, false);
        step(1, "active");
      });
  }

  /* ------------------------------------------------------------------ مرحله ۲ */

  function docTitle() {
    var s = el.subject.value.trim();
    return s ? "درس‌نامهٔ " + s : "درس‌نامه";
  }

  function buildCover() {
    var wrap = document.createElement("header");
    wrap.className = "dn-cover";
    var n = state.sessions.length;
    wrap.innerHTML =
      '<span class="dn-cover__kicker">درس‌نامه · خردیار</span>' +
      "<h1>" +
      escapeHtml(docTitle()) +
      "</h1>" +
      '<p class="dn-cover__sub">' +
      escapeHtml(
        "جلسه‌بندیِ " +
          toFa(n) +
          " جلسه‌ای بر پایهٔ جزوهٔ خودت، برای " +
          el.exam.value +
          " — با مثال حل‌شده، اشتباه‌های رایج و تمرین."
      ) +
      "</p>" +
      '<div class="dn-cover__meta">' +
      "<span>پایهٔ " +
      escapeHtml(el.grade.value) +
      "</span><span>سطح " +
      escapeHtml(el.level.value) +
      "</span><span>" +
      toFa(n) +
      " جلسه</span><span>خردیار</span>" +
      "</div>";
    return wrap;
  }

  function buildToc() {
    var box = document.createElement("nav");
    box.className = "dn-toc";
    box.setAttribute("aria-label", "فهرست جلسه‌ها");
    var html = "<h2>فهرست</h2><ol>";
    state.sessions.forEach(function (s) {
      html += "<li>" + escapeHtml(s.title) + "</li>";
    });
    box.innerHTML = html + "</ol>";
    return box;
  }

  function runStage2() {
    if (state.running) return;
    if (!state.analysis.trim()) {
      setStatus("اول «بررسی جزوه» را بزن؛ درس‌نامه از دلِ همان تحلیل نوشته می‌شود.", "error");
      return;
    }

    state.sessions = (state.plan || fallbackPlan()).slice(0, 12);
    state.sessMd = {};
    state.docMd = "";
    el.doc.innerHTML = "";
    el.stage2.hidden = false;
    refreshOutputs();

    el.doc.appendChild(buildCover());
    el.doc.appendChild(buildToc());

    busy(2);
    step(2, "active");
    setToolbar("نوشتنِ درس‌نامه…", "running");

    var total = state.sessions.length;
    var chain = Promise.resolve();

    state.sessions.forEach(function (s, idx) {
      chain = chain.then(function () {
        if (state.running !== 2) return;
        var section = document.createElement("section");
        section.className = "dn-session";
        section.setAttribute("data-n", s.n);
        el.doc.appendChild(section);
        return writeSession(s, idx, total, section);
      });
    });

    chain
      .then(function () {
        if (state.running !== 2) return;
        busy(0);
        refreshOutputs();
        step(2, "done");
        setToolbar("درس‌نامه آماده است", "done");
        setStatus("تمام شد. «چاپ / PDF» سند را در A4 می‌دهد.", "ok");
        el.progress.textContent = toFa(total) + " جلسه";
        state.docMd = composeDoc();
        save();
        el.print.focus({ preventScroll: true });
      })
      .catch(function (err) {
        busy(0);
        refreshOutputs();
        if (err && err.name === "AbortError") {
          setToolbar("متوقف شد", "");
          setStatus("متوقف شد. جلسه‌های نوشته‌شده ماندند.", "");
          return;
        }
        setToolbar("خطا", "error");
        setStatus((err && err.message) || "خطای نامشخص.", "error");
      });
  }

  /* سندِ کامل = جلد + فهرست + جلسه‌هایی که مارک‌داون‌شان داریم. از تکه‌های
     جدا ساخته می‌شود تا تلاشِ دوبارهٔ یک جلسه متنِ قبلی را دوبل نکند. */
  function composeDoc() {
    var parts = [];
    state.sessions.forEach(function (s) {
      if (state.sessMd[s.n]) parts.push(state.sessMd[s.n]);
    });
    return coverMd() + (parts.length ? "\n" + parts.join("\n\n") + "\n" : "");
  }

  /* نوشتنِ یک جلسه؛ خطا را خودش می‌گیرد تا بقیهٔ زنجیره بخوابد */
  function writeSession(s, idx, total, section) {
    var md = "";
    var firstChunk = true;
    var budget = ASK_2;

    el.progress.textContent = "جلسهٔ " + toFa(idx + 1) + " از " + toFa(total);
    setStatus("جلسهٔ " + toFa(idx + 1) + " از " + toFa(total) + " — «" + s.title + "»");

    function attempt() {
      return stream(
        [
          { role: "system", content: system2() },
          { role: "user", content: promptStage2(s, total, budget) }
        ],
        function (d) {
          md += d;
          if (firstChunk) {
            firstChunk = false;
            section.scrollIntoView({ block: "nearest", behavior: "smooth" });
          }
          throttle("s" + s.n, function () {
            paint(section, md, true);
          }, 170);
        },
        null,
        function (ms, n, max) {
          setStatus(
            "جلسهٔ " +
              toFa(idx + 1) +
              " — سهمیهٔ لحظه‌ای پر شد؛ " +
              toFa(Math.round(ms / 1000)) +
              " ثانیه صبر می‌کنیم (تلاشِ " +
              toFa(n) +
              " از " +
              toFa(max) +
              ")…",
            "wait"
          );
          setToolbar("در انتظارِ سهمیه…", "running");
        }
      ).catch(function (err) {
        if (err && err.name === "AbortError") throw err;
        if (err && err.status === 413 && budget > 1500) {
          budget = Math.max(1500, Math.round(budget * 0.55));
          md = "";
          section.innerHTML = "";
          firstChunk = true;
          return attempt();
        }
        throw err;
      });
    }

    return attempt()
      .then(function () {
        paint(section, md, false);
        state.sessMd[s.n] = md.trim();
        state.docMd = composeDoc();
        el.progress.textContent = "جلسهٔ " + toFa(idx + 1) + " از " + toFa(total) + " آماده";
        save();
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") throw err;
        failSession(s, idx, total, section, md, err);
      });
  }

  /* جلسه‌ای که ننوشت: هرچه رسیده بماند، و یک دکمهٔ تلاشِ دوباره بگذار تا
     کاربر مجبور نشود کلِ درس‌نامه را از نو بسازد. */
  function failSession(s, idx, total, section, md, err) {
    if (md.trim()) {
      paint(section, md, false);
      state.sessMd[s.n] = md.trim();
      state.docMd = composeDoc();
    }

    var note = document.createElement("div");
    note.className = "dn-session__fail";

    var p = document.createElement("p");
    p.textContent = "این جلسه نوشته نشد: " + ((err && err.message) || "خطای نامشخص");
    note.appendChild(p);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dn-retry";
    btn.textContent = "تلاشِ دوباره برای همین جلسه";
    btn.addEventListener("click", function () {
      if (state.running) return;
      note.remove();
      section.innerHTML = "";
      busy(2);
      setToolbar("نوشتنِ درس‌نامه…", "running");
      writeSession(s, idx, total, section).then(function () {
        busy(0);
        refreshOutputs();
        step(2, "done");
        setToolbar("درس‌نامه آماده است", "done");
        setStatus("جلسهٔ " + toFa(idx + 1) + " نوشته شد.", "ok");
        el.progress.textContent = toFa(total) + " جلسه";
        save();
      });
    });
    note.appendChild(btn);
    section.appendChild(note);

    el.progress.textContent = "جلسهٔ " + toFa(idx + 1) + " نوشته نشد";
  }

  function coverMd() {
    var n = state.sessions.length;
    return (
      "# " +
      docTitle() +
      "\n\n" +
      "جلسه‌بندیِ " +
      toFa(n) +
      " جلسه‌ای · پایهٔ " +
      el.grade.value +
      " · سطح " +
      el.level.value +
      " · برای " +
      el.exam.value +
      "\n\n## فهرست\n\n" +
      state.sessions
        .map(function (s) {
          return toFa(s.n) + ". " + s.title;
        })
        .join("\n") +
      "\n"
    );
  }

  function stop() {
    if (state.aborter) {
      try {
        state.aborter.abort();
      } catch (e) {
        /* بی‌صدا */
      }
    }
    var stage = state.running;
    state.running = 0;
    busy(0);
    setToolbar("متوقف شد", "");
    setStatus("متوقف شد. هر چه نوشته شد ماند.", "");
    if (stage === 1 && state.analysis.trim()) {
      state.plan = parsePlan(state.analysis) || fallbackPlan();
      el.run2.disabled = false;
      paint(el.analysisBody, state.analysis, false);
      el.analysisBody.removeAttribute("aria-busy");
      refreshOutputs();
    }
    if (stage === 2) {
      refreshOutputs();
      step(2, "active");
    }
  }

  /* ------------------------------------------------------------------ خروجی */

  function download(name, text, type) {
    var blob = new Blob(["\ufeff" + text], { type: type || "text/markdown;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 4000);
  }

  function fileBase() {
    var s = (el.subject.value || "darsnameh").trim().replace(/[\\/:*?"<>|\s]+/g, "-");
    return "darsnameh-" + (s || "khordyar");
  }

  function copyDoc() {
    var text = state.docMd.trim();
    if (!text) return;
    var done = function () {
      setStatus("در کلیپ‌بورد کپی شد.", "ok");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.insetInlineStart = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        done();
      } catch (e) {
        setStatus("کپی نشد؛ از «Markdown» استفاده کن.", "error");
      }
      ta.remove();
    }
  }

  function printDoc() {
    if (!state.docMd.trim()) return;
    /* اطمینان از این‌که سند پیش از چاپ باز و کامل است */
    el.stage2.hidden = false;
    el.stage1.hidden = true;
    var after = function () {
      el.stage1.hidden = false;
      window.removeEventListener("afterprint", after);
    };
    window.addEventListener("afterprint", after);
    setTimeout(function () {
      window.print();
    }, 60);
  }

  /* ------------------------------------------------------------------- ذخیره */

  function save() {
    try {
      var draft = {
        sample: el.raw.value === SAMPLE_NOTE,
        raw: el.raw.value.slice(0, 60000),
        subject: el.subject.value,
        grade: el.grade.value,
        exam: el.exam.value,
        level: el.level.value,
        sessions: el.sessions.value,
        analysis: state.stale ? "" : state.analysis.slice(0, 40000),
        docMd: state.stale ? "" : state.docMd.slice(0, 160000),
        plan: state.plan
      };
      KY.setItem(DRAFT_STORE, JSON.stringify(draft));
    } catch (e) {
      /* حافظهٔ مرورگر پر است — بی‌خیال */
    }
  }

  function restore() {
    var draft;
    try {
      draft = JSON.parse(KY.getItem(DRAFT_STORE) || "null");
    } catch (e) {
      return;
    }
    if (!draft) return;

    if (draft.raw) el.raw.value = draft.raw;
    if (draft.subject) el.subject.value = draft.subject;
    if (draft.grade) el.grade.value = draft.grade;
    if (draft.exam) el.exam.value = draft.exam;
    if (draft.level) el.level.value = draft.level;
    if (draft.sessions) el.sessions.value = draft.sessions;
    countChars();

    if (draft.analysis) {
      state.analysis = draft.analysis;
      paint(el.analysisBody, state.analysis, false);
      state.plan = draft.plan || parsePlan(draft.analysis);
      el.run2.disabled = false;
      step(1, "done");
      setToolbar("تحلیلِ پیشین بازیابی شد", "done");
    }
    if (draft.docMd) {
      state.docMd = draft.docMd;
      /* سند را دوباره از مارک‌داون می‌سازیم تا جلسه‌ها جدا بمانند */
      el.doc.innerHTML = "";
      var parts = draft.docMd.split(/\n(?=## جلسهٔ )/);
      if (parts.length > 1) {
        el.doc.appendChild(buildCover());
        el.doc.appendChild(buildToc());
        state.sessMd = {};
        parts.slice(1).forEach(function (chunk) {
          var sec = document.createElement("section");
          sec.className = "dn-session";
          sec.innerHTML = render(chunk);
          el.doc.appendChild(sec);
          /* تا اگر بعداً یک جلسه را دوباره نوشتیم، composeDoc آن را از دست ندهد */
          var m = /##\s*جلسهٔ\s*([\d۰-۹]+)/.exec(chunk);
          if (m) {
            state.sessMd[
              +m[1].replace(/[۰-۹]/g, function (d) {
                return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
              })
            ] = chunk.trim();
          }
        });
        step(2, "done");
      }
    }
    refreshOutputs();
  }

  function countChars() {
    var n = el.raw.value.trim().length;
    if (!n) {
      el.count.textContent = "۰ نویسه";
      return;
    }
    /* اگر متن از بودجهٔ مرحلهٔ ۱ بیشتر است، همان‌جا بگو — وگرنه کاربر فکر
       می‌کند همهٔ متن تحلیل شده. */
    el.count.textContent =
      n > ASK_1
        ? toFa(n) + " نویسه · " + toFa(ASK_1) + " نویسهٔ اول به مدل می‌رود"
        : toFa(n) + " نویسه";
  }

  /* ------------------------------------------------------------- سیم‌کشیِ UI */

  /* ------------------------------------------------------------ خواندنِ PDF
     pdf.js به‌صورت محلی در assets/vendor است و فقط وقتی لازم شد بار می‌شود.
     فایلِ worker را با تگِ script در همین رشته اجرا می‌کنیم: آن‌گاه pdf.js
     به‌جای Worker واقعی از «کارگرِ هم‌رشته» استفاده می‌کند و روی file:// هم
     کار می‌کند (ساختِ Worker از file:// با خطای امنیتی بسته می‌شود). */

  var PDF_LIB = "assets/vendor/pdf.min.js";
  var PDF_WORKER = "assets/vendor/pdf.worker.min.js";
  var pdfLoading = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = function () {
        resolve();
      };
      s.onerror = function () {
        reject(new Error("فایلِ " + src + " بار نشد."));
      };
      document.head.appendChild(s);
    });
  }

  function ensurePdf() {
    if (window.pdfjsLib && window.pdfjsWorker) return Promise.resolve();
    if (pdfLoading) return pdfLoading;
    pdfLoading = loadScript(PDF_LIB)
      .then(function () {
        return loadScript(PDF_WORKER);
      })
      .then(function () {
        if (!window.pdfjsLib) throw new Error("pdf.js بالا نیامد.");
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      })
      .catch(function (e) {
        pdfLoading = null;
        throw e;
      });
    return pdfLoading;
  }

  /* حرفِ قوی: فارسی/عربی. حرفِ لاتین جدا. هر چیزِ دیگر (فاصله، خط تیره،
     نقطه، رقم) «بی‌طرف» است و جهتش را از همسایهٔ قوی می‌گیرد. */
  var AR_STRONG = /[\u0590-\u05FF\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF]/;
  var LT_STRONG = /[A-Za-z\u00C0-\u024F]/;

  /* پرانتز و گیومه در PDF «چشمی» نوشته می‌شوند: نویسندهٔ PDF شکلِ آینه‌ایِ
     نویسه را می‌گذارد تا در متنِ راست‌به‌چپ درست دیده شود. پس در حالِ
     استخراج باید دوباره آینه شوند، وگرنه «۱)» به «۱(» تبدیل می‌شود. */
  var MIRROR = {
    "(": ")",
    ")": "(",
    "[": "]",
    "]": "[",
    "{": "}",
    "}": "{",
    "\u00AB": "\u00BB",
    "\u00BB": "\u00AB"
  };
  var MIRROR_RE = /[()\[\]{}\u00AB\u00BB]/g;

  function unmirror(s) {
    return s.replace(MIRROR_RE, function (c) {
      return MIRROR[c] || c;
    });
  }

  /* یک خط از آیتم‌های pdf.js:
     pdf.js آیتم‌ها را به ترتیبِ محتوا می‌دهد و در PDFهای فارسی این ترتیب
     «چشمی» است (چپ به راست)، درحالی‌که رشتهٔ هر آیتم از قبل منطقی است.
     پس فقط ترتیبِ آیتم‌ها را برمی‌گردانیم — نه نویسه‌های داخلِ هر آیتم. */
  function lineFrom(items) {
    var sorted = items.slice().sort(function (a, b) {
      return a.x - b.x;
    });

    /* نویسه‌های بی‌طرف جهتِ همسایهٔ چپ‌ترِ خود را می‌گیرند. بدونِ این،
       «۵ —» جابه‌جا می‌شود و نقطهٔ پایانِ جمله به سمتِ اشتباه می‌پرد. */
    var dir = "rtl";
    sorted.forEach(function (it) {
      if (it.kind !== "n") dir = it.kind;
      it.rtl = dir === "rtl";
    });

    var runs = [];
    sorted.forEach(function (it) {
      var last = runs[runs.length - 1];
      if (last && last.rtl === it.rtl) last.items.push(it);
      else runs.push({ rtl: it.rtl, items: [it] });
    });

    return runs
      .reverse()
      .map(function (r) {
        var seq = r.rtl ? r.items.slice().reverse() : r.items;
        var s = seq
          .map(function (i) {
            return i.s;
          })
          .join("");
        return r.rtl ? unmirror(s) : s;
      })
      .join("");
  }

  /* اِعراب و همزهٔ ترکیبی در PDF گاهی آیتمِ جدا می‌شوند و بعد از برگرداندنِ
     ترتیب، جلوی حرفِ خودشان می‌افتند («وظیفٔه» به‌جای «وظیفهٔ»). پس هر
     آیتمِ فقط‌اعرابی را به نزدیک‌ترین آیتمِ حرف‌دار می‌چسبانیم. */
  var MARK_ONLY = /^[\u064B-\u065F\u0670\u06D6-\u06ED]+$/;

  function mergeMarks(list) {
    var bases = list.filter(function (i) {
      return !MARK_ONLY.test(i.s);
    });
    if (!bases.length) return list;
    return list.filter(function (i) {
      if (!MARK_ONLY.test(i.s)) return true;
      var host = null;
      var best = Infinity;
      bases.forEach(function (b) {
        var d = Math.abs(b.x - i.x) + Math.abs(b.y - i.y);
        if (d < best) {
          best = d;
          host = b;
        }
      });
      if (!host || best > 16) return true;
      /* اعراب درست بعد از آخرین حرفِ میزبان می‌نشیند، نه بعد از فاصله */
      var m = host.s;
      var at = -1;
      for (var k = m.length - 1; k >= 0; k--) {
        var c = m.charAt(k);
        if (c >= "\u0620" && c <= "\u06FF" && !MARK_ONLY.test(c)) {
          at = k;
          break;
        }
      }
      host.s = at >= 0 ? m.slice(0, at + 1) + i.s + m.slice(at + 1) : m + i.s;
      return false;
    });
  }

  function cleanLine(text) {
    return text
      .replace(/ {2,}/g, " ")
      .replace(/([\u0600-\u06FF])([A-Za-z0-9])/g, "$1 $2")
      .replace(/([A-Za-z0-9])([\u0600-\u06FF])/g, "$1 $2")
      .replace(/[\u0660-\u0669]/g, function (d) {
        return String.fromCharCode(d.charCodeAt(0) + 0x90);
      })
      /* نویسه‌های عربی‌شکلِ رایج در PDFهای فارسی (از cmap فونت‌ها) */
      .replace(/\u06BE/g, "\u0647")
      .replace(/\u064A/g, "\u06CC")
      .replace(/\u0643/g, "\u06A9")
      /* در بعضی فونت‌ها «هٔ» یک لیگاچر است و همزه اولش بیرون می‌آید */
      .replace(/([\u0620-\u06FF])\u0654\u0647/g, "$1\u0647\u0654")
      .trim();
  }

  function textFromPage(items) {
    var list = items
      .filter(function (i) {
        return i.str;
      })
      .map(function (i) {
        var t = i.transform || [1, 0, 0, 1, 0, 0];
        return {
          s: i.str,
          x: t[4],
          y: t[5],
          kind: AR_STRONG.test(i.str) ? "rtl" : LT_STRONG.test(i.str) ? "ltr" : "n"
        };
      });

    list = mergeMarks(list);

    list.sort(function (a, b) {
      return b.y - a.y || a.x - b.x;
    });

    var lines = [];
    var cur = null;
    list.forEach(function (it) {
      if (!cur || Math.abs(cur.y - it.y) > 3) {
        cur = { y: it.y, items: [it] };
        lines.push(cur);
      } else {
        cur.items.push(it);
      }
    });

    var out = [];
    lines.forEach(function (l) {
      var text = cleanLine(lineFrom(l.items));
      if (!text) {
        if (out.length && out[out.length - 1] !== "") out.push("");
        return;
      }
      out.push(text);
    });
    return out.join("\n");
  }

  function readPdf(file) {
    setStatus("پی‌دی‌اف را باز می‌کنیم…");
    setToolbar("استخراجِ متن…", "running");

    ensurePdf()
      .then(function () {
        return file.arrayBuffer();
      })
      .then(function (buf) {
        return window.pdfjsLib.getDocument({
          data: new Uint8Array(buf),
          isEvalSupported: false,
          disableFontFace: true
        }).promise;
      })
      .then(function (doc) {
        var total = Math.min(doc.numPages, 60);
        var parts = [];
        var chain = Promise.resolve();

        for (var p = 1; p <= total; p++) {
          (function (n) {
            chain = chain.then(function () {
              setStatus("صفحهٔ " + toFa(n) + " از " + toFa(total) + "…");
              return doc
                .getPage(n)
                .then(function (pg) {
                  return pg.getTextContent();
                })
                .then(function (tc) {
                  parts.push(textFromPage(tc.items));
                })
                .catch(function () {
                  /* یک صفحهٔ خراب، کلِ فایل را خراب نکند */
                });
            });
          })(p);
        }

        return chain.then(function () {
          var text = parts
            .join("\n\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
          if (text.replace(/\s/g, "").length < 60) {
            throw new Error(
              "از این PDF متنی بیرون نیامد — احتمالاً اسکنِ تصویری است. متن را از فایل اصلی بچسبان یا نسخهٔ متنی را بده."
            );
          }
          return { text: text, pages: doc.numPages };
        });
      })
      .then(function (res) {
        el.raw.value = res.text.slice(0, 60000);
        countChars();
        if (!el.subject.value.trim()) {
          el.subject.value = file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 60);
        }
        setToolbar("متن استخراج شد", "done");
        setStatus(
          "«" +
            file.name +
            "» — " +
            toFa(res.pages) +
            " صفحه، " +
            toFa(res.text.length) +
            " نویسه. یک نگاه به متن بینداز؛ اگر حرفی به‌هم‌ریخته بود، همان‌جا درستش کن.",
          "ok"
        );
        save();
      })
      .catch(function (err) {
        setToolbar("خطا", "error");
        setStatus((err && err.message) || "خواندنِ PDF ممکن نشد.", "error");
      });
  }

  function readFile(file) {
    if (!file) return;
    var isPdf = /\.pdf$/i.test(file.name) || file.type === "application/pdf";
    if (isPdf) {
      if (file.size > 25 * 1024 * 1024) {
        setStatus("این PDF بزرگ‌تر از ۲۵ مگابایت است؛ نسخهٔ سبک‌ترش را بده.", "error");
        return;
      }
      readPdf(file);
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setStatus("فایلِ متنی بزرگ‌تر از ۳ مگابایت است؛ بخشی از آن را بچسبان.", "error");
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      el.raw.value = String(reader.result || "").replace(/\r\n?/g, "\n");
      countChars();
      setStatus("«" + file.name + "» خوانده شد.", "ok");
      if (!el.subject.value.trim()) {
        el.subject.value = file.name.replace(/\.(txt|md|markdown|text)$/i, "").replace(/[_-]+/g, " ");
      }
      save();
    };
    reader.onerror = function () {
      setStatus("فایل خوانده نشد.", "error");
    };
    reader.readAsText(file, "utf-8");
  }

  function init() {
    KEY_STORE = KY.scope(KEY_STORE);
    el = {
      form: $("dnForm"),
      raw: $("dnRaw"),
      count: $("dnCount"),
      subject: $("dnSubject"),
      grade: $("dnGrade"),
      exam: $("dnExam"),
      level: $("dnLevel"),
      sessions: $("dnSessions"),
      run1: $("dnRun1"),
      run2: $("dnRun2"),
      status: $("dnStatus"),
      steps: $("dnSteps"),
      file: $("dnFile"),
      pick: $("dnPick"),
      drop: $("dnDrop"),
      sample: $("dnSample"),
      settings: $("dnSettings"),
      model: $("dnModel"),
      tokens: $("dnTokens"),
      toolbar: $("dnToolbar"),
      state: $("dnState"),
      dot: $("dnDot"),
      stop: $("dnStop"),
      copy: $("dnCopy"),
      md: $("dnMd"),
      print: $("dnPrint"),
      empty: $("dnEmpty"),
      stage1: $("dnStage1"),
      stage2: $("dnStage2"),
      analysisBody: $("dnAnalysisBody"),
      doc: $("dnDoc"),
      progress: $("dnProgress"),
      fold1: $("dnFold1")
    };

    if (!el.form) return;
    syncModelSelect();

    /* فرم */
    el.form.addEventListener("submit", function (e) {
      e.preventDefault();
      runStage1();
    });

    el.run2.addEventListener("click", runStage2);
    el.stop.addEventListener("click", stop);
    el.copy.addEventListener("click", copyDoc);
    el.print.addEventListener("click", printDoc);
    el.md.addEventListener("click", function () {
      if (!state.docMd.trim()) return;
      download(fileBase() + ".md", state.docMd.trim());
      setStatus("فایلِ مارک‌داون ذخیره شد.", "ok");
    });

    /* فایل */
    el.pick.addEventListener("click", function () {
      el.file.click();
    });
    el.file.addEventListener("change", function () {
      readFile(el.file.files && el.file.files[0]);
    });

    ["dragenter", "dragover"].forEach(function (ev) {
      el.drop.addEventListener(ev, function (e) {
        e.preventDefault();
        el.drop.classList.add("is-over");
      });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      el.drop.addEventListener(ev, function (e) {
        e.preventDefault();
        el.drop.classList.remove("is-over");
      });
    });
    el.drop.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      readFile(f);
    });

    /* شمارش و اعتبارِ تازه */
    el.raw.addEventListener("input", function () {
      countChars();
      if (state.analysis.trim() && !state.running) {
        state.stale = true;
        setStatus("متنِ جزوه عوض شد؛ تحلیلِ فعلی برای متنِ قبلی است.", "");
      }
      throttle("save", save, 800);
    });

    [el.subject, el.grade, el.exam, el.level, el.sessions].forEach(function (f) {
      f.addEventListener("change", function () {
        throttle("save", save, 300);
      });
    });

    el.grade.addEventListener("change", syncBand);

    /* جمع‌کردنِ تحلیل */
    el.fold1.addEventListener("click", function () {
      var folded = el.stage1.classList.toggle("is-folded");
      el.fold1.textContent = folded ? "بازکردن" : "جمع‌کردن";
      el.fold1.setAttribute("aria-expanded", folded ? "false" : "true");
    });

    /* جزوهٔ نمونه */
    el.sample.addEventListener("click", function () {
      demo();
      el.stage2.scrollIntoView({behavior:"smooth"});

    });

    countChars();
    const prefs=JSON.parse(KY.getItem("preferences")||"null")||{};
    const grade=Array.from(el.grade.options).find(o=>prefs.grade?.startsWith(o.value));
    if(grade)el.grade.value=grade.value;
    if(prefs.goal)el.exam.value=prefs.goal;
    restore();
    window.addEventListener("kyflush",()=>{
      if(timers.save){
        clearTimeout(timers.save);timers.save=0;save();
      }
    },true);
    if(location.hash==="#sample" && (!el.raw.value || el.raw.value===SAMPLE_NOTE || confirm("جزوهٔ نمونه جایگزین جزوهٔ فعلی شود؟"))) demo();
    syncBand();
    refreshOutputs();
    setToolbar("آماده", "");

    /* قلابِ تست/دمو: KH_DN.demo() قالبِ کامل را بدونِ شبکه نشان می‌دهد */
    window.KH_DN = {
      state: state,
      demo: demo,
      run1: runStage1,
      run2: runStage2,
      render: render,
      route: {
        get worker() { return VIA_WORKER; },
        get endpoint() { return ENDPOINT; },
        get local() { return LOCAL; }
      }
    };
  }

  /* ------------------------------------------------------------------- نمونه */

  var SAMPLE_NOTE =
    "فصل ۵ — گردش مواد در جانداران\n\n" +
    "۱) دستگاه گردش مواد: شامل قلب، رگ و خون. وظیفه: رساندن مواد غذایی و اکسیژن به یاخته‌ها و برداشتن مواد دفعی.\n\n" +
    "۲) قلب: کیسه‌ای عضلانی با چهار حفره؛ دو دهلیز بالا و دو بطن پایین. دیوارهٔ بطن چپ ضخیم‌تر است.\n" +
    "قلب انسان چهار دریچه دارد: دو دریچهٔ دهلیزی‌بطنی (دولختی در چپ، سه‌لختی در راست) و دو دریچهٔ سینی.\n\n" +
    "۳) گردش خون: گردش ششی (راست ← شش ← چپ) و گردش عمومی (چپ ← بدن ← راست).\n" +
    "نکته: سرخرگ خون را از قلب دور می‌کند، سیاهرگ به قلب برمی‌گرداند.\n\n" +
    "۴) خون: پلاسما، گویچهٔ قرمز، گویچهٔ سفید، پلاکت. هموگلوبین اکسیژن را حمل می‌کند.\n" +
    "گروه‌های خونی ABO و Rh — جزوه فقط اسم برده و توضیح نداده.\n\n" +
    "۵) رگ‌ها: سرخرگ دیوارهٔ ضخیم و کشسان، سیاهرگ دیوارهٔ نازک‌تر با دریچه، مویرگ یک‌لایه یاخته.\n" +
    "فشار خون و اندازه‌گیری آن نوشته شده ولی فرمول برنولی نیامده.\n\n" +
    "۶) دستگاه لنفی: مویرگ لنفی، گره لنفی، طحال. نقش در برگرداندن مایع میان‌بافتی.";

  var SAMPLE_ANALYSIS =
    "## تصویر کلی\n" +
    "این جزوه فصل ۵ (گردش مواد) را در شش تیتر پوشش می‌دهد: از ساختار قلب تا دستگاه لنفی. لحن تلگرافی و فهرست‌وار است — تعریف‌ها آمده‌اند ولی رابطهٔ علت و معلولی کمتر توضیح داده شده. برای مرورِ پیش از آزمون ساخته شده، نه برای یادگیریِ اول.\n\n" +
    "## نقشهٔ مفهومی\n" +
    "- قلب → دهلیز، بطن، دریچه‌ها، دیوارهٔ بطن چپ\n" +
    "- گردش خون → گردش ششی، گردش عمومی → سرخرگ، سیاهرگ\n" +
    "- خون → پلاسما، گویچهٔ قرمز، گویچهٔ سفید، پلاکت → هموگلوبین\n" +
    "- رگ‌ها → سرخرگ، سیاهرگ، مویرگ → فشار خون (؟)\n" +
    "- دستگاه لنفی → مویرگ لنفی، گره لنفی، طحال → مایع میان‌بافتی\n\n" +
    "## شکاف‌ها و ریسک‌ها\n" +
    "- **ناقص:** گروه‌های خونی فقط نام برده شده؛ سازوکار ABO و Rh نیامده.\n" +
    "- **ناقص:** فشار خون گفته شده ولی رابطهٔ آن با قطر رگ و دبی توضیح داده نشده.\n" +
    "- **غایب:** تفاوت ساختاری دریچهٔ دولختی و سه‌لختی و نقش آن در مسیر خون.\n" +
    "- **غایب:** چرخهٔ ضربان قلب (سیستول/دیاستول) هیچ اشاره‌ای ندارد.\n" +
    "- **مبهم:** «دیوارهٔ بطن چپ ضخیم‌تر است» بدونِ دلیل.\n\n" +
    "## طرح جلسه‌ها\n\n" +
    "| جلسه | عنوان | مفهوم‌های کلیدی | دقیقه |\n|---|---|---|---|\n" +
    "| ۱ | قلب: ساختار و کار | دهلیز، بطن، دریچه، دیواره | ۹۰ |\n" +
    "| ۲ | مسیر خون در بدن | گردش ششی، گردش عمومی | ۹۰ |\n" +
    "| ۳ | خون و هم‌گروهی | پلاسما، هموگلوبین، ABO، Rh | ۹۰ |\n" +
    "| ۴ | رگ‌ها و فشار خون | سرخرگ، سیاهرگ، مویرگ | ۹۰ |\n" +
    "| ۵ | دستگاه لنفی | مویرگ لنفی، گره، طحال | ۶۰ |\n\n" +
    '```json\n{"sessions":[{"n":1,"title":"قلب: ساختار و کار","concepts":["دهلیز","بطن","دریچه","دیواره"],"minutes":90},{"n":2,"title":"مسیر خون در بدن","concepts":["گردش ششی","گردش عمومی"],"minutes":90},{"n":3,"title":"خون و هم‌گروهی","concepts":["پلاسما","هموگلوبین","ABO","Rh"],"minutes":90},{"n":4,"title":"رگ‌ها و فشار خون","concepts":["سرخرگ","سیاهرگ","مویرگ"],"minutes":90},{"n":5,"title":"دستگاه لنفی","concepts":["مویرگ لنفی","گره لنفی","طحال"],"minutes":60}]}\n```';

  var SAMPLE_SESSION =
    "## جلسهٔ ۱ — قلب: ساختار و کار\n\n" +
    "> در یک جمله: این جلسه تو را از «قلب چهار حفره دارد» به «چرا همین چیدمان لازم است» می‌رساند.\n\n" +
    "### اهداف یادگیری\n" +
    "- اجزای قلب را روی شکل نام‌گذاری کنی.\n" +
    "- مسیر خون را از یک حفره تا حفرهٔ بعد توضیح بدهی.\n" +
    "- دلیلِ ضخیم‌تر بودنِ دیوارهٔ بطن چپ را استنتاج کنی.\n\n" +
    "### پیش‌نیاز\n" +
    "- تفاوت سرخرگ و سیاهرگ (جلسهٔ ۴ همین درس‌نامه).\n" +
    "- مفهوم «یاخته» و نیاز آن به اکسیژن.\n\n" +
    "### درس\n\n" +
    "#### قلب مثل دو پمپِ چسبیده\n" +
    "دو پمپ را تصور کن که پشتِ هم کار می‌کنند: یکی خون را به شش می‌فرستد و یکی به کل بدن. هر پمپ یک دهلیز (اتاقِ ورودی) و یک بطن (اتاقِ خروجی) دارد. پس چهار حفره یعنی دو مدارِ مستقل، نه چهار اتاقِ بی‌ربط.\n\n" +
    "#### چرا بطنِ چپ ضخیم‌تر است\n" +
    "بطن چپ خون را تا نوکِ انگشتِ پا می‌فرستد؛ بطن راست فقط تا شش. کارِ بیشتر یعنی عضلهٔ بیشتر. **نکتهٔ آزمونی:** هر جا سؤال از «دلیل» پرسید، جواب در «مقصد» است.\n\n" +
    "| حفره | خونِ ورودی | مقصد |\n|---|---|---|\n| دهلیز راست | از بدن (سیاهرگ) | بطن راست |\n| بطن راست | دهلیز راست | شش |\n| دهلیز چپ | از شش | بطن چپ |\n| بطن چپ | دهلیز چپ | کل بدن |\n\n" +
    "### مثال حل‌شده\n" +
    "**سؤال:** خونی که به دهلیز راست می‌رسد چند دریچه را رد می‌کند تا به آئورت برسد؟\n" +
    "- گام ۱ — دهلیز راست ← بطن راست: دریچهٔ سه‌لختی. (چون سمت راست است.)\n" +
    "- گام ۲ — بطن راست ← سرخرگ ششی: دریچهٔ سینی. (خروج از بطن همیشه سینی است.)\n" +
    "- گام ۳ — بازگشت از شش به دهلیز چپ، بدونِ دریچه.\n" +
    "- گام ۴ — دهلیز چپ ← بطن چپ: دریچهٔ دولختی.\n" +
    "- گام ۵ — بطن چپ ← آئورت: دریچهٔ سینی.\n" +
    "**پاسخ: چهار دریچه.**\n\n" +
    "### اشتباه‌های رایج\n" +
    "- **جابه‌جا کردنِ راست و چپ روی شکل** ← چون شکل از دیدِ خودِ بیمار رسم شده ← همیشه اول برچسبِ دهلیزها را پیدا کن.\n" +
    "- **گفتنِ «قلب خون می‌سازد»** ← اختلاطِ پمپ با کارخانه ← قلب فقط جابه‌جا می‌کند.\n" +
    "- **دریچهٔ سینی را مخصوصِ سمتِ چپ دانستن** ← هر دو بطن دریچهٔ سینی دارند.\n\n" +
    "### تمرین\n" +
    "۱. روی یک شکلِ خالی، چهار حفره و چهار دریچه را نام‌گذاری کن.\n" +
    "۲. توضیح بده چرا خونی که از شش برمی‌گردد، پیش از رفتن به بدن باید از یک حفرهٔ دیگر بگذرد.\n" +
    "۳. اگر دریچهٔ دولختی نشت کند، فشار در کدام گردش بالا می‌رود؟ چرا؟\n\n" +
    "### پاسخ‌ها\n" +
    "۱. دهلیز راست/چپ بالا، بطن راست/چپ پایین؛ سه‌لختی بین راست، دولختی بین چپ، دو سینی زیر سرخرگ‌ها.\n" +
    "۲. چون فشارِ خروجیِ شش کم است و بطن باید آن را دوباره تقویت کند؛ یک بطن برای دو مدار کافی نیست.\n" +
    "۳. گردش ششی؛ خون به دهلیز چپ برمی‌گردد و فشارِ برگشتی به مویرگ‌های شش می‌رسد.\n\n" +
    "### خلاصهٔ جلسه\n" +
    "- قلب دو پمپِ سری است: یکی به شش، یکی به بدن.\n" +
    "- مسیر: دهلیز ← بطن ← سرخرگ؛ برگشت با سیاهرگ.\n" +
    "- ضخامتِ دیواره با سختیِ مسیر تعیین می‌شود، نه با حجمِ خون.\n\n" +
    "**فلش‌کارت‌ها**\n" +
    "- چرا بطن چپ ضخیم‌تر است؟ ← چون خون را به کل بدن می‌فرستد.\n" +
    "- دریچهٔ بین دهلیز و بطن چپ چه نام دارد؟ ← دولختی (میترال).\n" +
    "- دریچهٔ خروجیِ بطن راست؟ ← سینی.";

  function demo() {
    el.raw.value = SAMPLE_NOTE;
    state.stale=false;
    el.grade.value="یازدهم";
    el.subject.value = "زیست‌شناسی ۲ — گردش مواد";
    countChars();

    state.analysis = SAMPLE_ANALYSIS;
    state.plan = parsePlan(SAMPLE_ANALYSIS) || fallbackPlan();
    paint(el.analysisBody, state.analysis, false);
    el.stage1.hidden = false;
    el.run2.disabled = false;
    step(1, "done");

    state.plan = [{n:1,title:"دستگاه گردش مواد"},{n:2,title:"قلب و رگ‌ها"},{n:3,title:"خون و لنف"}];
    state.sessions = state.plan;
    state.sessMd = {};
    state.docMd = "";
    el.doc.innerHTML = "";
    el.doc.appendChild(buildCover());
    el.doc.appendChild(buildToc());

    state.sessions.forEach(function (s, idx) {
      var sec = document.createElement("section");
      sec.className = "dn-session";
      var md =
        idx === 0
          ? SAMPLE_SESSION
          : "## " + s.title + "\n\n" + (idx===1 ?
            "دو دهلیز در بالا و دو بطن در پایین قرار دارند. گردش ششی از بطن راست و گردش عمومی از بطن چپ آغاز می‌شود. سرخرگ را از جهت حرکت خون به دور از قلب تشخیص بده.\n\n**تمرین** چرا دیوارهٔ بطن چپ ضخیم‌تر است؟\n\nمنبع نمونه، بندهای ۲، ۳ و ۵" :
            "پلاسما، گویچه‌های قرمز و سفید و پلاکت‌ها اجزای خون هستند. هموگلوبین در گویچهٔ قرمز اکسیژن حمل می‌کند. دستگاه لنفی مایع میان‌بافتی را به خون برمی‌گرداند.\n\n**مرور** گره لنفی و طحال به کدام دستگاه مربوط‌اند؟\n\nمنبع نمونه، بندهای ۴ و ۶");
      sec.innerHTML = render(md);
      el.doc.appendChild(sec);
      state.sessMd[s.n] = md.trim();
    });
    state.docMd = composeDoc();

    el.stage2.hidden = false;
    step(2, "done");
    refreshOutputs();
    save();
    setToolbar("نمونه", "done");
    setStatus("این خروجیِ نمونه است، نه پاسخِ مدل. برای ساختِ واقعی «بررسی جزوه» را بزن.", "");
    el.progress.textContent = toFa(state.sessions.length) + " جلسه";
  }

  KY.ready.then(init).catch(KY.warn);
})();
