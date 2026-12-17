/* ==========================================================================
   دستیار — هارنسِ حلِ مسئله، جست‌وجوی وب و پاسخِ مستند
   بدونِ کتابخانه، بدونِ بیلد. یک حلقهٔ «نقشه → ابزار → مشاهده → پاسخ»
   با سقفِ گام، ابزارِ محاسبهٔ قطعی، و ارجاعِ شماره‌دار.
   ========================================================================== */
(function () {
  "use strict";

  /* مسیرِ مدل: ورکر (پنل مدیریت یا ai-config.js) → /api/llm روی سرور → مستقیم روی file://.
     مدل و نشانیِ ورکر از پنلِ مدیریت می‌آیند (POST /api/ai-config)؛ سرویسِ مدل
     (Groq) از مرورگر مستقیم جواب نمی‌دهد (CORS/کلید)؛ پس روی file:// بدونِ ورکر،
     پیامِ راهنما نشان داده می‌شود. */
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
  var DEFAULT_KEY = "";
  var KEY_STORE = "kheradyar.groq.key";
  var STORE = "kheradyar.yavar.v1";

  var RATE_WAITS = [4000, 12000, 24000, 40000];

  var $ = function (id) {
    return document.getElementById(id);
  };

  /* ---------------------------------------------------------------- کمکی */

  function toFa(n) {
    return String(n).replace(/\d/g, function (d) {
      return "۰۱۲۳۴۵۶۷۸۹"[+d];
    });
  }

  function faTime(ds) {
    if (ds < 600) {
      return toFa((ds / 10).toFixed(1)) + " ثانیه";
    }
    var m = Math.floor(ds / 600);
    var s = ((ds % 600) / 10).toFixed(1);
    return toFa(m) + " دقیقه و " + toFa(s) + " ثانیه";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function clip(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n) + "…" : s;
  }

  function sleep(ms, ctl) {
    return new Promise(function (res, rej) {
      var id = setTimeout(res, ms);
      if (ctl && ctl.signal) {
        ctl.signal.addEventListener("abort", function () {
          clearTimeout(id);
          var e = new Error("aborted");
          e.name = "AbortError";
          rej(e);
        });
      }
    });
  }

  /* ------------------------------------------------------------ ریاضی */

  var SUP = {
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ"
  };
  var SUB = {
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", i: "ᵢ", j: "ⱼ", n: "ₙ", x: "ₓ"
  };
  var GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
    iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
    tau: "τ", upsilon: "υ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω"
  };
  var SYM = {
    times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", approx: "≈", neq: "≠", leq: "≤", geq: "≥",
    infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇", to: "→", rightarrow: "→",
    leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", leftrightarrow: "↔", degree: "°", angle: "∠",
    perp: "⊥", parallel: "∥", propto: "∝", sim: "∼", equiv: "≡", sqrt: "√", circ: "∘", ldots: "…"
  };

  function scriptRun(txt, map) {
    var out = "";
    for (var i = 0; i < txt.length; i++) {
      out += map[txt[i]] != null ? map[txt[i]] : txt[i];
    }
    return out;
  }

  function texToUnicode(src) {
    var s = String(src);

    s = s.replace(/\^\{([^{}]*)\}/g, function (_, x) {
      return scriptRun(x, SUP);
    });
    s = s.replace(/\^([0-9n])/g, function (_, x) {
      return scriptRun(x, SUP);
    });
    s = s.replace(/_\{([^{}]*)\}/g, function (_, x) {
      return scriptRun(x, SUB);
    });
    s = s.replace(/_([0-9a-z])/g, function (_, x) {
      return scriptRun(x, SUB);
    });

    s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (_, a, b) {
      var key = a + "/" + b;
      if (key === "1/2") return "½";
      if (key === "1/3") return "⅓";
      if (key === "2/3") return "⅔";
      if (key === "1/4") return "¼";
      if (key === "3/4") return "¾";
      if (key === "1/5") return "⅕";
      /* کسرِ سادهٔ تک‌توکنی پرانتز نمی‌خواهد */
      if (/^[0-9.]+$/.test(a) && /^[0-9.]+$/.test(b)) return a + "/" + b;
      if (/^[a-zA-Z]$/.test(a) && /^[a-zA-Z0-9.]+$/.test(b)) return a + "/" + b;
      return "(" + a + ")/(" + b + ")";
    });

    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, function (_, a) {
      return "√(" + a + ")";
    });
    s = s.replace(/\\sqrt\s*([a-zA-Z0-9])/g, "√$1");
    s = s.replace(/\\text\s*\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\mathrm\s*\{([^{}]*)\}/g, "$1");
    s = s.replace(/\\left|\\right/g, "");
    s = s.replace(/\\[,;:!]/g, " ");
    s = s.replace(/\\quad|\\qquad/g, "  ");
    s = s.replace(/\\([a-zA-Z]+)/g, function (_, w) {
      return SYM[w] != null ? SYM[w] : GREEK[w] != null ? GREEK[w] : w;
    });
    s = s.replace(/[{}]/g, "");
    s = s.replace(/\\/g, "");
    return s.replace(/\s+/g, " ").trim();
  }

  function mathHtml(tex, block) {
    return (
      '<span class="yv-math' + (block ? " yv-math--block" : "") + '" dir="ltr">' + escapeHtml(texToUnicode(tex)) + "</span>"
    );
  }

  /* ------------------------------------------------------------ مارک‌داون */

  function inlineMd(s) {
    s = s.replace(/`([^`]+)`/g, function (_, c) {
      return "<code>" + c + "</code>";
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    return s;
  }

  function md(src, srcCount) {
    var s = escapeHtml(src);

    var blocks = [];
    s = s.replace(/```[a-z]*\n?([\s\S]*?)```/gi, function (_, code) {
      blocks.push("<pre><code>" + code.replace(/\n$/, "") + "</code></pre>");
      return "\u0000B" + (blocks.length - 1) + "\u0000";
    });

    s = s.replace(/\\\[([\s\S]*?)\\\]/g, function (_, t) {
      return "\u0000M" + (blocks.push(mathHtml(t, true)) - 1) + "\u0000";
    });
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, function (_, t) {
      return "\u0000m" + (blocks.push(mathHtml(t, false)) - 1) + "\u0000";
    });

    /* جدول: سرآیند + خطِ جداکننده + ردیف‌ها */
    s = s.replace(/^\|(.+)\|[ \t]*\r?\n\|[\s:|-]+\|[ \t]*\r?\n((?:\|.*\|[ \t]*\r?\n?)*)/gm, function (_, head, body) {
      var cells = function (row) {
        return row
          .replace(/^\||\|$/g, "")
          .split("|")
          .map(function (c) {
            return inlineMd(c.trim());
          });
      };
      var th = cells(head)
        .map(function (c) {
          return "<th>" + c + "</th>";
        })
        .join("");
      var rows = body
        .split(/\r?\n/)
        .filter(function (r) {
          return r.trim();
        })
        .map(function (r) {
          return (
            "<tr>" +
            cells(r)
              .map(function (c) {
                return "<td>" + c + "</td>";
              })
              .join("") +
            "</tr>"
          );
        })
        .join("");
      return "\u0000B" + (blocks.push("<table><thead><tr>" + th + "</tr></thead><tbody>" + rows + "</tbody></table>") - 1) + "\u0000";
    });

    /* مدل گاهی ارجاع را با قلابِ تمام‌عرض می‌نویسد: 【1】 یا ［1］ */
    s = s.replace(/[【［]\s*(\d{1,2})\s*[】］]/g, "[$1]");

    s = s.replace(/\[(\d{1,2})\]/g, function (m, n) {
      /* ارجاع به منبعی که نداریم، لینکِ شکسته نمی‌شود */
      if (srcCount != null && +n > srcCount) return m;
      return '<a class="yv-cite" href="#yv-src-' + n + '">' + toFa(n) + "</a>";
    });

    /* مدل گاهی فهرست را در یک خط می‌نویسد: «۱- الف ۲- ب ۳- ج».
       اگر دست‌کم سه نشانه در یک خط بود، به خط‌های جدا می‌شکنیم؛
       با دو نشانه دست نمی‌زنیم تا «۱۳۰۰ - ۱۳۰۵» خراب نشود. */
    var NUM_MARK = /[\u06f0-\u06f9\u0660-\u0669\d]{1,2}\s*[-–)]\s+/g;
    s = s
      .split(/\n/)
      .map(function (line) {
        var hits = line.match(NUM_MARK);
        if (!hits || hits.length < 3) return line;
        return line.replace(NUM_MARK, function (m) {
          return "\n" + m.replace(/\s*[-–)]\s+$/, ". ");
        }).trim();
      })
      .join("\n");

    var lines = s.split(/\n/);
    var out = [];
    var list = null;
    var para = [];
    var verseOpen = false;

    function flushPara() {
      if (para.length) {
        out.push("<p>" + inlineMd(para.join(" ")) + "</p>");
        para = [];
      }
    }

    /* بیت‌ها یک بلوکِ جدا می‌سازند تا در پاراگراف به هم نچسبند */
    function closeVerse() {
      if (verseOpen) {
        out.push("</div>");
        verseOpen = false;
      }
    }

    function closeList() {
      if (list) {
        out.push("</" + list + ">");
        list = null;
      }
    }

    lines.forEach(function (raw) {
      var line = raw.trim();
      /* بیت: مدل هر بیت را با «|» در آغازِ خط می‌نویسد. ردیفِ جدول هم با «|»
         شروع می‌شود ولی با «|» تمام می‌شود، پس با بیت اشتباه نمی‌شود. */
      var vs = /^\|\s?(.*)$/.exec(line);
      if (vs && /\|\s*$/.test(line)) vs = null;
      /* خطِ خالی بلوکِ شعر را نمی‌بندد؛ وگرنه هر بیت یک کادر جدا می‌شد */
      if (line && !vs) closeVerse();
      if (!line) {
        flushPara();
        closeList();
        return;
      }
      if (/^\u0000[BMm]\d+\u0000$/.test(line)) {
        flushPara();
        closeList();
        out.push(line);
        return;
      }
      if (vs) {
        flushPara();
        closeList();
        if (!verseOpen) {
          out.push('<div class="yv-verse">');
          verseOpen = true;
        }
        out.push('<div class="yv-couplet">' + inlineMd(vs[1]) + "</div>");
        return;
      }
      var h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (h) {
        flushPara();
        closeList();
        out.push("<h4>" + inlineMd(h[2]) + "</h4>");
        return;
      }
      if (/^>\s?/.test(line)) {
        flushPara();
        closeList();
        out.push("<blockquote>" + inlineMd(line.replace(/^>\s?/, "")) + "</blockquote>");
        return;
      }
      var ul = /^[-*]\s+(.*)$/.exec(line);
      if (ul) {
        flushPara();
        if (list !== "ul") {
          closeList();
          out.push("<ul>");
          list = "ul";
        }
        out.push("<li>" + inlineMd(ul[1]) + "</li>");
        return;
      }
      var ol = /^[\u06f0-\u06f9\u0660-\u0669\d]{1,2}[.)\-–]\s+(.*)$/.exec(line);
      if (ol) {
        flushPara();
        if (list !== "ol") {
          closeList();
          out.push("<ol>");
          list = "ol";
        }
        out.push("<li>" + inlineMd(ol[1]) + "</li>");
        return;
      }
      closeList();
      para.push(line);
    });

    flushPara();
    closeList();
    closeVerse();

    var html = out.join("");
    html = html.replace(/\u0000([BMm])(\d+)\u0000/g, function (_, kind, i) {
      return blocks[+i] || "";
    });
    return html;
  }

  /* --------------------------------------------------- کلیدواژه برای جست‌وجو */

  var STOP = {};
  (
    "و در به از که را رو با برای این آن یک است هست چه چیست چرا چگونه کدام بین " +
    "تفاوت مقایسه فرق کن کنم کنید بگو بده توضیح شرح محور مورد نظر نسبت درباره " +
    "معنی معنا مفهوم تفسیر یعنی تعبیر بیان چیه چیزی کلمه کلمهٔ واژه واژهٔ اصطلاح " +
    "اثر تأثیر نقش اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم " +
    "روی بر تا یا هم نیز بی باید دارد دارند داشت شود شد شده می‌کند می‌کنند کرد " +
    "چطور چقدر چند اینکه آنکه ولی اما پس اگر چون زیرا همان خودشان آنها ما شما او"
  )
    .split(/\s+/)
    .forEach(function (w) {
      if (w) STOP[w] = 1;
    });

  /* عددها واژهٔ محتوایی نیستند، ولی بخشی از نام‌اند: «هفت‌خان رستم» بی «هفت» بی‌معناست.
     پس دور ریخته نمی‌شوند، فقط به تنهایی عبارتِ جست‌وجو نمی‌سازند. */
  var NUM = {};
  (
    "یک دو سه چهار پنج شش هفت هشت نه ده یازده دوازده سیزده چهارده پانزده " +
    "اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم"
  )
    .split(/\s+/)
    .forEach(function (w) {
      if (w) NUM[w] = 1;
    });

  /* شمارهٔ بخش، نه عددِ داخلِ نام: «خان اول» بخش می‌خواهد، «هفت خان» نه */
  var ORD = {};
  "اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم".split(/\s+/).forEach(function (w) {
    if (w) ORD[w] = 1;
  });

  function keywords(q) {
    var t = String(q || "")
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[«»"'“”()\[\]{}؟?!.,،:;…]/g, " ")
      .replace(/\u200c/g, " ");
    var seen = {};
    return t
      .split(/\s+/)
      .filter(function (w) {
        if (!w || w.length < 3) return false;
        if (STOP[w]) return false;
        if (/^[\d\u06f0-\u06f9\u0660-\u0669]+$/.test(w)) return false;
        if (seen[w]) return false;
        seen[w] = 1;
        return true;
      })
      .join(" ");
  }

  function kwList(q) {
    return keywords(q).split(" ").filter(Boolean);
  }

  /* نیم‌فاصله به فاصله تبدیل می‌شود تا «هفت‌خان» دو واژهٔ «هفت» و «خان» شود؛
     ولی پسوندِ جدا‌افتاده («بیت‌های» → «بیت» + «های») خودش واژهٔ محتوایی
     نیست و رشته را بی‌دلیل بلند می‌کند. */
  var SUF = { های: 1, ها: 1, ای: 1, ی: 1, اش: 1 };

  /* واژه‌های سؤال با ترتیبِ خودشان، و این‌که هر کدام محتواست یا نه.
     فیلترِ واژه‌به‌واژه ترتیب را می‌شکند و «هفت خان رستم» را به «خان رستم» تبدیل می‌کند،
     درحالی‌که ویکی با همان «هفت خان رستم» مقالهٔ درست را می‌دهد. */
  function tokensOf(q) {
    return String(q || "")
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[«»"'“”()\[\]{}؟?!.,،:;…]/g, " ")
      .replace(/\u200c/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(function (w) {
        /* واژهٔ ایستا هرگز به رشته نمی‌چسبد، حتی اگر عدد باشد:
           «اول» هم در STOP است هم در NUM، و چسبیدنش «هفت خان رستم» را می‌بلعید. */
        var stop = !!STOP[w];
        var content =
          !stop && !SUF[w] && w.length >= 2 && !/^[\d\u06f0-\u06f9\u0660-\u0669]+$/.test(w);
        return { w: w, content: content, num: !stop && !SUF[w] && !!NUM[w] };
      });
  }

  /* واژهٔ عامی که سرِ عبارت می‌نشیند و جست‌وجو را رقیق می‌کند:
     «شعر هفت خان رستم» در ویکی «رستم» را می‌دهد، «هفت خان رستم» مقالهٔ درست را. */
  var GENERIC = {};
  ("شعر متن داستان ماجرا خلاصه شرح معنی تفسیر مقاله کتاب ابیات بیت مصراع")
    .split(/\s+/)
    .forEach(function (w) {
      if (w) GENERIC[w] = 1;
    });

  /* رشته‌های پیوستهٔ واژه‌های معنادار: «هفت خان رستم رو معنی کن» → «هفت خان رستم» */
  function runList(q) {
    var toks = tokensOf(q);
    var runs = [];
    var cur = [];
    function flush() {
      if (!cur.length) return;
      var hasContent = cur.some(function (t) {
        return t.content;
      });
      if (hasContent) {
        var words = cur.slice(0, 4).map(function (t) {
          return t.w;
        });
        /* عددِ آویزان در انتها («سه») عبارت را بی‌معنا می‌کند */
        while (words.length > 1 && NUM[words[words.length - 1]]) words.pop();
        /* واژهٔ عامِ آغازین فقط وقتی می‌رود که دستِ‌کم دو واژهٔ دیگر بماند
           («شعر نو» و «شعر حافظ» باید دست‌نخورده بمانند) */
        while (GENERIC[words[0]] && (words.length >= 3 || (words.length === 2 && words[1].length >= 4))) words.shift();
        runs.push({
          q: words.join(" "),
          /* عدد هم وزن دارد: «هفت خان رستم» از «شعر خان» گویاتر است */
          n: cur.length,
          at: runs.length
        });
      }
      cur = [];
    }
    toks.forEach(function (t) {
      if (t.content || t.num) cur.push(t);
      else flush();
    });
    flush();
    return runs;
  }

  /* به ترتیبِ بلندی — برای سؤالِ معمولی، بلندترین رشته گویاترین است */
  function runsOf(q) {
    return runList(q)
      .sort(function (a, b) {
        return b.n - a.n || a.at - b.at;
      })
      .map(function (r) {
        return r.q;
      });
  }

  /* به ترتیبِ جمله — برای مقایسه، دو طرف همان‌هایی هستند که اول آمده‌اند */
  function runsOrdered(q) {
    return runList(q).map(function (r) {
      return r.q;
    });
  }

  /* شکلِ مقایسه‌پذیرِ متن: هم‌شکل‌سازیِ ی/ک، حذفِ نیم‌فاصله و نشانه‌ها */
  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/\u200c/g, "")
      .replace(/[^\w\u0600-\u06ff]+/g, " ")
      .trim();
  }

  /* بی‌فاصله: «هفت خان رستم» و «هفت‌خان رستم» یکی‌اند، «آسمان آبی» و «آسمان آبی رومئو» نه */
  function compact(s) {
    return norm(s).replace(/ /g, "");
  }

  /* از متنِ بلند، همان بخشی را بردار که به سؤال می‌خورد.
     بریدنِ ۳۲۰۰ نویسه از ابتدای مقاله یعنی مدل بخشِ «خان اول» را ندیده باشد.
     فهرستِ مقاله هم نباید برنده شود: خطِ «۲.۱ خان اول…» همهٔ واژه‌ها را دارد
     ولی خودش متن نیست. */
  function bestWindow(text, q, size) {
    var t = String(text || "");
    if (t.length <= size) return t;

    /* برای انتخابِ بخش، عددها هم مهم‌اند: «خان اول» بی «اول» بخشِ درست را پیدا نمی‌کند */
    var words = tokensOf(q)
      .filter(function (x) {
        return x.content || x.num || NUM[x.w];
      })
      .map(function (x) {
        return norm(x.w);
      })
      /* «شعر» و «داستان» بخشِ درست را نشان نمی‌دهند؛ فقط بخشِ پژوهشی را جلو می‌اندازند */
      .filter(function (w) {
        return w && !GENERIC[w];
      });
    var parts = t.split(/\n+/).filter(function (p) {
      return p.trim();
    });
    if (!words.length || parts.length < 3) return clip(t, size);

    function looksToc(p) {
      var s = p.trim();
      return s.length < 70 && /^[\u06f0-\u06f9\u0660-\u0669\d]{1,2}([.\-–][\u06f0-\u06f9\u0660-\u0669\d]{1,2})?\s/.test(s);
    }

    var scored = [];
    parts.forEach(function (p, i) {
      if (looksToc(p)) return;
      var n = norm(p);
      var pad = " " + n + " ";
      var sc = 0;
      words.forEach(function (w, k) {
        if (n.indexOf(w) < 0) return;
        sc += w.length;
        /* دو واژهٔ پشتِ‌سرهم («خان اول») نشانهٔ بخشِ درست است، نه تکرارِ پراکنده.
           مرزِ واژه لازم است، وگرنه «هفت‌خان رستم» هم «خان رستم» حساب می‌شود. */
        if (k + 1 < words.length && pad.indexOf(" " + w + " " + words[k + 1] + " ") >= 0) sc += 8;
      });
      if (sc > 0) scored.push({ i: i, s: sc });
    });
    if (!scored.length) return clip(t, size);

    var top = scored.reduce(function (a, b) {
      return b.s > a.s ? b : a;
    });
    var best = top.i;
    /* اگر سؤال بخشِ شماره‌دار نمی‌خواهد («معنی هفت خان رستم»)، سرآیندِ مقاله
       جوابِ درست است، نه بخشِ پژوهشی که تصادفاً واژه‌های بیشتری دارد. */
    var wantsSection = tokensOf(q).some(function (x) {
      return ORD[x.w];
    });
    if (!wantsSection) {
      var early = scored.filter(function (x) {
        return x.s >= top.s * 0.6;
      })[0];
      if (early) best = early.i;
    }

    /* از همان بخش به جلو می‌رویم (متنِ بعد از تیتر ادامهٔ همان بخش است) */
    var out = parts[best];
    var lo = best - 1;
    var hi = best + 1;
    while (out.length < size && (lo >= 0 || hi < parts.length)) {
      if (hi < parts.length) out += "\n" + parts[hi++];
      else out = parts[lo--] + "\n" + out;
    }
    return clip(out, size);
  }

  /* آیا صفحهٔ رسیده همان چیزی است که خواستیم؟
     یکسانِ بی‌فاصله، یا هم‌تعدادواژه. صفحهٔ درست ممکن است نامِ دیگری داشته باشد
     («پراکندگی رایلی» → «پراکنش ریلی»)، ولی صفحهٔ بی‌ربط معمولاً واژه اضافه می‌کند
     («آسمان آبی» → «آسمان آبی رومئو»). */
  function sameTitle(title, q) {
    if (compact(title) === compact(q)) return true;
    var a = norm(title).split(" ").filter(Boolean);
    var b = norm(q).split(" ").filter(Boolean);
    return a.length === b.length;
  }

  /* چه‌قدر یک نتیجه به عبارتِ جست‌وجو نزدیک است؛ صفر یعنی بی‌ربط */
  /* آیا این واژه در عنوانِ صفحه هست؟ تطبیقِ زیررشته‌ای خطرناک است:
     «خان» داخلِ «خاندان» هست و «خاندان کلالی» را برای «هفت خان رستم» قبول می‌کند. */
  function titleHas(title, w) {
    var toks = String(title || "").split(" ").filter(Boolean);
    for (var i = 0; i < toks.length; i++) {
      if (toks[i] === w) return true;
      /* فقط پسوندهای صرفیِ فارسی: «ویروس‌ها» → «ویروس»، ولی «خاندان» ≠ «خان» */
      var bare = toks[i].replace(/(هایی|های|ها|ان|ام|ات|اش|یم|ید|ند)$/, "");
      if (bare === w && bare.length >= 3) return true;
    }
    return false;
  }

  function scoreResult(r, q) {
    /* نیم‌فاصله مرزِ واژه است: «هفت‌خان رستم» باید «هفت» و «خان» را داشته باشد،
       وگرنه با قانونِ «دست‌کم دو کلیدواژه» رد می‌شود. norm خودش نیم‌فاصله را
       برمی‌دارد، پس پیش از آن به فاصله تبدیلش می‌کنیم. */
    var unz = function (x) {
      return String(x || "").replace(/\u200c/g, " ");
    };
    var kw = kwList(unz(q)).map(norm).filter(Boolean);
    if (!kw.length) return 0;
    var title = norm(unz(r && r.title));
    var snip = norm((r && r.snippet) || "");
    var inTitle = 0;
    var inSnip = 0;
    kw.forEach(function (w) {
      if (titleHas(title, w)) inTitle++;
      else if (snip.indexOf(w) >= 0) inSnip++;
    });
    /* یا باید در عنوان باشد، یا دست‌کم دو کلیدواژه در چکیده */
    if (!inTitle) return 0;
    /* یک واژهٔ مشترک کافی نیست: برای «هفت خان رستم» عنوانِ «شیبک خان» فقط
       «خان» را دارد و بی‌ربط است. با سه کلیدواژه، دست‌کم دو تا لازم است. */
    if (kw.length >= 3 && inTitle < 2) return 0;
    /* عنوانی که عیناً همان عبارت است، برندهٔ قطعی است */
    var exact = title === norm(q) ? 50 : 0;
    /* هر واژهٔ اضافه در عنوان یعنی صفحه چیزِ دیگری است
       («آسمان آبی رومئو» برای «آسمان آبی»، «ویروس رایانه‌ای» برای «ویروس») */
    var extra = title.split(" ").filter(Boolean).length - kw.length;
    if (extra >= 1) return 0;
    return exact + inTitle * 3 + inSnip;
  }

  function rankResults(list, q) {
    return (list || [])
      .map(function (r) {
        return { r: r, s: scoreResult(r, q) };
      })
      .filter(function (x) {
        return x.s > 0;
      })
      .sort(function (a, b) {
        return b.s - a.s;
      })
      .map(function (x) {
        return x.r;
      });
  }

  /* عبارتِ مدل را از واژه‌های زائد پاک می‌کند: «ویروس باکتری تفاوت» → «ویروس باکتری»
     نیم‌فاصله را نگه می‌دارد، وگرنه «آنتی‌بیوتیک» به دو واژهٔ بی‌ربط می‌شکند */
  function sanitizeQuery(q) {
    var t = String(q || "")
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[«»"'“”()\[\]{}؟?!.,،:;…]/g, " ");
    var seen = {};
    var out = [];
    t.split(/\s+/).forEach(function (w) {
      w = w.replace(/^[\u200c\-]+|[\u200c\-]+$/g, "");
      if (!w || w.length < 3) return;
      if (STOP[w] || STOP[w.replace(/\u200c/g, "")]) return;
      if (/^[\d\u06f0-\u06f9\u0660-\u0669]+$/.test(w)) return;
      var k = norm(w);
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(w);
    });
    return out.slice(0, 4).join(" ");
  }

  /* سؤالِ مقایسه‌ای دو طرف دارد و دو منبع می‌خواهد؛ بقیه یکی */
  function isCompare(q) {
    return /تفاوت|مقایسه|فرق|در برابر|\bvs\b|نسبت به|بهتر است/.test(String(q));
  }

  /* سؤالی که متنِ منظوم می‌خواهد؛ ویکی‌پدیا معمولاً شعر ندارد.
     «متن» تنها هم کافی است: «متن خان اول هفت‌خان رستم» یعنی همان ابیات.
     اگر منبعِ برگشتی نظم نبود، `looksVerse` جلویش را می‌گیرد. */
  function wantsVerse(q) {
    return /شعر|ابیات|بیت|مصراع|متن|منظوم|نظم|قصیده|غزل|چکامه|دوبیتی|مثنوی/.test(String(q || ""));
  }

  /* دو موجودیت در سؤالِ مقایسه‌ای، هر کدام یک جست‌وجوی جدا می‌خواهند */
  function queriesFor(q) {
    if (isCompare(q)) {
      var ord = runsOrdered(q);
      if (ord.length >= 2) return [ord[0], ord[1]];
      if (ord.length) return [ord[0]];
      return [];
    }
    var runs = runsOf(q);
    return runs.length ? [runs[0]] : [];
  }

  function needsWeb(q) {
    var t = String(q || "").trim();
    if (!t) return false;
    if (/^[\s\d\u06f0-\u06f9+\-*/^().=%×÷٫]+$/.test(t)) return false;
    return keywords(t).split(" ").filter(Boolean).length >= 1;
  }

  /* --------------------------------------------------------------- شبکه */

  function key() {
    if (VIA_WORKER || !LOCAL) return "";
    return (($("yvKey") && $("yvKey").value) || DEFAULT_KEY || "").trim();
  }

  function describe(status, payload) {
    var detail = "";
    if (payload) {
      if (payload.error && payload.error.message) detail = payload.error.message;
      else if (typeof payload === "string") detail = payload;
    }
    detail = String(detail || "").replace(/\s+/g, " ").trim().slice(0, 200);
    var tail = detail ? " — " + detail : "";

    if (status === 401)
      return (VIA_WORKER
        ? "درخواست پذیرفته نشد (۴۰۱) — توکنِ ورکر یا کلیدِ سرویسِ مدل را بررسی کن."
        : LOCAL
          ? "درخواست پذیرفته نشد (۴۰۱)."
          : "کلیدِ سرویسِ مدل پذیرفته نشد (۴۰۱).") + tail;
    if (status === 402)
      return "اعتبارِ سرویسِ مدل تمام شده (۴۰۲)." + (detail ? " " + detail : " کلید یا حسابِ سرویس‌دهنده را بررسی کن.");
    if (status === 403) {
      var msg = VIA_WORKER
        ? "دسترسی بسته است (۴۰۳) — مبدأِ سایت یا توکن در ورکر مجاز نیست."
        : "دسترسی به مدل بسته است (۴۰۳).";
      if (!VIA_WORKER && /forbidden/i.test(detail))
        msg += " سرویس‌دهندهٔ مدل درخواستِ این هاست را رد می‌کند؛ در پنلِ مدیریت نشانی/کلید یا پروکسیِ دیگری بگذار، یا نشانیِ ورکر را در ai-config.js تنظیم کن.";
      return msg + tail;
    }
    if (status === 413) return "درخواست بیش از حد بزرگ بود (۴۱۳)." + tail;
    if (status === 429) {
      if (/capacity|concurrency/i.test(detail))
        return "مدلِ انتخاب‌شده الان پُر است (۴۲۹). چند لحظه صبر کن و دوباره بزن؛ اگر ادامه داشت کمی بعد امتحان کن یا کلیدِ سرویسِ مدل را بررسی کن." + tail;
      return "سهمیهٔ همین دقیقه پر شد (۴۲۹)." + tail;
    }
    if (status >= 500) return "سرورِ مدل پاسخ نداد (" + status + ")." + tail;
    return "خطا " + status + (detail ? ": " + detail : "");
  }

  function request(messages, opt) {
    return AI_CFG_READY.then(function () { return requestNow(messages, opt); });
  }

  function requestNow(messages, opt) {
    opt = opt || {};
    if (NO_DIRECT) {
      return Promise.reject(
        new Error("اجرای مستقیم از file:// پشتیبانی نمی‌شود؛ سایت را از روی سرور باز کن یا نشانیِ ورکر را در ai-config.js بگذار.")
      );
    }
    var attempt = 0;
    var ctl = opt.ctl || new AbortController();

    function once() {
      var body = {
        model: MODEL,
        messages: messages,
        temperature: opt.temperature != null ? opt.temperature : 0.3,
        top_p: 1,
        max_completion_tokens: opt.tokens || 1200,
        stream: !!opt.stream
      };

      var headers = { "Content-Type": "application/json" };
      if (VIA_WORKER) {
        if (WORKER_TOKEN) headers["X-Ky-Token"] = WORKER_TOKEN;
      } else if (LOCAL) {
        headers.Authorization = "Bearer " + key();
      }

      return fetch(ENDPOINT, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(body),
        signal: ctl.signal
      }).then(function (res) {
        if (!res.ok) {
          return res.text().then(function (txt) {
            var payload = null;
            try {
              payload = JSON.parse(txt);
            } catch (e) {
              payload = txt;
            }
            var err = new Error(describe(res.status, payload));
            err.status = res.status;
            var ra = res.headers && res.headers.get ? res.headers.get("retry-after") : null;
            if (ra) {
              var secs = parseFloat(ra);
              if (!isNaN(secs)) err.retryAfter = Math.min(90000, Math.max(0, secs * 1000));
            }
            throw err;
          });
        }

        if (!opt.stream || !res.body || !res.body.getReader) {
          return res.text().then(function (txt) {
            var j = JSON.parse(txt);
            var c = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "";
            if (opt.onDelta) opt.onDelta(c);
            return c;
          });
        }

        var reader = res.body.getReader();
        var dec = new TextDecoder("utf-8");
        var buf = "";
        var acc = "";

        function pump() {
          return reader.read().then(function (r) {
            if (r.done) return acc;
            buf += dec.decode(r.value, { stream: true });
            var cut;
            while ((cut = buf.indexOf("\n")) >= 0) {
              var line = buf.slice(0, cut).trim();
              buf = buf.slice(cut + 1);
              if (line.indexOf("data:") !== 0) continue;
              var payload = line.slice(5).trim();
              if (!payload || payload === "[DONE]") continue;
              var j;
              try {
                j = JSON.parse(payload);
              } catch (e) {
                continue;
              }
              var ch = j.choices && j.choices[0];
              if (!ch) continue;
              var d = ch.delta || {};
              if (d.content) {
                acc += d.content;
                if (opt.onDelta) opt.onDelta(d.content);
              }
            }
            return pump();
          });
        }

        return pump();
      }).catch(function (err) {
        if (err.name === "AbortError" || err.status) throw err;
        var e = new Error(
          VIA_WORKER
            ? "به ورکر نرسیدیم. یا اتصال قطع است، یا نشانیِ ورکر در ai-config.js اشتباه است، یا شبکه/افزونه‌ای درخواستِ مرورگر را می‌بندد."
            : LOCAL
              ? "حالتِ مستقیم (file://) پشتیبانی نمی‌شود؛ از سرور یا ورکر استفاده کن."
              : "به سرورِ مدل نرسیدیم. یا اتصال قطع است، یا شبکه/افزونه‌ای درخواستِ مرورگر را می‌بندد."
        );
        e.network = true;
        throw e;
      });
    }

    function retry(err) {
      var wait = err.retryAfter || RATE_WAITS[attempt - 1] || 0;
      if (attempt >= RATE_WAITS.length || !(err.status === 429 || err.status >= 500)) return Promise.reject(err);
      if (opt.onWait) opt.onWait(wait, attempt);
      return sleep(wait, ctl).then(once);
    }

    function loop() {
      attempt++;
      return once().catch(function (err) {
        if (err.name === "AbortError") throw err;
        return retry(err);
      });
    }

    return loop();
  }

  /* --------------------------------------------------------------- ابزارها */

  function stripTags(s) {
    return String(s || "")
      .replace(/<[^>]+>/g, "")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " ")
      .trim();
  }

  function wikiSearch(q, lang, site) {
    site = site || "wikipedia";
    var url =
      "https://" +
      lang +
      "." +
      site +
      ".org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=" +
      /* ویکی‌نبشته صفحه‌به‌صفحه است («خوان اول»، «خوان دوم»…) و هفت نتیجه لازم دارد */
      (site === "wikisource" ? 12 : 4) +
      "&srsearch=" +
      encodeURIComponent(q);
    return fetch(url, { signal: state.ctl.signal })
      .then(function (r) {
        if (!r.ok) throw new Error("جست‌وجو پاسخ نداد (" + r.status + ")");
        return r.json();
      })
      .then(function (j) {
        var list = (j.query && j.query.search) || [];
        return list.map(function (x) {
          return {
            title: x.title,
            snippet: clip(stripTags(x.snippet), 220),
            url: "https://" + lang + "." + site + ".org/wiki/" + encodeURIComponent(x.title.replace(/ /g, "_")),
            lang: lang,
            site: site
          };
        });
      });
  }

  /* HTMLِ مقاله → متنِ خواندنی. جدولِ اطلاعات و فهرست هم می‌مانند؛ ضرری ندارند.
     ولی متنِ منظومِ ویکی‌نبشته *داخلِ* جدول چیده شده (هر ردیف یک بیت)؛
     با opt.tables جدول را دور نمی‌ریزیم، وگرنه خودِ شعر هم می‌رود و مدل
     درست می‌گوید «متنِ منظوم در منبع نیست». */
  function htmlToText(html, opt) {
    var keep = !!(opt && opt.tables);
    var s = String(html || "")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<sup[\s\S]*?<\/sup>/gi, " ");
    if (keep) {
      /* هر خانهٔ جدول یک مصراع است و هر ردیف یک بیت. خطِ خامِ HTML بینِ
         خانه‌ها هم هست؛ اگر برنداشته شود، بیت به دو خط می‌شکند. */
      s = s
        .replace(/[\r\n\t]+/g, " ")
        .replace(/<\/td>/gi, " / ")
        .replace(/<\/tr>/gi, "\n");
    } else {
      s = s.replace(/<table[\s\S]*?<\/table>/gi, " ");
    }
    var out = s
      .replace(/<\/?(p|div|li|h[1-6]|tr|blockquote|dd|dt)\b[^>]*>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) {
        return String.fromCharCode(Number(n));
      })
      .replace(/[ \t\u00a0]+/g, " ")
      .replace(/ *\n */g, "\n");
    if (keep) {
      /* خانه‌های خالی جدول چند «/» پشتِ‌سرهم می‌سازند؛ و «/»ِ آویزانِ
         ابتدا/انتهای خط نشانهٔ مصراع نیست. شمارهٔ برگه هم خانهٔ جدول است. */
      out = out
        .replace(/(?:[ \t]*\/[ \t]*)+/g, " / ")
        .replace(/^(?:[ \t]*\/[ \t]*)+/gm, "")
        .replace(/(?:[ \t]*\/[ \t]*)+$/gm, "")
        .replace(/ \/ [\u06f0-\u06f9\d]{1,4}(?=\n|$)/g, "");
    }
    return out.replace(/\n{3,}/g, "\n\n").trim();
  }

  /* متنِ کاملِ مقاله. توجه: «exchars» در API ویکی‌پدیا برای درخواستِ بی‌کلید
     سقفِ ۱۲۰۰ نویسه دارد و بی‌صدا بریده می‌شود؛ پس به‌جای extracts از parse می‌خوانیم. */
  function wikiPage(title, lang, site) {
    site = site || "wikipedia";
    var url =
      "https://" +
      lang +
      "." +
      site +
      ".org/w/api.php?action=parse&format=json&origin=*&redirects=1&disableeditsection=1&prop=text&page=" +
      encodeURIComponent(title);
    return fetch(url, { signal: state.ctl.signal })
      .then(function (r) {
        if (!r.ok) throw new Error("مطالعهٔ منبع پاسخ نداد (" + r.status + ")");
        return r.json();
      })
      .then(function (j) {
        var p = j && j.parse;
        var html = p && p.text && p.text["*"];
        if (!html) {
          /* صفحه وجود ندارد؛ رفتن سراغِ extracts بی‌فایده است */
          var miss = new Error("این صفحه متنی برای خواندن نداشت.");
          if (j && j.error) miss.missing = true;
          throw miss;
        }
        var txt = htmlToText(html, { tables: site === "wikisource" });
        if (txt.length < 40) throw new Error("این صفحه متنی برای خواندن نداشت.");
        return { title: (p && p.title) || title, text: clip(txt, 6000) };
      })
      .catch(function (err) {
        if (err.name === "AbortError" || err.missing) throw err;
        /* اگر parse نشد، دستِ‌کم چکیدهٔ کوتاه را بردار */
        var fallback =
          "https://" +
          lang +
          "." +
          site +
          ".org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=1200&redirects=1&format=json&origin=*&titles=" +
          encodeURIComponent(title);
        return fetch(fallback, { signal: state.ctl.signal })
          .then(function (r) {
            return r.ok ? r.json() : null;
          })
          .then(function (j) {
            var pages = (j && j.query && j.query.pages) || {};
            var first = pages[Object.keys(pages)[0]];
            if (!first || !first.extract) throw err;
            return { title: first.title || title, text: clip(first.extract, 1200) };
          });
      });
  }

  /* ------------------------------------------------- جست‌وجوی گوگل و خواندنِ صفحه */

  function isWikiUrl(url) {
    return /^https?:\/\/(fa|en)\.(wikipedia|wikisource)\.org\/wiki\//.test(String(url || ""));
  }

  function wikiInfoFromUrl(url) {
    var m = /^https?:\/\/(fa|en)\.(wikipedia|wikisource)\.org\/wiki\/([^?#]+)/.exec(String(url || ""));
    if (!m) return null;
    var title = m[3];
    try {
      title = decodeURIComponent(title);
    } catch (e) {
      /* همان رشتهٔ خام */
    }
    return { lang: m[1], site: m[2], title: title.replace(/_/g, " ") };
  }

  /* جست‌وجوی وب از سمتِ سرور (/api/search): گوگلِ واقعی با کلیدِ Serper، وگرنه
     گوگل‌نیوز + داک‌داک‌گو + بینگ. مرورگر به این‌ها مستقیماً دسترسی ندارد (CORS). */
  function webSearch(q) {
    if (LOCAL) return Promise.resolve([]);
    var ctl = state.ctl;
    return fetch(ROOT + "api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: String(q || "").slice(0, 300) }),
      signal: ctl && ctl.signal
    })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (j) {
        var list = j && Array.isArray(j.results) ? j.results : [];
        return list
          .filter(function (x) {
            return x && x.url && x.title;
          })
          .map(function (x) {
            var item = {
              title: String(x.title),
              url: String(x.url),
              snippet: clip(stripTags(x.snippet || ""), 260),
              engine: String(x.source || "web")
            };
            var w = wikiInfoFromUrl(item.url);
            if (w) {
              item.lang = w.lang;
              item.site = w.site;
              item.wikiTitle = w.title;
            }
            return item;
          });
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") throw err;
        return [];
      });
  }

  /* متنِ یک صفحهٔ وب از سمتِ سرور (/api/page)؛ برای نتیجه‌هایی که ویکی‌پدیا نیستند */
  function pageText(url) {
    if (LOCAL) return Promise.reject(new Error("خواندنِ صفحه در حالتِ مستقیم ممکن نیست."));
    var ctl = state.ctl;
    return fetch(ROOT + "api/page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: String(url) }),
      signal: ctl && ctl.signal
    }).then(function (r) {
      return r
        .json()
        .catch(function () {
          return null;
        })
        .then(function (j) {
          if (!r.ok || !j || !j.text) {
            var e = new Error((j && j.error) || "خواندنِ صفحه ممکن نشد.");
            e.pageFail = true;
            throw e;
          }
          return j;
        });
    });
  }

  /* رتبه‌بندیِ نتیجه‌های وب: عنوان وزنِ بیشتر از چکیده دارد، ولی سخت‌گیریِ
     ویکی‌پدیا (رد کردنِ عنوانِ بلندتر) این‌جا درست نیست چون عنوان‌های خبری و
     وب طولانی‌اند. اگر هیچ نتیجه‌ای هم‌پوشانی نداشت، ترتیبِ خودِ موتور حفظ می‌شود. */
  function rankWeb(list, q) {
    var kw = kwList(String(q || "").replace(/\u200c/g, " ")).map(norm).filter(Boolean);
    var arr = (list || []).slice();
    if (!kw.length) return arr;
    var scored = arr.map(function (r, i) {
      var t = norm(r.title);
      var s = norm(r.snippet || "");
      var n = 0;
      kw.forEach(function (w) {
        if (t.indexOf(w) >= 0) n += 3;
        else if (s.indexOf(w) >= 0) n += 1;
      });
      return { r: r, s: n, i: i };
    });
    var good = scored.filter(function (x) {
      return x.s > 0;
    });
    return (good.length ? good : scored)
      .sort(function (a, b) {
        return b.s - a.s || a.i - b.i;
      })
      .map(function (x) {
        return x.r;
      });
  }

  /* ------------------------------------------------------- متنِ منظوم */
  /* ویکی‌پدیا مقالهٔ نثر است و شعر ندارد؛ برای «شعرِ هفت‌خان رستم» هر چه
     بگردیم به «در منبع نیست» می‌رسیم. متنِ اصلی در ویکی‌نبشتهٔ فارسی است،
     صفحه‌به‌صفحه: «خوان اول: جنگ رخش با شیری». آن‌جا را می‌خوانیم. */
  var WS = "wikisource";

  function wsSearch(q) {
    return wikiSearch(q, "fa", WS);
  }

  function wsPage(title) {
    return wikiPage(title, "fa", WS);
  }

  /* گنجور متنِ کاملِ شعرهای شاعران را در پاسخ جست‌وجو می‌دهد و برای شعرهای
     مشخص، جایگزین مطمئن‌تری از نتیجه‌های پراکندهٔ موتورهای عمومی است. این
     مسیر کلید نمی‌خواهد و فقط برای محتوای شعرِ فارسی استفاده می‌شود. */
  var POET_IDS = {
    حافظ: 2,
    "حافظ شیرازی": 2,
    سعدی: 7,
    "سعدی شیرازی": 7,
    مولانا: 5,
    مولوی: 5,
    "مولانا جلال‌الدین": 5,
    فردوسی: 4,
    خیام: 3,
    عطار: 9,
    نظامی: 6,
    باباطاهر: 28,
    "پروین اعتصامی": 8
  };

  function poetIdOf(q) {
    var t = norm(q).replace(/\s+/g, " ");
    var names = Object.keys(POET_IDS).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < names.length; i++) {
      if (t.indexOf(norm(names[i])) >= 0) return POET_IDS[names[i]];
    }
    return 0;
  }

  function poemKey(t) {
    return compact(t.replace(/[\u064b-\u065fـ،؟!]/g, "").replace(/[آأإ]/g, "ا"));
  }

  async function findGanjoor(query, signal) {
    var id = poetIdOf(query);
    var term = query;
    Object.keys(POET_IDS).sort(function(a,b){return b.length-a.length;}).forEach(function(name) {
      term = term.replace(new RegExp("(^|\\s)" + name + "(?=\\s|$)", "g"), " ");
    });
    term = term.trim().replace(/\s+/g, " ");
    var api = "https://api.ganjoor.net/api/ganjoor/";
    async function read(url, options) {
      var requestCtl = new AbortController();
      var stop = function () { requestCtl.abort(); };
      var timer = setTimeout(stop, 7000);
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
      if (signal && signal.addEventListener) signal.addEventListener("abort", stop, { once: true });
      try {
        var r = await fetch(url, Object.assign({}, options, { signal: requestCtl.signal }));
        return r.ok ? await r.json() : null;
      } catch (e) {
        if (signal.aborted) throw e;
        return null;
      } finally {
        clearTimeout(timer);
        if (signal && signal.removeEventListener) signal.removeEventListener("abort", stop);
      }
    }
    var n = term.replace(/^شماره\s*/, "").replace(/[۰-۹]/g,function(d){return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);});
    var numbered = /^\d+$/.test(n);
    function match(p, google) {
      if (!p || !p.plainText || !/^\/[\w/-]+\/sh\d+$/.test(p.fullUrl)) return;
      if (id && poetIdOf(p.fullTitle.split("»")[0]) !== id) return;
      var lines = p.plainText.trim().split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean);
      if (lines.length < 2 || lines.some(function(l){return l.length > 110;})) return;
      if (numbered && !p.fullUrl.endsWith("/sh"+n)) return;
      if (term && !numbered && !poemKey(p.fullTitle + " " + p.plainText).includes(poemKey(term))) return;
      return {title:p.fullTitle, url:"https://ganjoor.net"+p.fullUrl, extract:lines.join("\n"),
              via:google ? "گوگل و گنجور" : "گنجور"};
    }
    if (location.protocol !== "file:") {
      var links = await read(ROOT + "api/poetry", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({q:query})});
      if (Array.isArray(links)) {
        for (var link of links.filter(function(x){return /^https:\/\/ganjoor\.net\/[\w/-]+\/sh\d+([?#]|$)/.test(x);}).slice(0,2)) {
          var hit = match(await read(api+"poem?url="+encodeURIComponent(new URL(link).pathname)), true);
          if (hit) return hit;
        }
      }
    }
    var collections = {2:"hafez/ghazal", 5:"moulavi/shams/ghazalsh", 7:"saadi/divan/ghazals",3:"khayyam/robaee"};
    if (collections[id] && (!term || numbered)) {
      return match(await read(api+"poem?url=/"+collections[id]+"/sh"+(n || 1)));
    }
    var results = await read(api+"poems/search?PageNumber=1&PageSize=10&Term="+encodeURIComponent(term || "عشق")+(id?"&PoetId="+id:""));
    if (Array.isArray(results)) return results.map(function(p){return match(p,false);}).find(Boolean);
  }

  /* خطِ کوتاهِ پیاپی نشانهٔ بیت است؛ نثر خطِ بلند دارد. با این سنجه، صفحهٔ
     نثرِ ویکی‌نبشته («شعر نو») به‌اشتباه منبعِ شعر نمی‌شود. */
  function looksVerse(text) {
    var lines = String(text || "")
      .split(/\n+/)
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean);
    if (lines.length < 8) return false;
    var short = lines.filter(function (l) {
      return l.length <= 70;
    }).length;
    return short / lines.length >= 0.6;
  }

  function isVerseIndex(title) {
    var raw = String(title || "");
    var tail = norm(raw.split("/").pop());
    if (raw.indexOf("/") < 0 && /^(دیوان|کلیات|مثنوی معنوی|بوستان|گلستان)( |$)/.test(tail)) return true;
    return /^(رساله|مقدمه|فهرست|باب|بخش|مقاله|شرح|توضیح|پیشگفتار|پیش گفتار)( |$)/.test(tail);
  }

  /* «خان اول» و «اوّل» یکی‌اند؛ تشدید و اعراب را برمی‌داریم */
  var ORD_WORDS = "اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم".split(" ");

  function ordinalOf(q) {
    var t = String(q || "")
      .replace(/[\u064b-\u0652\u0640]/g, "")
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک");
    for (var i = 0; i < ORD_WORDS.length; i++) {
      /* «خان اولش» هم شمارهٔ اول است */
      if (new RegExp("(^|\\s)" + ORD_WORDS[i] + "(ش|اش|مان|تان|شان)?($|\\s)").test(t)) return ORD_WORDS[i];
    }
    return "";
  }

  /* عبارتِ منظوم: «هفت خان رستم» در متنِ کلاسیک «هفت خوان رستم» نوشته می‌شود */
  function verseQuery(q) {
    var t = norm(q.replace(/[\u064b-\u065fـ،؟]/g,"").replace(/\u200c/g," "));
    t = t.replace(/^(?:از )?گوگل\s+/, "").replace(/^(?:لطفا )?(?:برام )?(?:پیدا کن|جستجو کن|سرچ کن)\s+/, "");
    if (/هفت\s*خ[وا]+ن|(?:خان|خوان)\s*(?:اول|دوم|سوم|چهارم|پنجم|ششم|هفتم)/.test(t)) return ["هفت خوان رستم"];
    t = t.replace(/^(?:(?:لطفا|میشه|میتونی|می خوام|میخوام|برای من|برام|بهم|یه|یک|شعر[یش]?|متن|کامل|غزلی?|رباعی|دوبیتی|ابیات|بیت|از|درباره|در مورد|گوگل|پیدا کن)\s+)+/,"")
      .replace(/\s+(?:از گوگل|توی گوگل|در گوگل)\s+.*$/, "")
      .replace(/(?:^|\s)(?:رو|را|برام|بهم|برایم|بفرست\w*|بگو|بنویس|بده|ارسال کن|پیدا کن|معنی کن|لطفا|از گوگل)(?:\s|$).*$/,"")
      .replace(/\s+(?:درباره|در مورد|از)\s+/g," ").trim();
    return t && !/^(شعر[یش]?|غزل|رباعی|دوبیتی)$/.test(t) ? [t] : [];
  }

  /* سرآیندِ صفحهٔ ویکی‌نبشته («→ پیغامِ کاوس…»، «←»، شمارهٔ برگه) بالای شعر است
     و چکیدهٔ منبع را به آشغال تبدیل می‌کند. اولین خطی که « / » دارد خودِ بیت است. */
  function verseHead(text) {
    var lines = String(text || "")
      .split(/\n+/)
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean);
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf(" / ") >= 0) return clip(lines.slice(i, i + 2).join(" · "), 200);
    }
    return clip(lines.join(" "), 160);
  }

  /* از فهرستِ جست‌وجو، صفحه‌ای که واقعاً همین کار است.
     ترتیبِ خودِ ویکی‌نبشته خوب است، پس فقط دو چیز را تصحیح می‌کنیم:
     عنوان باید واژه‌ای از عبارت را داشته باشد، و اگر شمارهٔ بخش خواسته شده
     («خوان سوم») همان صفحه اولویت دارد.
     شمارهٔ بخش در **سؤالِ کاربر** است نه در عبارتِ جست‌وجو، پس `ask` جدا می‌آید. */
  function pickVersePage(list, q, ask, fb) {
    if (!list || !list.length) return null;
    var kw = kwList(q)
      .map(norm)
      .filter(function (w) {
        return w && !GENERIC[w];
      });
    var ok = list.filter(function (r) {
      var t = norm(r.title);
      return kw.some(function (w) {
        return t.indexOf(w) >= 0;
      });
    });
    if (!ok.length) return null;
    /* شمارهٔ خوان را اول از خودِ همین سؤال بگیر. در پیگیری («خان سومش رو بنویس»)
       زمینهٔ نوبتِ قبل هم «خان اول» را دارد و اگر اول آن خوانده شود، همیشه
       خوان اول برمی‌گردد. ترتیبِ fallback: سؤال، نوبتِ قبل، عبارتِ جست‌وجو. */
    var ord = ordinalOf(ask || "") || ordinalOf(fb || "") || ordinalOf(q);
    if (ord) {
      var hit = ok.filter(function (r) {
        return norm(r.title).indexOf(ord) >= 0;
      })[0];
      if (hit) return hit;
    }
    return ok[0];
  }

  function versePages(list, q, ask, fb) {
    var khan = q === "هفت خوان رستم";
    var ord = ordinalOf(ask) || ordinalOf(fb) || "اول";
    return list.filter(function(r) {
      if (isVerseIndex(r.title)) return false;
      if (khan) return /شاهنامه/.test(r.title) && poemKey(r.title).includes(poemKey("خوان "+ord));
      return poemKey(r.title).includes(poemKey(q));
    }).slice(0,3);
  }

  /* ماشین‌حسابِ قطعی: عبارت را می‌خواند، نه eval */
  function calc(src) {
    /* نامِ پارامتر عمداً src است: تابعِ داخلیِ expr آن را سایه می‌انداخت
       و ماشین‌حساب به‌جای عبارت، سورسِ خودش را توکن می‌کرد. */
    var s = String(src)
      .replace(/[۰-۹]/g, function (d) {
        return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
      })
      .replace(/[٠-٩]/g, function (d) {
        return "٠١٢٣٤٥٦٧٨٩".indexOf(d);
      })
      .replace(/[×∗]/g, "*")
      .replace(/[÷]/g, "/")
      .replace(/[−–—]/g, "-")
      .replace(/[٬,]/g, "")
      .replace(/٫/g, ".")
      .replace(/√/g, "sqrt")
      .replace(/π/g, "pi");

    var toks = [];
    var i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        var j = i;
        while (j < s.length && /[0-9.]/.test(s[j])) j++;
        /* نمادِ علمی: 1.6e-19 و 9.1E+31 */
        if (s[j] === "e" || s[j] === "E") {
          var k2 = j + 1;
          if (s[k2] === "+" || s[k2] === "-") k2++;
          if (/[0-9]/.test(s[k2] || "")) {
            while (k2 < s.length && /[0-9]/.test(s[k2])) k2++;
            j = k2;
          }
        }
        var num = parseFloat(s.slice(i, j));
        if (isNaN(num)) throw new Error("عددِ نامعتبر");
        toks.push({ t: "num", v: num });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        var k = i;
        while (k < s.length && /[a-zA-Z]/.test(s[k])) k++;
        toks.push({ t: "id", v: s.slice(i, k).toLowerCase() });
        i = k;
        continue;
      }
      if ("+-*/^%()".indexOf(ch) >= 0) {
        toks.push({ t: ch });
        i++;
        continue;
      }
      throw new Error("نویسهٔ ناشناس: " + ch);
    }

    var p = 0;
    var FN = {
      sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs,
      log: function (x) { return Math.log(x) / Math.LN10; },
      ln: Math.log, exp: Math.exp, round: Math.round, floor: Math.floor, ceil: Math.ceil
    };

    function peek() {
      return toks[p];
    }

    function eat(t) {
      if (toks[p] && toks[p].t === t) {
        p++;
        return true;
      }
      return false;
    }

    function expr() {
      var v = term();
      for (;;) {
        if (eat("+")) v += term();
        else if (eat("-")) v -= term();
        else return v;
      }
    }

    function term() {
      var v = unary();
      for (;;) {
        if (eat("*")) v *= unary();
        else if (eat("/")) v /= unary();
        else if (eat("%")) v %= unary();
        else return v;
      }
    }

    function unary() {
      if (eat("-")) return -unary();
      if (eat("+")) return unary();
      return power();
    }

    function power() {
      var base = atom();
      if (eat("^")) return Math.pow(base, unary());
      return base;
    }

    function atom() {
      var tk = peek();
      if (!tk) throw new Error("عبارت ناتمام است");
      if (tk.t === "num") {
        p++;
        return tk.v;
      }
      if (tk.t === "(") {
        p++;
        var v = expr();
        if (!eat(")")) throw new Error("پرانتز بسته نشده");
        return v;
      }
      if (tk.t === "id") {
        p++;
        if (tk.v === "pi") return Math.PI;
        if (tk.v === "e") return Math.E;
        var fn = FN[tk.v];
        if (!fn) throw new Error("تابعِ ناشناس: " + tk.v);
        if (!eat("(")) throw new Error("بعد از " + tk.v + " پرانتز لازم است");
        var a = expr();
        if (!eat(")")) throw new Error("پرانتز بسته نشده");
        return fn(a);
      }
      throw new Error("عبارتِ ناخوانا");
    }

    var out = expr();
    if (p < toks.length) throw new Error("بخشِ اضافه در عبارت");
    if (!isFinite(out)) throw new Error("نتیجهٔ نامعتبر");
    var num = Math.abs(out) >= 1e15 || (out !== 0 && Math.abs(out) < 1e-9) ? out.toExponential(6) : String(Number(out.toPrecision(12)));
    return num;
  }

  /* ---------------------------------------------------------------- حالت */

  var MAX_SESSIONS = 20;
  var MAX_TURNS = 14;

  var state = {
    turns: [],
    sessions: [],
    current: null,
    depth: 2,
    web: true,
    busy: false,
    ctl: null,
    seq: 0
  };

  var sling = null;

  /* --------------------------------------------------------------- رندر */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function thinkRow() {
    var row = el("div", "yv-think");
    var lattice = window.createLattice({
      label: "در حال فکر کردن",
      /* تنها یک برچسب: همین، متنِ گامِ جاری را هم حمل می‌کند */
      doneLabel: "انجام شد در",
      errorLabel: "ناموفق پس از",
      pattern: "orbit",
      grid: 3,
      shape: "round",
      cellSize: 7,
      gap: 3,
      fontSize: 13,
      step: 90,
      idleOpacity: 0.18,
      format: faTime,
      say: function (ds) {
        return faTime(ds);
      }
    });
    row.appendChild(lattice.node);
    var note = el("span", "yv-think__note", "");
    row.appendChild(note);
    return { row: row, lattice: lattice, note: note };
  }

  function stepsBlock(steps) {
    var d = el("details", "yv-steps");
    d.appendChild(el("summary", null, "مراحلِ کار (" + toFa(steps.length) + ")"));
    var ol = el("ol", "yv-steps__list");
    steps.forEach(function (s) {
      var li = el("li", "yv-step");
      li.appendChild(el("span", "yv-step__k", s.kind));
      var t = el("span", "yv-step__t");
      t.innerHTML = "<b>" + escapeHtml(s.title) + "</b>" + (s.thought ? " — " + escapeHtml(s.thought) : "");
      if (s.result) t.appendChild(el("span", "yv-step__r", s.result));
      li.appendChild(t);
      ol.appendChild(li);
    });
    d.appendChild(ol);
    return d;
  }

  function sourcesBlock(sources) {
    var wrap = el("div", "yv-sources");
    wrap.appendChild(el("p", "yv-sources__title", "منابع"));
    var ol = el("ol");
    sources.forEach(function (s, i) {
      var li = el("li", "yv-src");
      li.id = "yv-src-" + (i + 1);
      var body = el("div");
      var a = el("a", null, s.title);
      a.href = s.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      body.appendChild(a);
      if (s.verse) body.appendChild(el("small", "yv-src__verse", "متنِ منظومِ اصلی"));
      if (s.snippet) body.appendChild(el("small", null, clip(s.snippet, 150)));
      li.appendChild(body);
      ol.appendChild(li);
    });
    wrap.appendChild(ol);
    return wrap;
  }

  function addUser(text) {
    var m = el("div", "yv-msg yv-msg--user");
    m.appendChild(el("div", "yv-bubble", text));
    $("yvThread").appendChild(m);
    $("yvEmpty").hidden = true;
  }

  function botShell() {
    var m = el("div", "yv-msg yv-msg--bot");
    var card = el("div", "yv-bot");
    var th = thinkRow();
    card.appendChild(th.row);
    m.appendChild(card);
    $("yvThread").appendChild(m);
    return { msg: m, card: card, think: th, answer: null };
  }

  /* ---------------------------------------------------------------- ذخیره */

  function uid() {
    return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function findSession(id) {
    for (var i = 0; i < state.sessions.length; i++) {
      if (state.sessions[i].id === id) return state.sessions[i];
    }
    return null;
  }

  function sessionTitle(s) {
    var first = s && s.turns && s.turns[0];
    var t = first && first.q ? String(first.q) : "";
    return t ? clip(t, 64) : "گفتگوی تازه";
  }

  /* گفتگو تا اولین سؤال ساخته نمی‌شود، وگرنه فهرست پر از قلمِ خالی می‌شد */
  function ensureSession() {
    var cur = state.current ? findSession(state.current) : null;
    if (cur) {
      state.turns = cur.turns;
      return cur;
    }
    cur = { id: uid(), at: Date.now(), turns: state.turns };
    state.sessions.unshift(cur);
    state.current = cur.id;
    return cur;
  }

  function relTime(at) {
    var d = Math.max(0, Date.now() - (at || 0));
    if (d < 60000) return "همین حالا";
    var m = Math.round(d / 60000);
    if (m < 60) return toFa(m) + " دقیقه پیش";
    var h = Math.round(m / 60);
    if (h < 24) return toFa(h) + " ساعت پیش";
    var days = Math.round(h / 24);
    if (days === 1) return "دیروز";
    if (days < 7) return toFa(days) + " روز پیش";
    var dt = new Date(at);
    try {
      return toFa(
        new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long" }).format(dt)
      );
    } catch (e) {
      return toFa(days) + " روز پیش";
    }
  }

  function save() {
    try {
      var cur = state.current ? findSession(state.current) : null;
      if (cur) cur.turns = state.turns.slice(-MAX_TURNS);
      var data = {
        v: 2,
        depth: state.depth,
        web: state.web,
        current: state.current,
        sessions: state.sessions
          .filter(function (s) {
            return s && s.turns && s.turns.length;
          })
          .slice(0, MAX_SESSIONS)
      };
      localStorage.setItem(STORE, JSON.stringify(data));
    } catch (e) {
      /* سهمیه پر است؛ بی‌صدا رد شو */
    }
  }

  function paintTurns(turns) {
    $("yvThread").innerHTML = "";
    $("yvEmpty").hidden = !!(turns && turns.length);
    (turns || []).forEach(function (t) {
      addUser(t.q);
      var shell = botShell();
      shell.think.lattice.setStatus(t.error ? "error" : "done");
      shell.think.lattice.setElapsed((t.ms || 0) / 1000);
      shell.think.note.textContent =
        t.sources && t.sources.length ? toFa(t.sources.length) + " منبع" : "بدونِ منبع";
      if (t.steps && t.steps.length) shell.card.appendChild(stepsBlock(t.steps));
      var a = el("div", "yv-answer");
      a.innerHTML = md(t.answer || "", (t.sources || []).length);
      shell.card.appendChild(a);
      if (t.sources && t.sources.length) shell.card.appendChild(sourcesBlock(t.sources));
      if (t.error) shell.card.appendChild(el("div", "yv-fail", t.error));
    });
  }

  function restore() {
    var raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(STORE) || "null");
    } catch (e) {
      raw = null;
    }

    /* جست‌وجوی وب همیشه روشن است؛ حالتِ ذخیره‌شدهٔ قبلی (خاموش) نادیده گرفته می‌شود */
    state.web = true;

    if (raw) {
      state.depth = raw.depth === 5 ? 5 : 2;

      var sessions = [];
      if (Array.isArray(raw.sessions)) {
        raw.sessions.forEach(function (s) {
          if (!s || !Array.isArray(s.turns) || !s.turns.length) return;
          sessions.push({ id: s.id || uid(), at: s.at || Date.now(), turns: s.turns });
        });
      } else if (Array.isArray(raw.turns) && raw.turns.length) {
        /* نسخهٔ ۱ فقط یک گفتگو داشت؛ همان یک‌تا به فهرست منتقل می‌شود */
        sessions.push({ id: uid(), at: raw.at || Date.now(), turns: raw.turns });
      }
      state.sessions = sessions;
    }

    $("yvWeb").checked = state.web;
    paintDepth();

    var pick = (state.current && findSession(state.current)) || state.sessions[0] || null;
    if (pick) {
      state.current = pick.id;
      state.turns = pick.turns;
      paintTurns(pick.turns);
      scrollEnd();
    }
    paintHistory();
  }

  /* ------------------------------------------------------------- تاریخچه */

  function paintHistory() {
    var list = $("yvHistList");
    if (!list) return;
    list.innerHTML = "";

    var n = state.sessions.length;
    var badge = $("yvHistCount");
    badge.hidden = !n;
    badge.textContent = toFa(n);

    if (!n) {
      list.appendChild(
        el("p", "yv-hist__empty", "هنوز گفتگویی ذخیره نشده. اولین سؤال را بپرس تا این‌جا بنشیند.")
      );
      return;
    }

    state.sessions.forEach(function (s) {
      var item = el("div", "yv-hist__item" + (s.id === state.current ? " is-current" : ""));

      var open = el("button", "yv-hist__open");
      open.type = "button";
      open.appendChild(el("span", "yv-hist__t", sessionTitle(s)));
      open.appendChild(
        el("span", "yv-hist__m", toFa(s.turns.length) + " پرسش · " + relTime(s.at))
      );
      open.addEventListener("click", function () {
        openSession(s.id);
      });

      var del = el("button", "yv-hist__del", "×");
      del.type = "button";
      del.setAttribute("aria-label", "حذفِ «" + sessionTitle(s) + "»");
      del.addEventListener("click", function (e) {
        e.stopPropagation();
        deleteSession(s.id);
      });

      item.appendChild(open);
      item.appendChild(del);
      list.appendChild(item);
    });
  }

  function openSession(id) {
    var s = findSession(id);
    if (!s) return;
    if (state.busy && state.ctl) state.ctl.abort();
    state.current = id;
    state.turns = s.turns;
    paintTurns(s.turns);
    paintHistory();
    save();
    closeHistory();
    scrollEnd();
    $("yvInput").focus();
  }

  function deleteSession(id) {
    state.sessions = state.sessions.filter(function (s) {
      return s.id !== id;
    });
    if (state.current === id) {
      var next = state.sessions[0] || null;
      state.current = next ? next.id : null;
      state.turns = next ? next.turns : [];
      paintTurns(state.turns);
    }
    paintHistory();
    save();
  }

  function newSession() {
    if (state.busy && state.ctl) state.ctl.abort();
    state.current = null;
    state.turns = [];
    paintTurns([]);
    paintHistory();
    save();
    closeHistory();
    $("yvInput").focus();
  }

  function openHistory() {
    $("yvHist").hidden = false;
    document.body.classList.add("is-hist");
    $("yvHistBtn").setAttribute("aria-expanded", "true");
    paintHistory();
    $("yvHistPanel").focus();
  }

  function closeHistory() {
    if ($("yvHist").hidden) return;
    $("yvHist").hidden = true;
    document.body.classList.remove("is-hist");
    $("yvHistBtn").setAttribute("aria-expanded", "false");
  }

  function scrollEnd() {
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }

  /* --------------------------------------------------------------- هارنس */

  function systemPlanner(depth, web) {
    return (
      "تو دستیارِ حلِ مسئلهٔ «خردیار» هستی. به فارسی فکر کن و «thought» را فارسی بنویس.\n" +
      "برای هر سؤال، اول نقشه می‌کشی و بعد ابزار را صدا می‌زنی. حداکثر " +
      depth +
      " گام.\n\n" +
      "ابزارها:\n" +
      (web
        ? '- search: جست‌وجو در گوگل (وب). {"action":"search","query":"عبارتِ کوتاه"}\n' +
          '- open: خواندنِ متنِ یک نتیجه. {"action":"open","title":"عنوانِ دقیقِ نتیجه"}\n'
        : "") +
      '- calc: محاسبهٔ قطعی. {"action":"calc","expr":"(1.6e-19)/(9.1e-31)"}\n' +
      '- answer: وقتی داده کافی داری. {"action":"answer"}\n\n' +
      "قواعد:\n" +
      "۱) برای هر عدد و فرمول از calc استفاده کن؛ حسابِ ذهنی ممنوع.\n" +
      "۲) برای هر سؤالِ اطلاعاتی، خبری یا دانشِ عمومی — حتی اگر پاسخ را می‌دانی — اول search کن (جست‌وجوی گوگل) و بعد answer بزن.\n" +
      "۳) اگر نتیجهٔ جست‌وجو بی‌ربط بود، یک بار با عبارتِ دیگر امتحان کن، بعد answer بزن.\n" +
      "۴) اگر سؤال اصلاً به ابزار نیاز ندارد (مثلِ سلام یا محاسبهٔ محض)، همان گامِ اول answer.\n" +
      "۵) خروجی فقط یک آبجکتِ JSON، بدونِ متنِ اضافه و بدونِ ```."
    );
  }

  function planMessages(question, steps, sources, depth, web) {
    var trace = steps.length
      ? steps
          .map(function (s, i) {
            return i + 1 + ") " + s.kind + " «" + s.title + "» → " + (s.result || "—");
          })
          .join("\n")
      : "هنوز هیچ ابزاری صدا زده نشده.";
    var srcs = sources.length
      ? sources
          .map(function (s, i) {
            return "[" + (i + 1) + "] " + s.title + " — " + clip(s.snippet, 120);
          })
          .join("\n")
      : "—";

    return [
      { role: "system", content: systemPlanner(depth, web) },
      {
        role: "user",
        content:
          "سؤال:\n" +
          question +
          "\n\nگام‌های تا اینجا:\n" +
          trace +
          "\n\nمنابع:\n" +
          srcs +
          "\n\nحالا تصمیمِ گامِ بعد را بده."
      }
    ];
  }

  function parseAction(txt) {
    var s = String(txt || "").trim();
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    if (fence) s = fence[1].trim();
    var a = s.indexOf("{");
    var b = s.lastIndexOf("}");
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    try {
      return JSON.parse(s);
    } catch (e) {
      return null;
    }
  }

  function systemAnswer(depth) {
    return (
      "تو پاسخ‌دهندهٔ «خردیار» هستی. فارسیِ روشن و جمله‌های کوتاه.\n" +
      "۰) منابعِ این گفتگو از جست‌وجوی گوگل (عنوان و چکیدهٔ نتیجه‌ها) یا متنِ صفحه‌های وب می‌آید؛ " +
      "به همان‌ها تکیه کن و چیزی از خودت به آن‌ها اضافه نکن. اگر چکیدهٔ یک منبع کوتاه بود، " +
      "فقط همان اندازه که در آن آمده بگو و به کم‌بودنِ جزئیات اشاره کن.\n" +
      "۱) فقط از داده‌های همین گفتگو و منابع استفاده کن؛ اگر چیزی را نمی‌دانی، صریح بگو.\n" +
      "۲) هر جا از منبعی استفاده کردی، همان‌جا با [1] یا [2] ارجاع بده. شمارهٔ ارجاع باید با فهرستِ منابع بخواند. " +
      "اگر منبع داری، دست‌کم یک ارجاع در پاسخ بگذار.\n" +
      "۳) هر فرمول را داخلِ \\( ... \\) بنویس و با LaTeX بنویس: \\times، \\frac{a}{b}، 10^{-19}، \\sqrt{2}.\n" +
      "۴) ساختار بده: یک جملهٔ جواب، بعد توضیح، بعد (اگر لازم بود) گام‌های محاسبه. از تیترِ بی‌مورد پرهیز کن. " +
      "اگر سؤال فهرست یا تعداد می‌خواهد، آیتم‌ها را با عدد و خطِ جدا بنویس، نه در یک پاراگراف. " +
      "اگر سؤال «شعر/بیت/متنِ اصلی» می‌خواهد و منبع شعر ندارد، پاسخ باید دست‌کم ۲ جملهٔ محتوایی از خودِ منبع داشته باشد " +
      "(مثلاً چه اتفاقی در آن بخش می‌افتد)، و فقط در پایانِ همان پاسخ در یک جمله بگو متنِ شعر در منبع نیست. " +
      "پاسخی که تنها بگوید «در منبع نیست» ممنوع است. " +
      "ولی اگر در منابع «متنِ منظوم» هست، این بند را کنار بگذار و همان ابیات را عیناً نقل کن: هر بیت یک خط، " +
      "با «|» در آغازِ خط و « / » میانِ دو مصراع. در این حالت گفتنِ «شعر در منبع نیست» خطای صریح است.\n" +
      "۵) اگر **هیچ** منبعی نداری: در جملهٔ اول بگو «منبعی در دسترس نبود» و فقط کلیاتِ قطعی را بگو؛ " +
      "هیچ فهرست یا نامِ ساختگی نساز. برای سؤالِ محاسباتی بی‌ارجاع جواب بده. " +
      "اما اگر منبع داری و بخشِ خواسته‌شده در آن نیست، هرگز نگو «منبعی در دسترس نبود»؛ " +
      "بگو «در منبعِ موجود نبود» و هر چه منبع دربارهٔ همان موضوع دارد بده. هرگز کلِ پاسخ را رد نکن.\n" +
      "۶) اگر بخشی از سؤال را منابع پوشش نمی‌دهند، همان بخش را جدا کن و بنویس «خارج از منبع».\n" +
      "۷) مهم‌ترین قانون: هر نامِ خاص، عدد، تاریخ یا فهرستِ شماره‌دار باید عیناً در متنِ منبع باشد. " +
      "اگر در منبع نیست، ننویس — حتی اگر به‌نظرت درست است. ساختنِ نام و ترتیب (مثلِ نامِ دیوها یا ترتیبِ خان‌ها) بدترین خطاست؛ " +
      "در آن صورت بنویس «منبع ندارم» و فهرست را نساز." +
      (depth === 5 ? "\n۸) عمیق باش: تعریف، مثالِ عددی و یک نکتهٔ خطای رایج." : "")
    );
  }

  function answerMessages(question, steps, sources, depth, history, topic) {
    var verseIdx = -1;
    sources.forEach(function (s, i) {
      if (s.verse && verseIdx < 0) verseIdx = i;
    });

    var srcs = sources.length
      ? sources
          .map(function (s, i) {
            /* متنِ منظوم را نمی‌بریم: bestWindow وسطِ شعر را می‌برد و بیت‌ها
               از هم می‌گسلند. صفحهٔ یک خوان حدودِ ۲۵۰۰ نویسه است. */
            var body = s.verse
              ? clip(s.extract, 5200)
              : s.extract
              ? bestWindow(s.extract, topic || question, 3200)
              : s.snippet || "";
            var cut = s.extract && s.extract.length > body.length ? "\n(بخشِ مرتبط از متنِ بلندتر)" : "";
            return "[" + (i + 1) + "] " + s.title + (s.verse ? " (متنِ منظوم)" : "") + "\n" + body + cut;
          })
          .join("\n\n")
      : "منبعی جمع نشد.";

    var findings = steps
      .filter(function (s) {
        return s.kind === "محاسبه";
      })
      .map(function (s) {
        return "محاسبه: " + s.title + " = " + s.result;
      })
      .join("\n");

    var msgs = [{ role: "system", content: systemAnswer(depth) }];
    if (history && history.length) {
      msgs.push({
        role: "user",
        content: "پیشینهٔ گفتگو (فقط برای زمینه):\n" + history.join("\n") + "\n\n(به این بخش ارجاع نده.)"
      });
      msgs.push({ role: "assistant", content: "فهمیدم." });
    }
    msgs.push({
      role: "user",
      content:
        "سؤال:\n" +
        question +
        "\n\nمنابع:\n" +
        srcs +
        (sources.length
          ? ""
          : "\n\n(هیچ منبعی جمع نشد. اگر پاسخ فهرست یا نامِ مشخص لازم دارد، بنویس که منبع نداری و فهرست نساز.)") +
        (findings ? "\n\nنتیجهٔ محاسبه‌ها (قطعی، از ابزار):\n" + findings : "") +
        (verseIdx >= 0
          ? "\n\n(منبعِ [" +
            (verseIdx + 1) +
            "] متنِ منظومِ اصلی است. ابیات را عیناً و بدونِ بازنویسی از همان متن نقل کن: " +
            "هر بیت در یک خطِ جدا، ابتدای هر خط یک «|»، و دو مصراعِ یک بیت با « / » جدا شوند. " +
            "دست‌کم چهار بیت نقل کن. با یک جملهٔ کوتاه شروع کن که این ابیات کدام بخش است و همان‌جا [ " +
            (verseIdx + 1) +
            "] را بگذار. " +
            "بعد از ابیات، در ۱ تا ۲ جمله به نثرِ امروزی بگو در این ابیات چه می‌گذرد؛ این خلاصه را بر پایهٔ همان بیت‌هایی بگو که نقل کردی، نه حدس از ادامهٔ داستان. " +
            "در خلاصه فقط رویدادهایی را بگو که در متنِ منبع آمده و همان ترتیب را نگه دار؛ " +
            "دو روایتِ متناقض نساز (مثلاً نگو هم رخش شیر را کشت و هم رستم) و کسی را که در متن انجام‌دهندهٔ کار است عوض نکن. " +
            "اگر معنیِ بیت‌ها را مطمئن نمی‌دانی، خلاصه را کوتاه کن یا ننویس؛ حدس و جزئیاتِ ساختگی ممنوع. " +
            "واژه‌به‌واژه معنی نکن و برای واژه‌ها ریشه و معنیِ حدسی نساز؛ اگر معنیِ واژه‌ای را از منبع نمی‌دانی، درباره‌اش حرف نزن. " +
            "اگر سؤال شمارهٔ بخش را نگفته بود و منبع فقط یک بخش است، در پایان یک جمله بگو بخش‌های دیگر هم منبعِ جدا دارند. " +
            "هرگز نگو «شعر در منبع نیست» وقتی متنِ منظوم در اختیار داری.)"
          : sources.length && wantsVerse(question)
          ? "\n\n(این سؤال شعر می‌خواهد و منبعِ منظوم پیدا نشد. اگر شعر در منابع نیست، داستانِ همان بخش را در ۲ تا ۴ جمله از منبع خلاصه کن و در پایان بگو شعر در منبع نیست.)"
          : "") +
        "\n\nپاسخ را بنویس."
    });
    return msgs;
  }

  function historyLines() {
    return state.turns
      .slice(-3)
      .map(function (t) {
        return "پرسش: " + clip(t.q, 160) + " / پاسخ: " + clip(t.answer, 240);
      });
  }

  /* ------------------------------------------------------------ اجرای کار */

  /* واژه‌هایی که به نوبتِ قبل ارجاع می‌دهند، نه به یک موضوعِ تازه */
  var REFER = {};
  (
    "شعرش شعرشان شعرش را پاسخش جوابش پاسخ جواب ادامه ادامه‌اش بیشتر کامل‌تر کاملتر " +
    "بفرست بفرستش بگو بنویس کدام کدامش مثال خلاصه توضیح شرح دوباره بقیه همان همین " +
    "این آن آنها آن‌ها اشاره بالا قبلی"
  )
    .split(/\s+/)
    .forEach(function (w) {
      if (w) REFER[w] = 1;
    });

  /* «شعرش رو بفرست» بی نوبتِ قبل بی‌معناست؛ ولی «هفت خان رستم» خودش موضوع دارد */
  function isFollowUp(q) {
    var words = tokensOf(q)
      .filter(function (t) {
        return t.content || t.num;
      })
      .map(function (t) {
        return norm(t.w);
      })
      .filter(Boolean);
    if (!words.length) return true;
    return words.every(function (w) {
      return REFER[w] || w.length <= 2;
    });
  }

  function solve(question, shell) {
    var prev = state.turns[state.turns.length - 1];

    /* آیا نوبتِ قبل متنِ منظوم داشت؟ */
    var prevVerse = !!(prev && prev.sources && prev.sources.some(function (s) {
      return s.verse;
    }));

    /* «خان سومش رو بنویس» خودش نامِ اثر را ندارد، ولی وقتی نوبتِ قبل منظوم
       بوده بی‌ابهام است: همان اثر، خوانِ دیگر. بدونِ این، عبارتِ جست‌وجو
       «خان سومش» می‌شد و نتیجه پرت. */
    var oldPoem = prevVerse && prev.sources.find(function(s){return s.verse;});
    var khanNext = !!(oldPoem && /شاهنامه/.test(oldPoem.title) && ordinalOf(question) && !poetIdOf(question));
    var another = oldPoem && !poetIdOf(question) && /^(?:یه |یک )?(?:شعر |غزل |یکی |یه دونه )?(?:دیگه|دیگر|بعدی)(?:\s|$)/.test(norm(question));
    var follow = !!(prev && prev.q && (isFollowUp(question) || khanNext || another));
    var ctxQ = oldPoem ? oldPoem.title : prev ? prev.q : "";
    var topic = follow && ctxQ ? ctxQ + " " + question : question;
    var planQ = follow ? question + "\n(پرسشِ پیگیری است؛ زمینه: " + clip(ctxQ || question, 160) + ")" : question;

    /* آیا این نوبت متنِ منظوم می‌خواهد؟ سه راه:
       (۱) خودِ سؤال شعر/بیت/متن بخواهد، (۲) «خان اول/دوم…» گفته باشد
       (که در عمل یعنی همان ابیاتِ شاهنامه)، (۳) نوبتِ قبل شعر بوده و
       همین موضوع دوباره خواسته شده باشد («خان اولش رو بنویس»). */
    var verseWanted = /(?:^|[\s‌])(?:شعر[یش]?|اشعار|غزلی?|رباعی|ابیات|بیت|مصراع|دوبیتی|قصیده|مثنوی|چکامه)(?:[\s‌،؟]|$)/.test(question) ||
      /(?:خان|خوان)\s*(اول|دوم|سوم|چهارم|پنجم|ششم|هفتم)/.test(question) ||
      (prevVerse && follow) || (poetIdOf(question) && /بفرست|بخون|بنویس/.test(question));
    var direct = verseWanted && (state.web || another || /بفرست|پیدا کن/.test(question)) && !/چند|چطور|کدام|کدوم|کیه|آرایه|وزن|سروده|قافیه|ترجمه|معنی|معنا|تفسیر|تحلیل|شرح|توضیح|چیست|کیست|چرا|چگونه|تفاوت|بسرای|بساز/.test(question);

    var steps = [];
    var sources = [];
    var pending = [];
    var researched = false;
    var needSources = isCompare(topic) ? 2 : 1;
    var depth = state.depth;
    var maxSteps = depth;
    var started = Date.now();
    var lastTitle = "";

    state.ctl = new AbortController();
    var ctl = state.ctl;

    function setLabel(txt) {
      shell.think.lattice.setLabel(txt);
    }

    function addSource(item) {
      var found = sources.filter(function (s) {
        return s.url === item.url;
      })[0];
      if (found) return found;
      var s = {
        title: item.title,
        url: item.url,
        snippet: item.snippet || "",
        extract: item.extract || "",
        lang: item.lang || "",
        site: item.site || "wikipedia",
        wikiTitle: item.wikiTitle || "",
        engine: item.engine || item.source || ""
      };
      sources.push(s);
      return s;
    }

    function renderSteps() {
      var old = shell.card.querySelector(".yv-steps");
      if (old) old.parentNode.removeChild(old);
      if (!steps.length) return;
      var open = old ? old.open : true;
      var block = stepsBlock(steps);
      block.open = open;
      shell.card.insertBefore(block, shell.think.row.nextSibling);
    }

    function tool(action, args) {
      if (action === "calc") {
        var expr = String(args.expr || args.expression || "");
        var val;
        try {
          val = calc(expr);
        } catch (e) {
          val = "خطا: " + e.message;
        }
        steps.push({ kind: "محاسبه", title: clip(expr, 90), thought: "", result: val, calc: true });
        renderSteps();
        return Promise.resolve("نتیجهٔ محاسبه: " + val);
      }

      if (action === "search") {
        var q = String(args.query || args.q || "").trim();
        if (!q) return Promise.resolve("عبارتِ جست‌وجو خالی بود.");
        setLabel("جست‌وجو در گوگل: " + clip(q, 40));
        return webSearch(q)
          .then(function (web) {
            if (web.length) return { list: rankWeb(web, q), google: true };
            /* اگر سرورِ جست‌وجو در دسترس نبود، ویکی‌پدیا پشتیبان است */
            return wikiSearch(q, "fa")
              .catch(function () {
                return [];
              })
              .then(function (list) {
                if (list.length) return { list: list, google: false };
                return wikiSearch(q, "en")
                  .catch(function () {
                    return [];
                  })
                  .then(function (en) {
                    return { list: en, google: false };
                  });
              });
          })
          .then(function (res) {
            var list = (res && res.list) || [];
            var viaGoogle = !!(res && res.google);
            if (!list.length) {
              steps.push({ kind: "جست‌وجو", title: clip(q, 70), thought: "", result: "نتیجه‌ای پیدا نشد." });
              renderSteps();
              return "نتیجه‌ای پیدا نشد. با عبارتِ دیگری امتحان کن یا answer بزن.";
            }
            var rel = viaGoogle ? list : rankResults(list, q);
            var weak = !rel.length;
            if (!weak) {
              list = rel;
              list.forEach(function (r) {
                addSource(r);
              });
            } else {
              /* نتیجهٔ بی‌ربط نه منبع می‌شود نه در صفِ مطالعه می‌نشیند؛
                 وگرنه فهرستِ منابع پر می‌شود از «ابی» و «حمیرا» و «بیارجمند». */
            }
            lastTitle = list[0].title;
            steps.push({
              kind: "جست‌وجو",
              title: clip(q, 70),
              thought: viaGoogle ? "گوگل" : "",
              result:
                (weak ? "بی‌ربط · " : "") +
                list
                  .slice(0, weak ? 2 : 3)
                  .map(function (r) {
                    return r.title;
                  })
                  .join(" · ")
            });
            renderSteps();
            return (
              (weak ? "هیچ‌کدام با واژه‌های عبارت هم‌پوشانیِ روشنی نداشتند؛ عبارت را دقیق‌تر کن.\n" : "") +
              "نتایج:\n" +
              list
                .map(function (r, i) {
                  return i + 1 + ") " + r.title + " — " + r.snippet;
                })
                .join("\n")
            );
          })
          .catch(function (err) {
            if (err.name === "AbortError") throw err;
            steps.push({ kind: "جست‌وجو", title: clip(q, 70), thought: "", result: "جست‌وجو در دسترس نبود." });
            renderSteps();
            return "جست‌وجوی وب در دسترس نبود (شبکه یا CORS). بدونِ منبع ادامه بده و در پاسخ بگو منبع نداری.";
          });
      }

      if (action === "open") {
        var title = String(args.title || args.page || lastTitle || "").trim();
        if (!title) return Promise.resolve("عنوانی برای خواندن داده نشد.");
        setLabel("خواندنِ «" + clip(title, 34) + "»");
        var known =
          sources.concat(pending).filter(function (s) {
            return s && s.title === title;
          })[0] ||
          sources.concat(pending).filter(function (s) {
            return s && s.url === title;
          })[0] ||
          (/^https?:\/\//.test(title) ? { title: title, url: title } : null);
        var wikiSrc = !!(known && (known.wikiTitle || isWikiUrl(known.url)));
        /* نتیجهٔ گوگل که ویکی‌پدیا/ویکی‌نبشته نیست: متنش را سرور می‌خواند */
        if (known && !wikiSrc && known.url) {
          return pageText(known.url)
            .then(function (p) {
              var s = addSource({
                title: p.title || known.title,
                url: known.url,
                snippet: clip(p.text, 200),
                lang: known.lang || "",
                engine: known.engine || ""
              });
              s.extract = p.text;
              steps.push({ kind: "مطالعه", title: clip(s.title, 60), thought: "", result: clip(p.text, 120) });
              renderSteps();
              return "متنِ صفحه:\n" + p.text;
            })
            .catch(function (err) {
              if (err && err.name === "AbortError") throw err;
              steps.push({ kind: "مطالعه", title: clip(title, 60), thought: "", result: "خواندن ممکن نشد." });
              renderSteps();
              return "خواندنِ این صفحه ممکن نشد. با نتیجهٔ دیگری ادامه بده یا از همان چکیده استفاده کن.";
            });
        }
        var lang = "fa";
        var site = "wikipedia";
        var pageTitle = title;
        if (wikiSrc) {
          var wi = known.wikiTitle
            ? { lang: known.lang || "fa", site: known.site || "wikipedia", title: known.wikiTitle }
            : wikiInfoFromUrl(known.url);
          if (wi) {
            lang = wi.lang;
            site = wi.site;
            pageTitle = wi.title;
          }
        } else if (known && known.lang) lang = known.lang;
        return wikiPage(pageTitle, lang, site)
          .catch(function (err) {
            if (err.name === "AbortError") throw err;
            if (lang === "fa" && !wikiSrc) {
              /* اگر در ویکیِ فارسی نبود، نسخهٔ انگلیسی را بخوان و زبان را هم عوض کن
                 تا ارجاع به همان صفحه‌ای اشاره کند که واقعاً خوانده شد */
              lang = "en";
              return wikiPage(pageTitle, lang, site);
            }
            throw err;
          })
          .then(function (p) {
            var text = p.text;
            /* عنوانِ واقعیِ صفحه (بعد از redirect) ذخیره می‌شود، نه آن‌چه خواستیم */
            var real = p.title || pageTitle;
            var s = addSource({
              title: real,
              url:
                known && known.url
                  ? known.url
                  : "https://" + lang + "." + site + ".org/wiki/" + encodeURIComponent(real.replace(/ /g, "_")),
              snippet: clip(text, 200),
              lang: lang,
              site: site
            });
            s.extract = text;
            steps.push({ kind: "مطالعه", title: clip(real, 60), thought: "", result: clip(text, 120) });
            renderSteps();
            return "متنِ صفحه:\n" + text;
          })
          .catch(function (err) {
            if (err.name === "AbortError") throw err;
            steps.push({ kind: "مطالعه", title: clip(title, 60), thought: "", result: "خواندن ممکن نشد." });
            renderSteps();
            return "خواندنِ این صفحه ممکن نشد. با نتیجهٔ دیگری ادامه بده.";
          });
      }

      return Promise.resolve("ابزارِ ناشناس.");
    }

    /* وقتی سؤال متنِ منظوم می‌خواهد، پیش از هر جست‌وجوی نثر سراغِ ویکی‌نبشته
       می‌رویم. دلیلش تجربهٔ «شعر هفت‌خان رستم» است: مسیرِ نثر زودتر «کافی»
       می‌شد و مدل درست هم می‌گفت که در آن مقاله شعر نیست — و کاربر دستِ خالی
       می‌ماند، درحالی‌که متنِ اصلی در ویکی‌نبشته هست. */
    async function verseResearch() {
      if (!state.web || !verseWanted) return;
      var old = oldPoem;
      var q = verseQuery(follow && prev ? prev.q : question)[0] || "حافظ";
      if (khanNext || /هفت\s*[خ]/.test(question)) q = "هفت خوان رستم";
      setLabel("جست‌وجوی متن شعر");
      var found = old && follow && !khanNext && !another ? old : null;
      if (another) {
        var number = /\/sh(\d+)$/.exec(old.url);
        var poet = old.title.split("»")[0].trim();
        if (!number || ![2,3,5,7].includes(poetIdOf(poet))) return;
        q = poet + " " + (Number(number[1]) + 1);
      }
      if (!found && q !== "هفت خوان رستم") found = await findGanjoor(q,ctl.signal);
      if (!found) {
        try {
          var pages = versePages(await wsSearch(q),q,question,follow && prev ? prev.q : "");
          for (var page of pages) {
            var p = await wsPage(page.title);
            var lines = p.text.split(/\n+/).filter(function(l){return l.includes(" / ");});
            if (lines.length < 2) continue;
            found = {title:p.title,url:page.url,extract:lines.join("\n"),via:"ویکی‌نبشته"};
            break;
          }
        } catch(e) { if (ctl.signal.aborted) throw e; }
      }
      if (found) {
        var source = addSource(found);
        source.verse = true;
        source.snippet = verseHead(source.extract);
        steps.push({kind:"شعر",title:source.title,result:found.via || "گفتگوی قبلی"});
        renderSteps();
      }
    }

    /* وقتی مدل خودش جست‌وجو نکرده، از خودش عبارتِ جست‌وجو می‌پرسیم */
    function askQueries() {
      return request(
        [
          {
            role: "system",
            content:
              "از سؤالِ کاربر یک یا دو عبارتِ جست‌وجوی کوتاه بساز که در گوگل نتیجهٔ درست را بدهد. " +
              "قانون‌ها: فقط از واژه‌های خودِ سؤال استفاده کن و واژهٔ تازه اضافه نکن؛ " +
              "ترتیبِ واژه‌ها را نگه دار؛ عدد و نام را حذف نکن؛ فعل و «چیست/چرا/معنی» را بردار. " +
              'خروجی فقط JSON: {"queries":["…"]}'
          },
          { role: "user", content: topic }
        ],
        { tokens: 120, temperature: 0.2, effort: "low", ctl: ctl }
      )
        .then(function (txt) {
          var o = parseAction(txt);
          var qs = (o && o.queries) || (o && o.query ? [o.query] : []);
          return (Array.isArray(qs) ? qs : [])
            .map(function (q) {
              return String(q || "").trim();
            })
            .filter(Boolean)
            .slice(0, 2);
        })
        .catch(function () {
          return [];
        });
    }

    /* شبکهٔ اطمینان: اگر تا این‌جا منبعِ خوانده‌شده نداریم، خودش می‌گردد و می‌خواند */
    function haveExtracts() {
      return sources.filter(function (s) {
        return s.extract;
      });
    }

    function haveContent() {
      return sources.filter(function (s) {
        return (s.extract && s.extract.length > 60) || (s.snippet && s.snippet.length > 40);
      });
    }

    /* جست‌وجوی ویکی‌پدیا (پشتیبان): اول صفحهٔ دقیقاً هم‌نام را می‌خوانیم؛
       جست‌وجوی ویکی گاهی نتیجه‌های پرت می‌دهد. */
    function wikiRelevant(q) {
      return wikiPage(q, "fa")
        .then(function (p) {
          /* redirect ممکن است به صفحهٔ بی‌ربط برود («آسمان آبی» → «آسمان آبی رومئو») */
          if (!sameTitle(p.title, q)) throw new Error("صفحهٔ هم‌نام نبود.");
          return [
            {
              title: p.title,
              url: "https://fa.wikipedia.org/wiki/" + encodeURIComponent(String(p.title).replace(/ /g, "_")),
              snippet: clip(p.text, 220),
              extract: p.text,
              lang: "fa"
            }
          ];
        })
        .catch(function (err) {
          if (err.name === "AbortError") throw err;
          return wikiSearch(q, "fa")
            .catch(function () {
              return [];
            })
            .then(function (res) {
              var rel = rankResults(res, q);
              if (rel.length) return rel;
              /* عبارتِ فارسی در ویکیِ انگلیسی نتیجه نمی‌دهد */
              if (!/[A-Za-z]/.test(q)) return [];
              return wikiSearch(q, "en")
                .catch(function () {
                  return [];
                })
                .then(function (en) {
                  return rankResults(en, q);
                });
            });
        });
    }

    /* اول گوگل/وب؛ اگر جست‌وجوی سرور نتیجه نداد، ویکی‌پدیا پشتیبان است. */
    function searchRelevant(q) {
      return webSearch(q).then(function (web) {
        if (web.length) return rankWeb(web, q);
        return wikiRelevant(q);
      });
    }

    /* «کافی» یعنی هم تعدادِ لازم را داریم، هم محتوایش آن‌قدر هست که جواب بدهد.
       نتیجهٔ وب/گوگل با چکیده‌هایش منبعِ معتبر است (و اگر متنِ صفحه هم بیاید
       بهتر)؛ ولی در مسیرِ پشتیبانِ ویکی‌پدیا مثلِ قبل متنِ کاملِ مقاله لازم است. */
    function enough() {
      var webSrc = sources.filter(function (s) {
        return (
          s.engine &&
          s.engine !== "wikipedia" &&
          ((s.extract && s.extract.length > 60) || (s.snippet && s.snippet.length > 40))
        );
      });
      if (webSrc.length >= needSources) {
        var wlen = webSrc.reduce(function (a, s) {
          return a + (s.extract ? s.extract.length : (s.snippet || "").length);
        }, 0);
        if (wlen >= 260) return true;
      }
      var ex = haveExtracts();
      if (ex.length < needSources) return false;
      var len = ex.reduce(function (a, s) {
        return a + (s.extract || "").length;
      }, 0);
      return len >= 900;
    }

    /* اگر بعد از همهٔ جست‌وجوها کمتر از تعدادِ لازم متن داریم، بقیه را می‌خوانیم */
    function topUp() {
      if (enough()) return Promise.resolve();
      var todo = pending
        .filter(function (c) {
          var s = sources.filter(function (x) {
            return x.title === c.title;
          })[0];
          return !s || !s.extract;
        })
        .slice(0, 2);
      return todo.reduce(function (chain, c) {
        return chain.then(function () {
          if (enough()) return;
          return tool("open", { title: c.title });
        });
      }, Promise.resolve());
    }

    /* اگر عبارتِ کامل نتیجه نداد، نسخهٔ کوتاه‌ترش را امتحان کن.
       فقط کوتاه‌سازیِ چندواژه‌ای: «آبی» تنها، مقالهٔ رنگ را می‌آورد نه پراکنشِ ریلی. */
    function shrink(q) {
      var w = String(q).split(/\s+/).filter(Boolean);
      if (w.length < 3) return [];
      return [w.slice(1).join(" ")];
    }

    function searchWithFallback(q) {
      return searchRelevant(q).then(function (res) {
        if (res.length) return { q: q, list: res };
        var alts = shrink(q);
        return alts
          .reduce(function (chain, alt) {
            return chain.then(function (acc) {
              if (acc.list.length) return acc;
              return searchRelevant(alt)
                .catch(function () {
                  return [];
                })
                .then(function (r) {
                  return r.length ? { q: alt, list: r } : acc;
                });
            });
          }, Promise.resolve({ q: q, list: [] }))
          .then(function (acc) {
            return acc;
          });
      });
    }

    function autoResearch() {
      if (!state.web || !needsWeb(topic)) return Promise.resolve();
      if (enough()) return Promise.resolve();
      /* یک بار بس است؛ وگرنه حلقهٔ گام‌ها دو بار جست‌وجو می‌کند */
      if (researched) return Promise.resolve();
      researched = true;

      setLabel("جست‌وجو در گوگل");

      return askQueries()
        .then(function (modelQs) {
          /* در مقایسه اول دو موجودیت، در بقیه اول عبارتِ مدل (دقیق‌تر است) */
          var list = [];
          function push(q, raw) {
            /* عبارتِ ساختاری خودش پاک است؛ نباید دوباره به سه واژه کوتاه شود
               («شعر هفت خان رستم» → «شعر هفت خان» و بعد «خاندان کلالی»!) */
            var c = raw ? String(q || "").trim() : sanitizeQuery(q);
            if (!c) return;
            var k = norm(c);
            if (
              list.some(function (x) {
                return norm(x) === k;
              })
            ) {
              return;
            }
            list.push(c);
          }
          var cmp = isCompare(topic);
          /* عبارتِ ساختاری (با ترتیبِ واژه‌های خودِ سؤال) اول؛ عبارتِ مدل پشتیبان.
             عبارتِ مدل را حذف نمی‌کنیم: برای «چرا آسمان آبی است؟» فقط مدل
             «پراکنش ریلی» را می‌داند، ولی بی‌ربط‌ها با rankResults درو می‌شوند. */
          var first = queriesFor(topic);
          var second = modelQs || [];
          if (cmp) {
            /* در مقایسه، موجودیتِ دوم هم باید عبارتِ خودش را داشته باشد */
            second = second.concat(queriesFor(topic).slice(1));
          }
          first.forEach(function (q) {
            push(q, true);
          });
          second.forEach(function (q) {
            push(q, false);
          });
          list = list.slice(0, 3);
          if (!list.length) return null;

          return list.reduce(function (chain, q) {
            return chain.then(function () {
              if (enough()) return;
              return searchWithFallback(q).then(function (hit) {
                var res = hit.list;
                var used = hit.q;
                var note = used === q ? "خودکار" : "خودکار · " + clip(used, 30);
                if (!res.length) {
                  steps.push({ kind: "جست‌وجو", title: clip(q, 70), thought: "خودکار", result: "نتیجهٔ مرتبطی نداشت" });
                  renderSteps();
                  return;
                }
                res.slice(0, 3).forEach(function (r) {
                  pending.push(r);
                  /* همان نتیجه‌های گوگل بی‌درنگ منبع می‌شوند؛ اگر خواندنِ صفحه
                     ممکن نشد، دستِ‌کم چکیده‌شان برای ارجاع و پاسخ می‌ماند. */
                  addSource(r);
                });
                steps.push({
                  kind: "جست‌وجو",
                  title: clip(q, 70),
                  thought: note,
                  result: res
                    .slice(0, 3)
                    .map(function (r) {
                      return r.title;
                    })
                    .join(" · ")
                });
                renderSteps();

                /* از هر عبارت یک صفحه می‌خوانیم تا هر دو موجودیت منبع داشته باشند */
                var best = res[0];
                if (best.extract) {
                  var bs = addSource(best);
                  if (!bs.extract) bs.extract = best.extract;
                  steps.push({
                    kind: "مطالعه",
                    title: clip(best.title, 60),
                    thought: "خودکار",
                    result: clip(best.extract, 120)
                  });
                  renderSteps();
                  return;
                }
                /* اگر هنوز متنِ کاملی نداریم، بهترین نتیجه را باز کن؛ چکیده‌ها
                   از قبل منبع شده‌اند، پس اگر خواندن شکست خورد چیزی از دست نمی‌رود. */
                if (haveExtracts().length >= needSources) return;
                return tool("open", { title: best.title });
              });
            });
          }, Promise.resolve()).then(topUp);
        })
        .catch(function () {
          /* جست‌وجو ممکن نشد؛ با همان چیزی که داریم جواب می‌دهیم */
        });
    }

    function stepLoop(n) {
      if (n >= maxSteps) return Promise.resolve();

      setLabel(n === 0 ? "در حال نقشه‌کشیدن" : "در حال تصمیمِ گامِ بعد");

      return request(planMessages(planQ, steps, sources, maxSteps, state.web), {
        tokens: 400,
        temperature: 0.2,
        effort: "low",
        ctl: ctl
      })
        .then(function (txt) {
          var plan = parseAction(txt);
          if (!plan || !plan.action) {
            return null;
          }
          var action = String(plan.action).toLowerCase();
          var args = plan.args || plan;

          if (action === "answer" || action === "finish" || action === "done") {
            if (plan.thought) {
              steps.push({ kind: "پایان", title: "داده کافی است", thought: "", result: "" });
              renderSteps();
            }
            /* سؤالِ اطلاعاتی را بدونِ یک جست‌وجو رها نمی‌کنیم */
            if (state.web && !steps.length && !sources.length && needsWeb(topic)) {
              return autoResearch().then(function () {
                return null;
              });
            }
            return null;
          }

          if (!state.web && (action === "search" || action === "open")) {
            steps.push({
              kind: "رد",
              title: "جست‌وجو خاموش است",
              thought: clip(plan.thought || "", 120),
              result: "با دانشِ خودم ادامه می‌دهم."
            });
            renderSteps();
            return stepLoop(n + 1);
          }

          var entry = {
            kind: action === "calc" ? "محاسبه" : action === "search" ? "جست‌وجو" : "مطالعه",
            title: clip(action === "calc" ? args.expr || args.expression || "" : args.query || args.title || "", 70),
            thought: clip(plan.thought || "", 150),
            result: ""
          };

          return tool(action, args).then(function (obs) {
            var last = steps[steps.length - 1];
            if (last && !last.result) last.result = clip(obs, 120);
            renderSteps();
            return stepLoop(n + 1);
          });
        })
        .catch(function (err) {
          if (err.name === "AbortError") throw err;
          /* اگر گامِ نقشه شکست خورد، بدونِ ابزار پاسخ بده */
          steps.push({ kind: "توقف", title: "برنامه‌ریزی ممکن نشد", thought: "", result: err.message });
          renderSteps();
          return null;
        });
    }

    return verseResearch()
      .then(function () {
        if (!direct && !sources.length) return stepLoop(0);
      })
      .then(function(){if (!direct && !sources.some(function(s){return s.verse;})) return autoResearch();})
      .then(function () {
        setLabel("نوشتنِ پاسخ");
        var host = el("div", "yv-answer");
        shell.card.appendChild(host);
        shell.answer = host;

        var raw = "";
        var pending = false;

        function paint() {
          pending = false;
          host.innerHTML = md(raw, sources.length);
        }

        /* متنِ کلاسیک فهمِ بیشتری می‌خواهد؛ برای پاسخِ منظوم effort را بالا می‌بریم */
        var hasVerse = sources.some(function (s) {
          return s.verse;
        });

        if (direct) {
          raw = !state.web ? "برای پیدا کردن شعر، جست‌وجوی وب را روشن کن." :
            "متن شعر را پیدا نکردم. نام شاعر یا چند کلمه از مصرع اول را بفرست.";
          if (hasVerse) {
            var poem = sources[0];
            raw = poem.title+" [1]\n\n"+poem.extract.split(/\n+/).map(function(l){return "| "+l;}).join("\n");
          }
          paint();
          return {text:raw, steps:steps, sources:sources, ms:Date.now()-started};
        }
        return request(answerMessages(question, steps, sources, depth, historyLines(), topic), {
          tokens: depth === 5 ? 2600 : 1500,
          temperature: hasVerse ? 0.25 : 0.4,
          effort: depth === 5 || hasVerse ? "medium" : "low",
          stream: true,
          ctl: ctl,
          onDelta: function (d) {
            raw += d;
            if (!pending) {
              pending = true;
              requestAnimationFrame(paint);
            }
          },
          onWait: function (ms, n) {
            setLabel("سهمیه پر است؛ تلاشِ " + toFa(n + 1) + " تا " + toFa(Math.round(ms / 1000)) + " ثانیهٔ دیگر");
          }
        }).then(function () {
          paint();
          if (!raw.trim()) {
            raw = "پاسخی ساخته نشد. دوباره بپرس.";
            paint();
          }
          return { text: raw, steps: steps, sources: sources, ms: Date.now() - started };
        });
      })
      .then(function (res) {
        if (sources.length) {
          shell.card.appendChild(sourcesBlock(sources));
        } else if (state.web && !direct) {
          shell.card.appendChild(el("p", "yv-note", "منبعی از وب پیدا نشد؛ پاسخِ زیر بی‌ارجاع است."));
        }

        var actions = el("div", "yv-actions");
        var copy = el("button", "yv-act", "کپیِ پاسخ");
        copy.type = "button";
        copy.addEventListener("click", function () {
          var t = res.text;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(t).then(function () {
              copy.textContent = "کپی شد";
            });
          } else {
            copy.textContent = "کپی نشد";
          }
        });
        if (direct && state.web) {
          var google = el("a","yv-act","جست‌وجو در گوگل");
          google.href = "https://www.google.com/search?q="+encodeURIComponent("شعر "+(sources.length ? sources[0].title : question));
          google.target = "_blank";
          google.rel = "noopener noreferrer";
          actions.appendChild(google);
        }
        actions.appendChild(copy);
        shell.card.appendChild(actions);

        shell.think.lattice.setStatus("done");
        setLabel("");
        shell.think.note.textContent = sources.length
          ? toFa(sources.length) + " منبع"
          : "بدونِ منبع";

        state.turns.push({
          q: question,
          answer: res.text,
          steps: res.steps,
          sources: res.sources,
          ms: res.ms
        });
        afterTurn();
        scrollEnd();
      });
  }

  /* ------------------------------------------------------------- رخدادها */

  function setBusy(on) {
    state.busy = on;
    if (sling) sling.setDisabled(on);
    var pad = $("yvSend");
    if (pad) pad.disabled = on;
    $("yvStop").hidden = !on;
    $("yvInput").disabled = on;
  }

  /* پایانِ هر پرسش: زمانِ گفتگو تازه می‌شود و فهرست بازچیده می‌شود */
  function afterTurn() {
    var s = state.current ? findSession(state.current) : null;
    if (s) s.at = Date.now();
    save();
    paintHistory();
  }

  function failTurn(shell, question, err) {
    var aborted = err && err.name === "AbortError";
    shell.think.lattice.setStatus("error");
    shell.think.row.setAttribute("data-state", "error");
    shell.think.note.textContent = aborted ? "متوقف شد" : "";

    var box = el(
      "div",
      "yv-fail",
      aborted
        ? "متوقف شد. هر وقت خواستی دوباره بپرس."
        : err && err.message
          ? err.message
          : "ارتباط با مدل برقرار نشد."
    );
    shell.card.appendChild(box);

    if (!aborted) {
      var retry = el("button", "yv-act", "تلاشِ دوباره");
      retry.type = "button";
      retry.addEventListener("click", function () {
        box.remove();
        retry.remove();
        runTurn(question, shell);
      });
      shell.card.appendChild(retry);
    }

    state.turns.push({ q: question, answer: "", steps: [], sources: [], ms: 0, error: aborted ? "متوقف شد." : err.message });
    afterTurn();
  }

  function runTurn(question, shell) {
    setBusy(true);
    shell.think.lattice.setStatus("working");
    shell.think.note.textContent = "";

    solve(question, shell)
      .catch(function (err) {
        failTurn(shell, question, err);
      })
      .then(function () {
        setBusy(false);
        state.ctl = null;
        scrollEnd();
      });
  }

  function submit() {
    var input = $("yvInput");
    var q = input.value.trim();
    if (!q || state.busy) return;
    ensureSession();
    input.value = "";
    input.style.height = "auto";
    addUser(q);
    var shell = botShell();
    scrollEnd();
    runTurn(q, shell);
  }

  function paintDepth() {
    $("yvQuick").classList.toggle("is-on", state.depth === 2);
    $("yvDeep").classList.toggle("is-on", state.depth === 5);
    $("yvQuick").setAttribute("aria-checked", state.depth === 2 ? "true" : "false");
    $("yvDeep").setAttribute("aria-checked", state.depth === 5 ? "true" : "false");
  }

  function init() {
    KEY_STORE = KY.scope(KEY_STORE);
    STORE = KY.scope(STORE);
    var savedKey = "";
    try {
      savedKey = localStorage.getItem(KEY_STORE) || "";
    } catch (e) {
      savedKey = "";
    }
    $("yvKey").value = savedKey || DEFAULT_KEY;

    /* روی سرور یا وقتی ورکر نشانی دارد، کلیدِ مرورگری لازم نیست */
    if (VIA_WORKER || !LOCAL) {
      if ($("yvKeyBtn")) $("yvKeyBtn").hidden = true;
      if ($("yvKeyRow")) $("yvKeyRow").hidden = true;
    }

    $("yvKeyBtn").addEventListener("click", function () {
      var open = $("yvKeyRow").hidden;
      $("yvKeyRow").hidden = !open;
      $("yvKeyBtn").setAttribute("aria-expanded", open ? "true" : "false");
    });

    $("yvKeyEye").addEventListener("click", function () {
      var show = $("yvKey").type === "password";
      $("yvKey").type = show ? "text" : "password";
      $("yvKeyEye").setAttribute("aria-pressed", show ? "true" : "false");
      $("yvKeyEye").textContent = show ? "پنهان" : "نمایش";
    });

    $("yvKey").addEventListener("change", function () {
      try {
        localStorage.setItem(KEY_STORE, $("yvKey").value.trim());
      } catch (e) {
        /* بی‌صدا */
      }
    });

    $("yvQuick").addEventListener("click", function () {
      state.depth = 2;
      paintDepth();
      save();
    });
    $("yvDeep").addEventListener("click", function () {
      state.depth = 5;
      paintDepth();
      save();
    });
    $("yvWeb").addEventListener("change", function () {
      state.web = $("yvWeb").checked;
      save();
    });

    $("yvNew").addEventListener("click", newSession);

    /* پدِ کشیدنی جای دکمهٔ «بپرس» */
    if (window.createSlingButton) {
      sling = window.createSlingButton({
        onSend: submit,
        size: 44,
        strokeWidth: 2.5,
        armAt: 40,
        maxPull: 120,
        launchSpeed: 2200,
        particles: 12,
        flight: 96,
        spread: 70,
        padColor: "#303698",
        iconColor: "#ffffff",
        accentColor: "#a7a9d3",
        wellColor: "#10111d",
        bandColor: "#5b5fa6",
        ariaLabel: "فرستادنِ سؤال"
      });
      $("yvSendMount").appendChild(sling.node);
      /* همان شناسهٔ پیشین تا میان‌بُرها و تست‌ها نشکنند */
      var pad = sling.node.querySelector(".sling-button__pad");
      if (pad) pad.id = "yvSend";
    } else {
      /* اگر پد بار نشد، دکمهٔ سادهٔ پیشین برمی‌گردد؛ فرستادن نباید گروگانِ یک فایل باشد */
      var fallback = el("button", "btn btn-primary", "بپرس");
      fallback.type = "button";
      fallback.id = "yvSend";
      fallback.addEventListener("click", submit);
      $("yvSendMount").appendChild(fallback);
    }

    $("yvHistBtn").addEventListener("click", openHistory);
    $("yvHistClose").addEventListener("click", function () {
      closeHistory();
      $("yvHistBtn").focus();
    });
    $("yvHistScrim").addEventListener("click", closeHistory);
    $("yvHistNew").addEventListener("click", newSession);
    $("yvHistClear").addEventListener("click", function () {
      if (!state.sessions.length) return;
      if (!window.confirm("همهٔ گفتگوهای ذخیره‌شده پاک شوند؟")) return;
      state.sessions = [];
      state.current = null;
      state.turns = [];
      paintTurns([]);
      paintHistory();
      save();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("yvHist").hidden) {
        closeHistory();
        $("yvHistBtn").focus();
      }
    });

    $("yvForm").addEventListener("submit", function (e) {
      e.preventDefault();
      submit();
    });

    $("yvInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    });

    $("yvInput").addEventListener("input", function () {
      var t = $("yvInput");
      t.style.height = "auto";
      t.style.height = Math.min(200, t.scrollHeight) + "px";
    });

    $("yvStop").addEventListener("click", function () {
      if (state.ctl) state.ctl.abort();
    });

    Array.prototype.forEach.call(document.querySelectorAll(".yv-sug"), function (b) {
      b.addEventListener("click", function () {
        $("yvInput").value = b.dataset.q || "";
        submit();
      });
    });

    restore();
    paintDepth();
  }

  KY.ready.then(init).catch(KY.warn);
  /* برای تست و دیباگ */
  window.KH_YV = {
    state: state,
    calc: calc,
    texToUnicode: texToUnicode,
    md: md,
    keywords: keywords,
    kwList: kwList,
    queriesFor: queriesFor,
    runsOf: runsOf,
    sameTitle: sameTitle,
    bestWindow: bestWindow,
    sanitizeQuery: sanitizeQuery,
    scoreResult: scoreResult,
    rankResults: rankResults,
    looksVerse: looksVerse,
    isVerseIndex: isVerseIndex,
    verseHead: verseHead,
    htmlToText: htmlToText,
    wikiPage: wikiPage,
    ordinalOf: ordinalOf,
    verseQuery: verseQuery,
    wsSearch: wsSearch,
    pickVersePage: pickVersePage,
    versePages: versePages,
    solve: solve,
    submit: submit,
    route: {
      get worker() { return VIA_WORKER; },
      get endpoint() { return ENDPOINT; },
      get local() { return LOCAL; }
    }
  };
})();
