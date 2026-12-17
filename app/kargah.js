/* ==========================================================================
   کارگاه — پرسش از متن، تمرین، آزمون شبیه‌ساز، داشبورد
   بدون کتابخانه. ذخیرهٔ مهمان در مرورگر و حساب در سرور.
   ========================================================================== */
(function () {
  "use strict";

  /* مسیرِ مدل مثلِ درس‌نامه‌ساز و دستیار:
     ۱) ورکر (ai-config.js)  ۲) روی سرور /api/llm  ۳) روی file:// مستقیم (پشتیبانی نمی‌شود) */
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
  var DEFAULT_KEY = "";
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

  var KEY_STORE = "kheradyar.groq.key";
  var DRAFT_STORE = "kheradyar.darsnameh.draft";
  var STORE = "kheradyar.kargah.v1";

  var NOTE_BUDGET = 7000; /* نویسه‌ای که به مدل می‌رود */
  var RATE_WAITS = [6000, 18000, 35000, 55000];

  var $ = function (id) {
    return document.getElementById(id);
  };

  function toFa(n) {
    return String(n).replace(/\d/g, function (d) {
      return "۰۱۲۳۴۵۶۷۸۹"[+d];
    });
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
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

  function clip(text, cap) {
    var t = String(text || "").trim();
    var c = cap || NOTE_BUDGET;
    return t.length <= c ? t : t.slice(0, c) + "\n…(ادامهٔ جزوه بریده شد)";
  }

  function today() {
    var d = new Date();
    return (
      d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
    );
  }

  /* --------------------------------------------------------------- ذخیره‌سازی */

  var db = {
    mistakes: [],
    cards: [],
    activity: {},
    mastery: {},
    exam: null,
    note: ""
  };

  function load() {
    try {
      var raw = JSON.parse(KY.getItem(STORE) || "null");
      if (raw && typeof raw === "object") {
        db.mistakes = Array.isArray(raw.mistakes) ? raw.mistakes : [];
        db.cards = Array.isArray(raw.cards) ? raw.cards : [];
        db.activity = raw.activity || {};
        db.mastery = raw.mastery || {};
        db.exam = raw.exam || null;
        db.practiced = raw.practiced;
        db.running = raw.running;
        db.practice=raw.practice;
        db.last = raw.last;
        db.note = raw.note || "";
      }
    } catch (e) {
      /* پیش‌نویسِ خراب را نادیده بگیر */
    }
  }

  function save() {
    try {
      KY.setItem(STORE, JSON.stringify(db));
    } catch (e) {
      /* حافظه پر است؛ کار را متوقف نکن */
    }
  }

  function log(kind, n) {
    var k = today();
    db.activity[k] = db.activity[k] || { ask: 0, drill: 0, exam: 0 };
    db.activity[k][kind] = (db.activity[k][kind] || 0) + (n || 1);
    save();
  }

  function mark(topic, right) {
    var t = String(topic || "عمومی").trim() || "عمومی";
    db.mastery[t] = db.mastery[t] || { r: 0, w: 0 };
    if (right) db.mastery[t].r++;
    else db.mastery[t].w++;
    save();
  }

  function addMistake(q,batch) {
    if (!q) return;
    if (q.type && !db.cards.some(c=>c.front===q.stem)) {
      db.cards.unshift({front:q.stem,back:correctText(q)+" · "+q.why,at:Date.now()});
      db.cards=db.cards.slice(0,120);
    }
    db.mistakes.unshift({
      id: "m" + Date.now() + Math.random().toString(16).slice(2, 6),
      topic: q.topic || "عمومی",
      stem: q.stem,
      right: correctText(q),
      why: q.why || "",
      note: "",
      at: Date.now(),
      fixed: false
    });
    db.mistakes = db.mistakes.slice(0, 60);
    if(batch)return;
    save();
    paintMistakes();
  }

  function addCard(front, back) {
    db.cards.unshift({ id: "c" + Date.now(), front: front, back: back, at: Date.now() });
    db.cards = db.cards.slice(0, 120);
    save();
  }

  /* ------------------------------------------------------------------- شبکه */

  function key() {
    if (VIA_WORKER || !LOCAL) return "";
    var k = "";
    try {
      k = localStorage.getItem(KEY_STORE) || "";
    } catch (e) {
      k = "";
    }
    return (k || DEFAULT_KEY || "").trim();
  }

  function describeError(status, payload) {
    var detail = "";
    if (payload) {
      if (payload.error && payload.error.message) detail = payload.error.message;
      else if (typeof payload === "string") detail = payload;
    }
    detail = String(detail || "").replace(/\s+/g, " ").trim().slice(0, 200);
    var tail = detail ? " — " + detail : "";
    if (status === 401) return (VIA_WORKER ? "درخواست پذیرفته نشد (۴۰۱). توکنِ ورکر یا کلیدِ مدل را بررسی کن." : LOCAL ? "درخواست پذیرفته نشد (۴۰۱)." : "کلیدِ سرویسِ مدل پذیرفته نشد (۴۰۱).") + tail;
    if (status === 402) return "اعتبارِ سرویسِ مدل تمام شده (۴۰۲)." + (detail ? " " + detail : " کلید یا حسابِ سرویس‌دهنده را بررسی کن.");
    if (status === 403) {
      var msg = VIA_WORKER ? "دسترسی بسته است (۴۰۳) — مبدأِ سایت یا توکن در ورکر مجاز نیست." : "دسترسی بسته است (۴۰۳).";
      if (!VIA_WORKER && /forbidden/i.test(detail))
        msg += " سرویس‌دهندهٔ مدل درخواستِ این هاست را رد می‌کند؛ در پنلِ مدیریت نشانی/کلید یا پروکسیِ دیگری بگذار، یا نشانیِ ورکر را در ai-config.js تنظیم کن.";
      return msg + tail;
    }
    if (status === 413) return "درخواست از سقفِ سرویسِ مدل بزرگ‌تر بود (۴۱۳). متنِ جزوه را کوتاه‌تر کن." + tail;
    if (status === 429) {
      if (/capacity|concurrency/i.test(detail))
        return "مدلِ انتخاب‌شده الان پُر است (۴۲۹). چند لحظه صبر کن و دوباره بزن؛ اگر ادامه داشت کمی بعد امتحان کن یا کلیدِ سرویسِ مدل را بررسی کن." + tail;
      return "سهمیهٔ لحظه‌ای پر شد (۴۲۹)." + tail;
    }
    if (status >= 500) return "سرورِ مدل پاسخ نداد (" + status + ")." + tail;
    return "خطای " + status + (detail ? " — " + detail : "");
  }

  function chat(messages, opt) {
    return AI_CFG_READY.then(function () { return chatNow(messages, opt); });
  }

  function chatNow(messages, opt) {
    opt = opt || {};
    if (NO_DIRECT) {
      return Promise.reject(
        new Error("اجرای مستقیم از file:// پشتیبانی نمی‌شود؛ سایت را از روی سرور باز کن یا نشانیِ ورکر را در ai-config.js بگذار.")
      );
    }
    var attempt = 0;
    var budget = opt.budget || 0;

    function once() {
      var ctl = new AbortController();
      state.aborter = ctl;
      var body = {
        model: MODEL,
        messages: messages,
        temperature: 1,
        top_p: 1,
        max_completion_tokens: opt.tokens || 2200
      };
      if (opt.stream) body.stream = true;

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
      })
        .then(function (res) {
          if (!res.ok) {
            return res.text().then(function (txt) {
              var payload = null;
              try {
                payload = JSON.parse(txt);
              } catch (e) {
                payload = txt;
              }
              var err = new Error(describeError(res.status, payload));
              err.status = res.status;
              var ra = res.headers && res.headers.get ? res.headers.get("retry-after") : null;
              if (ra) {
                var secs = parseFloat(ra);
                if (!isNaN(secs)) err.retryAfter = Math.min(90000, Math.max(0, secs * 1000));
              }
              throw err;
            });
          }

          if (!opt.stream) {
            return res.text().then(function (txt) {
              var j = null;
              try {
                j = JSON.parse(txt);
              } catch (e) {
                j = null;
              }
              var c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
              if (!c) throw new Error("پاسخِ خالی از مدل.");
              return c;
            });
          }

          var reader = res.body.getReader();
          var dec = new TextDecoder("utf-8");
          var buf = "";
          var all = "";

          function pump() {
            return reader.read().then(function (r) {
              if (r.done) return all;
              buf += dec.decode(r.value, { stream: true });
              var cut;
              while ((cut = buf.indexOf("\n")) >= 0) {
                var line = buf.slice(0, cut).trim();
                buf = buf.slice(cut + 1);
                if (line.indexOf("data:") !== 0) continue;
                var p = line.slice(5).trim();
                if (!p || p === "[DONE]") continue;
                var json;
                try {
                  json = JSON.parse(p);
                } catch (e) {
                  continue;
                }
                var d = json.choices && json.choices[0] && json.choices[0].delta;
                if (d && d.content) {
                  all += d.content;
                  if (opt.onDelta) opt.onDelta(d.content);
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
          var max = rate ? 3 : 1;
          if ((rate || (err && err.status >= 500) || net) && attempt < max) {
            attempt++;
            var wait = rate ? Math.max(err.retryAfter || 0, RATE_WAITS[Math.min(attempt - 1, 3)]) : 1500 * attempt;
            var wc = new AbortController();
            state.aborter = wc;
            if (opt.onWait) opt.onWait(wait, attempt, max);
            return sleep(wait, wc).then(once);
          }
          if (net) {
            throw new Error(
              VIA_WORKER
                ? "به ورکر نرسیدیم. یا اتصال قطع است، یا نشانیِ ورکر در ai-config.js اشتباه است، یا شبکه/افزونه‌ای درخواستِ مرورگر را می‌بندد."
                : LOCAL
                  ? "حالتِ مستقیم (file://) پشتیبانی نمی‌شود؛ از سرور یا ورکر استفاده کن."
                  : "به سرور نرسیدیم. اتصال یا سرور را بررسی کن."
            );
          }
          throw err;
        });
    }

    return once();
  }

  /* استخراجِ JSON از پاسخِ مدل، حتی اگر حرفِ اضافه دورش باشد */
  function parseJson(text) {
    var t = String(text || "").trim();
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
    if (fence) t = fence[1].trim();
    var a = t.indexOf("{");
    var b = t.lastIndexOf("}");
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
    try {
      return JSON.parse(t);
    } catch (e) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ حالت */

  var state = {
    note: "",
    thread: [],
    aborter: null,
    busy: false,
    drill: null,
    exam: null,
    sel: ""
  };

  /* ------------------------------------------------------------------- جزوه */

  var SAMPLE_NOTE = [
    "فصل ۵ — گردش مواد در جانداران",
    "",
    "دستگاه گردش مواد شامل قلب، رگ و خون است. وظیفهٔ آن رساندن مواد غذایی و اکسیژن به یاخته‌ها و برداشتن مواد دفعی است.",
    "",
    "قلب کیسه‌ای عضلانی با چهار حفره است: دو دهلیز در بالا و دو بطن در پایین. دیوارهٔ بطن چپ ضخیم‌تر است، چون خون را به همهٔ بدن می‌فرستد. دریچهٔ دولختی بین دهلیز و بطن چپ، و دریچهٔ سه‌لختی بین دهلیز و بطن راست قرار دارد.",
    "",
    "سرخرگ خون را از قلب دور می‌کند و سیاهرگ به قلب برمی‌گرداند. سرخرگ‌ها دیوارهٔ ضخیم و کشسان دارند، چون فشار خون در آن‌ها بالاست. مویرگ‌ها نازک‌ترین رگ‌ها هستند و تبادل مواد در آن‌ها انجام می‌شود.",
    "",
    "گردش خون دو مسیر دارد: گردش ششی از بطن راست به شش‌ها و بازگشت به دهلیز چپ؛ گردش عمومی از بطن چپ به بدن و بازگشت به دهلیز راست.",
    "",
    "خون از پلاسما، گویچهٔ قرمز، گویچهٔ سفید و پلاکت ساخته شده است. هموگلوبین در گویچهٔ قرمز اکسیژن را حمل می‌کند. گروه‌های خونی ABO و Rh در انتقال خون اهمیت دارند.",
    "",
    "دستگاه لنفی شامل رگ‌های لنفی، گره‌های لنفی و طحال است. لنف مایع میان‌بافتی را جمع می‌کند و به خون برمی‌گرداند و در دفاع بدن نقش دارد."
  ].join("\n");

  function noteText() {
    if (state.note) return state.note;
    try {
      var draft = JSON.parse(KY.getItem(DRAFT_STORE) || "null");
      if (draft && draft.raw && String(draft.raw).trim().length > 40) return String(draft.raw);
    } catch (e) {
      /* بی‌صدا */
    }
    return "";
  }

  function paintNoteBar() {
    var n = state.note.length;
    for (const option of $("kwExamN").options) option.disabled = isSample() && +option.value>10;
    if(isSample() && +$("kwExamN").value>10) $("kwExamN").value="10";
    $("kwExamMix").disabled=!!isSample();
    $("kwExamStatus").textContent=isSample()?"نمونهٔ زیست · ترکیب ثابت، ۵ یا ۱۰ سؤال":"";
    $("kwDrillStart").textContent=isSample()?"شروع ۱۰ سؤال نمونه":"ساختِ ۱۰ سؤال";
    var bar = $("kwNoteBar");
    var label = $("kwNoteLabel");
    if (!n) {
      bar.classList.remove("is-ready");
      label.textContent = "جزوه‌ای بارگذاری نشده";
      return;
    }
    bar.classList.add("is-ready");
    var first = state.note.split("\n").filter(function (l) {
      return l.trim();
    })[0];
    label.textContent = "جزوه: " + String(first || "").slice(0, 48) + " · " + toFa(n) + " نویسه";
  }

  function renderNote() {
    var host = $("kwRead");
    var empty = $("kwReadEmpty");
    var text = state.note;
    host.innerHTML = "";
    if (!text) {
      host.hidden = true;
      empty.hidden = false;
      paintNoteBar();
      return;
    }
    host.hidden = false;
    empty.hidden = true;

    text.split(/\n{2,}/).forEach(function (para) {
      var p = para.trim();
      if (!p) return;
      var el;
      if (p.length < 60 && /^(فصل|بخش|درس|تیتر)/.test(p)) {
        el = document.createElement("h3");
      } else {
        el = document.createElement("p");
      }
      el.textContent = p;
      host.appendChild(el);
    });
    paintNoteBar();
  }

  function isSample() {
    return state.note === SAMPLE_NOTE || (state.note===draft.raw && draft.sample);
  }
  var draft = {};
  function setNote(text) {
    if (state.exam) return setNoteStatus("ابتدا آزمون جاری را تمام کن.");
    state.note = String(text || "").trim();
    renderNote();
  }

  /* ------------------------------------------------------------ ۱) پرسش از متن */

  var KIND_LABEL = {
    explain: "توضیح بده",
    example: "مثال بزن",
    simple: "ساده‌تر بگو",
    free: "سؤال من"
  };

  function threadEmpty() {
    var e = $("kwThreadEmpty");
    if (e) e.hidden = state.thread.length > 0;
    $("kwAskClear").hidden = state.thread.length === 0;
  }

  function pushMsg(role, text, extra) {
    var div = document.createElement("div");
    div.className = "kw-msg kw-msg--" + role;
    if (extra && extra.kind) {
      var k = document.createElement("span");
      k.className = "kw-msg__kind";
      k.textContent = KIND_LABEL[extra.kind] || "پاسخ";
      div.appendChild(k);
    }
    var body = document.createElement("div");
    body.className = "kw-msg__body";
    body.textContent = text;
    div.appendChild(body);
    $("kwThread").appendChild(div);
    $("kwThread").scrollTop = $("kwThread").scrollHeight;
    return { root: div, body: body };
  }

  function citeOf(text) {
    var m = /(?:^|\n)\s*(?:ارجاع|منبع)\s*[:：]\s*(.+)$/m.exec(text);
    return m ? m[1].trim() : "";
  }

  function ask(kind, question, selection) {
    if (state.busy) return;
    var note = noteText();
    if (!note) {
      setNoteStatus("اول جزوه را بگذار (یا نمونه را باز کن).");
      return;
    }

    var qText =
      kind === "free"
        ? question
        : (KIND_LABEL[kind] || "توضیح بده") + (selection ? " — دربارهٔ: «" + selection + "»" : "");

    if (!qText || !qText.trim()) return;

    state.busy = true;
    pushMsg("q", qText, {});
    state.thread.push({ role: "q", text: qText });

    var box = pushMsg("a", "", { kind: kind });
    box.root.classList.add("is-streaming");

    var prompt =
      "جزوه:\n\"\"\"\n" +
      clip(note) +
      "\n\"\"\"\n\n" +
      (selection ? "بخشِ انتخاب‌شده: «" + selection.slice(0, 600) + "»\n\n" : "") +
      "درخواست: " +
      (kind === "free" ? question : KIND_LABEL[kind]) +
      "\n\n" +
      "قواعد: پاسخ ۲ تا ۴ جمله، فارسیِ ساده، خطاب با «تو». " +
      "اگر پاسخ در جزوه نیست، اول یک جمله بگو «این را در جزوهٔ تو پیدا نکردم»، بعد با برچسبِ «خارج از منبع» توضیح بده. " +
      "خطِ آخرِ پاسخ فقط این باشد: «ارجاع: <تیترِ همان بخش از جزوه>».";

    var acc = "";
    function sampleAnswer() {
      const terms=(selection||question||"").split(/[^آ-ی]+/).filter(t=>t.length>2 && !["چرا","چطور","چیست","دارد","است","کدام"].includes(t));
      const matches=note.split("\n").map((line,i)=>({line,i,count:terms.filter(t=>line.includes(t)).length})).sort((a,b)=>b.count-a.count);
      const best=matches[0];
      acc=best.count ? "از متن نمونه: "+best.line+"\nارجاع: سطر "+toFa(best.i+1) : "این را در جزوهٔ نمونه پیدا نکردم.";
      return Promise.resolve();
    }
    const respond = isSample() ? sampleAnswer : chat;
    respond(
      [
        {
          role: "system",
          content:
            "تو «خردیار» هستی؛ دستیارِ مطالعهٔ فارسی‌زبان. پاسخ‌هایت کوتاه، مستند و بدونِ تعارف است. " +
            "هرگز چیزی را که در جزوه نیست به‌عنوانِ محتوای جزوه جا نزن."
        },
        { role: "user", content: prompt }
      ],
      {
        stream: true,
        tokens: 900,
        onDelta: function (d) {
          acc += d;
          box.body.textContent = acc.replace(/\n?ارجاع\s*[:：][^\n]*$/, "");
          $("kwThread").scrollTop = $("kwThread").scrollHeight;
        },
        onWait: function (ms, n, max) {
          setNoteStatus("سهمیهٔ لحظه‌ای پر شد؛ " + toFa(Math.round(ms / 1000)) + " ثانیه صبر (تلاشِ " + toFa(n) + " از " + toFa(max) + ")…");
        }
      }
    )
      .then(function () {
        box.root.classList.remove("is-streaming");
        var cite = citeOf(acc);
        box.body.textContent = acc.replace(/\n?ارجاع\s*[:：][^\n]*$/, "").trim();
        if (cite) {
          var c = document.createElement("span");
          c.className = "kw-msg__cite";
          c.textContent = "ارجاع: " + cite;
          box.root.appendChild(c);
        }
        var acts = document.createElement("div");
        acts.className = "kw-msg__acts";

        var saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "kw-chip";
        saveBtn.textContent = "ذخیره در اشکالات";
        saveBtn.addEventListener("click", function () {
          addMistake({
            topic: cite || "پرسش",
            stem: qText,
            options: null,
            answer: -1,
            why: box.body.textContent.slice(0, 240)
          });
          saveBtn.textContent = "ذخیره شد";
          saveBtn.disabled = true;
        });

        var cardBtn = document.createElement("button");
        cardBtn.type = "button";
        cardBtn.className = "kw-chip";
        cardBtn.textContent = "کارت مرور بساز";
        cardBtn.addEventListener("click", function () {
          addCard(selection || qText, box.body.textContent.slice(0, 300));
          cardBtn.textContent = "کارت ساخته شد";
          cardBtn.disabled = true;
        });

        acts.appendChild(saveBtn);
        acts.appendChild(cardBtn);
        box.root.appendChild(acts);

        state.thread.push({ role: "a", text: box.body.textContent });
        log("ask");
        setNoteStatus("");
        paintStats();
        state.busy = false;
      })
      .catch(function (err) {
        box.root.classList.remove("is-streaming");
        box.body.textContent = (err && err.message) || "خطای نامشخص.";
        state.busy = false;
      });
  }

  function setNoteStatus(text) {
    var bar = $("kwNoteLabel");
    if (!text) {
      paintNoteBar();
      return;
    }
    bar.textContent = text;
  }

  /* نوارِ شناور ------------------------------------------------------------- */

  function hideFloat() {
    $("kwFloat").hidden = true;
  }

  function showFloat(rect) {
    var f = $("kwFloat");
    f.hidden = false;

    /* در موبایل نوار به‌صورتِ ثابت پایینِ صفحه می‌نشیند؛ چیدنِ دستیِ top/left
       باعث می‌شود با bottomِ CSS جمع شود و نوار کشیده شود. */
    if (window.matchMedia("(max-width: 640px)").matches) {
      f.style.left = "";
      f.style.top = "";
      return;
    }

    var w = f.offsetWidth;
    var h = f.offsetHeight;
    var x = rect.left + rect.width / 2 - w / 2;
    var y = rect.top - h - 8;
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    if (y < 8) y = rect.bottom + 8;
    f.style.left = x + "px";
    f.style.top = y + "px";
  }

  function readSelection() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    var range = sel.getRangeAt(0);
    var host = $("kwRead");
    if (!host.contains(range.commonAncestorContainer)) return null;
    var text = String(sel.toString() || "").trim();
    if (text.length < 3) return null;
    return { text: text.slice(0, 600), rect: range.getBoundingClientRect() };
  }

  /* ------------------------------------------------------- انواعِ سؤال */

  var TYPE_LABEL = { mcq: "چهارگزینه‌ای", tf: "صحیح / غلط", blank: "جای‌خالی", short: "تشریحی" };

  /* یکسان‌سازی برای مقایسهٔ متنی: ی/کِ عربی، همزه، اعراب، نیم‌فاصله، رقم، نشانه‌ها */
  function normAns(s) {
    return String(s == null ? "" : s)
      .replace(/[\u064A\u0649]/g, "ی")
      .replace(/\u0643/g, "ک")
      .replace(/[\u0629\u06C0]/g, "ه")
      .replace(/[\u0623\u0625\u0622]/g, "ا")
      .replace(/\u0624/g, "و")
      .replace(/\u0626/g, "ی")
      .replace(/[\u064B-\u0655\u0670]/g, "")
      .replace(/[\u200B-\u200F\u202A-\u202E]/g, " ")
      .replace(/[۰-۹]/g, function (d) {
        return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
      })
      .replace(/[٠-٩]/g, function (d) {
        return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
      })
      .replace(/[.,،؛;:!?؟«»"'`()\[\]{}<>\/\\\-–—_+=*%٪]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasVal(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === "string") return v.trim().length > 0;
    return v >= 0;
  }

  function tfIndex(v) {
    if (typeof v === "boolean") return v ? 0 : 1;
    var s = normAns(v);
    if (s === "صحیح" || s === "درست" || s === "بله" || s === "true") return 0;
    if (s === "غلط" || s === "نادرست" || s === "خیر" || s === "false") return 1;
    var n = +v;
    return n === 1 || n === 0 ? n : 0;
  }

  /* پوششِ کلیدواژه‌ها در پاسخِ تشریحی — عددی بین ۰ و ۱ (یا null اگر کلیدواژه‌ای نیست) */
  function coverage(q, txt) {
    var kw = q.keywords || [];
    if (!kw.length) return null;
    var body = normAns(txt);
    if (!body) return 0;
    var hit = 0;
    kw.forEach(function (k) {
      var t = normAns(k);
      if (t && body.indexOf(t) >= 0) hit++;
    });
    return hit / kw.length;
  }

  /* پاسخِ کاربر به‌شکلِ خوانا: متنِ گزینه، صحیح/غلط، یا همان متنِ تایپ‌شده */
  function myText(q, v) {
    if (!hasVal(v)) return "";
    if (q.type === "mcq") return (q.options && q.options[+v]) || "";
    if (q.type === "tf") return +v === 0 ? "صحیح" : "غلط";
    return String(v).trim();
  }

  function correctText(q) {
    if (q.type === "blank") return (q.answers && q.answers[0]) || "";
    if (q.type === "short") return q.model || "";
    if (q.type === "tf") return +q.answer === 0 ? "صحیح" : "غلط";
    return q.options && q.options[q.answer] != null ? String(q.options[q.answer]) : "";
  }

  /* value: شمارهٔ گزینه برای mcq/tf، رشته برای blank/short */
  function gradeQ(q, value) {
    if (!hasVal(value)) return { ok: false, empty: true };
    if (q.type === "mcq" || q.type === "tf") return { ok: +value === +q.answer };

    if (q.type === "blank") {
      var v = normAns(value);
      if (!v) return { ok: false, empty: true };
      var ok = (q.answers || []).some(function (a) {
        return normAns(a) === v;
      });
      return { ok: ok };
    }

    /* تشریحی: پوششِ کلیدواژه، وگرنه فقط طولِ پاسخ */
    var c = coverage(q, value);
    if (c === null) return { ok: String(value).trim().length >= 12 };
    return { ok: c >= 0.6, cov: c };
  }

  /* تصحیحِ تشریحی با مدل — پوششِ کلیدواژه معنا را نمی‌فهمد.
     items: [{ q, ans }] → Promise<[{ok, score, why}] | null> */
  function gradeShort(items) {
    if (isSample()) return Promise.resolve(null);
    if (!items.length) return Promise.resolve([]);

    var body = items
      .map(function (it, i) {
        return (
          "[" +
          i +
          "]\nسؤال: " +
          it.q.stem +
          "\nپاسخِ نمونه: " +
          (it.q.model || "—") +
          (it.q.keywords && it.q.keywords.length ? "\nواژه‌های کلیدی: " + it.q.keywords.join("، ") : "") +
          "\nپاسخِ دانش‌آموز: " +
          (String(it.ans || "").trim() || "(خالی)")
        );
      })
      .join("\n\n");

    var sys =
      "تو تصحیح‌کنندهٔ پاسخ‌های تشریحی هستی. پاسخِ دانش‌آموز را فقط با «پاسخِ نمونه» و «واژه‌های کلیدی» بسنج، نه با دانشِ بیرونی. " +
      "سخت‌گیر نباش: املا، نیم‌فاصله، ترتیبِ جمله، کوتاهیِ پاسخ و مترادف‌ها ایراد نیست — اگر مفهومِ اصلی رسیده باشد درست است. " +
      "اگر بخشی از مفهوم رسیده باشد نمرهٔ میانی بده. پاسخِ بی‌ربط یا خالی غلط است. خروجی فقط JSONِ معتبر و بدونِ توضیحِ اضافه.";

    var ask =
      "این پاسخ‌ها را داوری کن:\n\n" +
      body +
      "\n\nخروجی:\n" +
      '{"grades":[{"i":0,"ok":true,"score":0.9,"why":"یک جملهٔ کوتاه دربارهٔ درستی یا نقصِ پاسخ"}]}\n' +
      "score عددی بینِ ۰ و ۱. برای پاسخِ خالی: ok=false و score=0.";

    return chat(
      [
        { role: "system", content: sys },
        { role: "user", content: ask }
      ],
      { tokens: 900 }
    ).then(function (txt) {
      var obj = parseJson(txt);
      var arr = (obj && obj.grades) || (Array.isArray(obj) ? obj : null);
      if (!arr || !arr.length) return null;

      var out = items.map(function () {
        return null;
      });
      arr.forEach(function (g) {
        var i = +g.i;
        if (!(i >= 0 && i < out.length)) return;
        var sc = +g.score;
        if (isNaN(sc)) sc = g.ok ? 1 : 0;
        sc = Math.max(0, Math.min(1, sc));
        out[i] = { ok: sc >= 0.6, score: sc, why: String(g.why || "").trim() };
      });
      return out;
    });
  }

  /* نمرهٔ یک سؤال در آزمون: تشریحی از داوریِ مدل، بقیه خودکار */
  function gradeFor(e, q, i) {
    var v = e.ans[i];
    if (!hasVal(v)) return { ok: false, empty: true };
    if (q.type === "short" && e.grades && e.grades[i]) {
      var g = e.grades[i];
      return { ok: g.ok, score: g.score, why: g.why, ai: true };
    }
    return gradeQ(q, v);
  }

  /* ---------------------------------------------------------------- ۲) تمرین */

  function genPrompt(n, mix, forExam) {
    return (
      "جزوه:\n\"\"\"\n" +
      clip(noteText()) +
      "\n\"\"\"\n\n" +
      "دقیقاً " +
      n +
      " سؤال از همین جزوه بساز، در چهار نوع:\n" +
      '- "mcq": چهارگزینه‌ای — بیشترِ سؤال‌ها\n' +
      '- "tf": صحیح / غلط\n' +
      '- "blank": جای‌خالی — جایِ خالی را در صورتِ سؤال با ____ نشان بده\n' +
      '- "short": تشریحی — پاسخِ دو تا سه جمله‌ای\n' +
      "دست‌کم یک سؤال از هر یک از tf و blank و short بگذار (اگر n کمتر از ۴ است، دست‌کم دو نوعِ غیرِ چهارگزینه‌ای). " +
      "ترکیبِ سختی: " +
      (mix === "easy" ? "بیشتر آسان" : mix === "hard" ? "بیشتر سخت" : "متوسط") +
      ".\n" +
      "خروجی فقط JSONِ معتبر، بدونِ هیچ متنِ اضافه. هر سؤال فقط کلیدهای مربوط به نوعِ خودش را دارد:\n" +
      '{"questions":[' +
      '{"type":"mcq","stem":"…","options":["…","…","…","…"],"answer":0,"why":"…","cite":"…","topic":"…","level":"…"},' +
      '{"type":"tf","stem":"…","answer":0,"why":"…","cite":"…","topic":"…","level":"…"},' +
      '{"type":"blank","stem":"… ____ …","answers":["پاسخ","پاسخِ جایگزین"],"why":"…","cite":"…","topic":"…","level":"…"},' +
      '{"type":"short","stem":"…","model":"پاسخِ نمونه، دو جمله","keywords":["کلیدواژه۱","کلیدواژه۲","کلیدواژه۳"],"why":"…","cite":"…","topic":"…","level":"…"}' +
      "]}\n" +
      "قواعد: هر سؤال از محتوای همین جزوه باشد. " +
      "برای mcq: answer شمارهٔ گزینهٔ درست از صفر و گزینه‌های غلط نزدیک و باورپذیر. " +
      "برای tf: answer=۰ یعنی صحیح و answer=۱ یعنی غلط. " +
      "برای blank: answers فهرستِ پاسخ‌های پذیرفتنی، هر کدام یک یا دو کلمه، بدونِ ____ . " +
      "برای short: keywords سه تا پنج واژهٔ کلیدی که پاسخِ درست باید داشته باشد. " +
      "topic حداکثر سه کلمه." +
      (forExam ? " سطحِ سؤال‌ها را پخش کن." : "")
    );
  }

  function normQuestions(obj) {
    var list = (obj && obj.questions) || (Array.isArray(obj) ? obj : null);
    if (!list || !list.length) return [];
    return list
      .map(function (q, i) {
        var stem = String(q.stem || "").trim();
        if (!stem) return null;

        var type = String(q.type || "").toLowerCase();
        if (["mcq", "tf", "blank", "short"].indexOf(type) < 0) {
          type = Array.isArray(q.options) && q.options.length >= 2 ? "mcq" : "short";
        }

        var base = {
          n: i + 1,
          type: type,
          stem: stem,
          why: String(q.why || "").trim(),
          cite: String(q.cite || "").trim(),
          topic: String(q.topic || "عمومی").trim(),
          level: String(q.level || "متوسط")
        };

        if (type === "tf") {
          base.options = ["صحیح", "غلط"];
          base.answer = tfIndex(q.answer);
          return base;
        }

        if (type === "mcq") {
          var opts = Array.isArray(q.options) ? q.options.slice(0, 5).map(String) : [];
          if (opts.length < 2) return null;
          var ans = +q.answer;
          if (isNaN(ans) || ans < 0 || ans >= opts.length) ans = 0;
          base.options = opts;
          base.answer = ans;
          return base;
        }

        if (type === "blank") {
          var arr = Array.isArray(q.answers) ? q.answers : q.answer != null ? [q.answer] : [];
          arr = arr
            .map(function (s) {
              return String(s).replace(/_{2,}/g, " ").trim();
            })
            .filter(Boolean)
            .slice(0, 5);
          if (!arr.length) return null;
          base.answers = arr;
          return base;
        }

        var kw = Array.isArray(q.keywords)
          ? q.keywords
              .map(function (s) {
                return String(s).trim();
              })
              .filter(Boolean)
              .slice(0, 8)
          : [];
        base.model = String(q.model || q.answer || "").trim();
        base.keywords = kw;
        if (!base.model && !kw.length) return null;
        return base;
      })
      .filter(Boolean);
  }

  function buildQuestions(n, mix) {
    if (isSample()) {
      const questions=DEMO_QS.slice();
      if (state.buildingExam) questions.reverse();
      return Promise.resolve(questions.slice(0,n));
    }
    if(!state.note) return Promise.reject(Error("اول جزوه را باز کن."));
    return chat(
      [
        {
          role: "system",
          content:
            "تو معلمی هستی که از جزوهٔ دانش‌آموز سؤال می‌سازد. فقط از متنِ جزوه، بدونِ دانشِ بیرونی. " +
            "خروجی همیشه JSONِ معتبر و بدونِ توضیحِ اضافه."
        },
        { role: "user", content: genPrompt(n, mix) }
      ],
      { tokens: 3400 }
    ).then(function (txt) {
      var qs = normQuestions(parseJson(txt));
      if (!qs.length) throw new Error("سؤال‌ها ساخته نشد؛ دوباره بزن.");
      return qs;
    });
  }

  /* رندرِ مشترکِ یک سؤال در تمرین و آزمون.
     value: شمارهٔ گزینه یا رشتهٔ پاسخ — onChange فقط مقدار را ذخیره می‌کند. */
  function paintQuestion(host, q, value, onChange, locked) {
    host.innerHTML = "";

    if (q.type !== "mcq") {
      var tag = document.createElement("span");
      tag.className = "kw-q__type";
      tag.textContent = TYPE_LABEL[q.type] || "سؤال";
      host.appendChild(tag);
    }

    var stem = document.createElement("p");
    stem.className = "kw-q__stem";
    stem.textContent = q.stem;
    host.appendChild(stem);

    if (q.type === "mcq" || q.type === "tf") {
      var opts = q.type === "tf" ? ["صحیح", "غلط"] : q.options || [];
      var ul = document.createElement("ul");
      ul.className = "kw-opts" + (q.type === "tf" ? " kw-opts--tf" : "");
      opts.forEach(function (opt, idx) {
        var li = document.createElement("li");
        var b = document.createElement("button");
        b.type = "button";
        b.className = "kw-opt" + (hasVal(value) && +value === idx ? " is-picked" : "");
        b.dataset.idx = idx;
        b.disabled = !!locked;
        b.innerHTML =
          '<span class="kw-opt__key">' + toFa(idx + 1) + "</span><span>" + escapeHtml(opt) + "</span>";
        b.addEventListener("click", function () {
          if (!locked) onChange(idx);
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      host.appendChild(ul);
      return;
    }

    var wrap = document.createElement("div");
    wrap.className = "kw-answer";

    if (q.type === "blank") {
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "kw-input kw-answer__input";
      inp.placeholder = "پاسخِ کوتاه…";
      inp.setAttribute("aria-label", "پاسخِ جای‌خالی");
      inp.value = typeof value === "string" ? value : "";
      inp.disabled = !!locked;
      inp.autocomplete = "off";
      inp.addEventListener("input", function () {
        onChange(inp.value);
      });
      wrap.appendChild(inp);
    } else {
      var ta = document.createElement("textarea");
      ta.className = "kw-input kw-answer__area";
      ta.rows = 3;
      ta.placeholder = "با جمله‌های خودت جواب بده…";
      ta.setAttribute("aria-label", "پاسخِ تشریحی");
      ta.value = typeof value === "string" ? value : "";
      ta.disabled = !!locked;
      ta.addEventListener("input", function () {
        onChange(ta.value);
      });
      wrap.appendChild(ta);
    }

    host.appendChild(wrap);
  }

  function drillStart() {
    var btn = $("kwDrillStart");
    btn.disabled = true;
    btn.textContent = "در حال ساخت…";
    state.buildingExam=false;
    buildQuestions(10, "mix")
      .then(function (qs) {
        state.drill = { qs: qs, i: 0, val: null, conf: null, answered: false, right: 0, log: [] };
        $("kwDrillEmpty").hidden = true;
        $("kwDrillBody").hidden = false;
        paintDrill();
      })
      .catch(function (err) {
        $("kwDrillEmpty").hidden = false;
        btn.disabled = false;
        btn.textContent = "ساختِ ۱۰ سؤال";
        var p = $("kwDrillEmpty").querySelector("p");
        if (p) p.textContent = (err && err.message) || "خطا در ساختِ سؤال.";
      });
  }

  function paintDrill() {
    var d = state.drill;
    if (!d) return;
    var q = d.qs[d.i];
    $("kwDrillCount").hidden = false;
    $("kwDrillCount").textContent = toFa(d.right) + " درست از " + toFa(d.i + (d.answered ? 1 : 0));
    $("kwDrillStep").textContent = "سؤال " + toFa(d.i + 1) + " از " + toFa(d.qs.length);
    $("kwDrillBar").style.width = ((d.i + (d.answered ? 1 : 0)) / d.qs.length) * 100 + "%";

    var host = $("kwDrillQ");
    paintQuestion(host, q, d.val, function (v) {
      if (d.answered || d.grading) return;
      d.val = v;
      if (q.type === "mcq" || q.type === "tf") {
        paintDrill();
      } else {
        /* تایپ نباید رندر را از نو بسازد وگرنه فوکوس می‌پرد */
        $("kwDrillConf").hidden = !hasVal(v);
      }
    }, d.answered || d.grading);

    $("kwDrillConf").hidden = d.answered || d.grading || !hasVal(d.val);
    $("kwDrillNext").hidden = !d.answered;
    $("kwDrillNext").textContent = d.i + 1 >= d.qs.length ? "دیدنِ نتیجه" : "سؤالِ بعد";
    $("kwDrillSkip").hidden = d.answered || d.grading;

    if (d.grading) {
      $("kwDrillFb").hidden = false;
      $("kwDrillFb").className = "kw-feedback is-waiting";
      $("kwDrillFb").textContent = "در حال تصحیحِ پاسخ…";
    } else {
      $("kwDrillFb").hidden = !d.answered;
    }

    Array.prototype.forEach.call($("kwDrillConf").querySelectorAll("[data-conf]"), function (b) {
      b.classList.toggle("is-on", d.conf === b.dataset.conf);
    });

    if (d.answered) revealDrill();
    if(!d.grading && !db.running){
      if(db.note!==state.note){db.exam=null;db.practiced=false;}
      db.note=state.note;
      db.practice=d;
      save();
    }
  }

  function revealDrill() {
    var d = state.drill;
    var q = d.qs[d.i];
    var fb = $("kwDrillFb");
    var g = d.grade || gradeQ(q, d.val);
    var ok = g.ok;

    Array.prototype.forEach.call($("kwDrillQ").querySelectorAll(".kw-opt"), function (b) {
      var i = +b.dataset.idx;
      b.disabled = true;
      b.classList.remove("is-picked");
      if (i === +q.answer) b.classList.add("is-right");
      else if (hasVal(d.val) && i === +d.val) b.classList.add("is-wrong");
    });

    var inp = $("kwDrillQ").querySelector(".kw-answer__input, .kw-answer__area");
    if (inp) {
      inp.disabled = true;
      inp.classList.add(ok ? "is-right" : "is-wrong");
    }

    var extra = "";
    if (q.type === "blank") {
      extra = '<p class="kw-feedback__cite">پاسخِ درست: ' + escapeHtml(correctText(q)) + "</p>";
    } else if (q.type === "short") {
      var judge;
      if (!hasVal(d.val)) {
        judge = '<p class="kw-feedback__cite">بی‌پاسخ گذاشتی.</p>';
      } else if (d.grade && d.grade.ai) {
        judge =
          '<p class="kw-feedback__cite">داوریِ هوش مصنوعی' +
          (d.grade.why ? ": " + escapeHtml(d.grade.why) : "") +
          ' <span class="kw-feedback__score">انطباق ' +
          toFa(Math.round(d.grade.score * 100)) +
          "٪</span></p>";
      } else if (g.cov != null) {
        judge =
          '<p class="kw-feedback__cite">تصحیحِ هوش مصنوعی ممکن نشد؛ با پوششِ کلیدواژه سنجیده شد (' +
          toFa(Math.round(g.cov * 100)) +
          "٪). خودت را با پاسخِ نمونه بسنج.</p>";
      } else {
        judge = "";
      }
      extra =
        judge + '<p class="kw-feedback__cite">پاسخِ نمونه: ' + escapeHtml(q.model || "") + "</p>";
    }

    fb.hidden = false;
    fb.className = "kw-feedback " + (ok ? "is-right" : "is-wrong");
    fb.innerHTML =
      "<strong>" +
      (ok ? "درست بود." : "غلط بود.") +
      "</strong> " +
      escapeHtml(q.why || "") +
      extra +
      (q.cite ? '<p class="kw-feedback__cite">ارجاع: ' + escapeHtml(q.cite) + "</p>" : "");

    if(d.log.length>d.i)return;
    if (!ok) addMistake(q);
    mark(q.topic, ok);
    if (ok) d.right++;
    d.log.push({ q: q, val: d.val, ok: ok, conf: d.conf });
    log("drill");
    paintStats();
  }

  function drillAnswer(conf) {
    var d = state.drill;
    if (!d || d.answered || d.grading) return;
    if (!hasVal(d.val)) return;
    d.conf = conf;
    var q = d.qs[d.i];

    /* تشریحی را مدل تصحیح می‌کند، پس یک قدمِ غیرهمگام لازم است */
    if (q.type === "short") {
      d.grading = true;
      paintDrill();
      var snapshot = d.i;
      gradeShort([{ q: q, ans: d.val }])
        .then(function (res) {
          if (state.drill !== d || d.i !== snapshot) return;
          d.grade = res && res[0] ? { ok: res[0].ok, score: res[0].score, why: res[0].why, ai: true } : null;
        })
        .catch(function () {
          if (state.drill !== d || d.i !== snapshot) return;
          d.grade = null;
        })
        .then(function () {
          if (state.drill !== d || d.i !== snapshot) return;
          d.grading = false;
          d.answered = true;
          paintDrill();
        });
      return;
    }

    d.answered = true;
    paintDrill();
  }

  function drillNext() {
    var d = state.drill;
    if (!d) return;
    if (d.i + 1 >= d.qs.length) {
      if (!d.summaryShown) {
        d.summaryShown = true;
        drillSummary();
      }
      return;
    }
    d.i++;
    d.val = null;
    d.conf = null;
    d.answered = false;
    d.grading = false;
    d.grade = null;
    $("kwDrillFb").hidden = true;
    paintDrill();
  }

  function drillSummary() {
    var d = state.drill;
    var host = $("kwDrillQ");
    var pct = Math.round((d.right / d.qs.length) * 100);

    var calib = { low: [0, 0], mid: [0, 0], high: [0, 0] };
    d.log.forEach(function (x) {
      var c = calib[x.conf || "mid"];
      c[0]++;
      if (x.ok) c[1]++;
    });

    host.innerHTML =
      '<div class="kw-result__top"><span class="kw-result__score">' +
      toFa(pct) +
      "٪</span><span class=\"kw-result__meta\">" +
      toFa(d.right) +
      " از " +
      toFa(d.qs.length) +
      " درست</span></div>" +
      '<table class="kw-table"><thead><tr><th>مطمئن‌بودن</th><th>تعداد</th><th>درست</th></tr></thead><tbody>' +
      ["high", "mid", "low"]
        .map(function (k) {
          var label = k === "high" ? "زیاد" : k === "mid" ? "متوسط" : "کم";
          var c = calib[k];
          return "<tr><td>" + label + "</td><td>" + toFa(c[0]) + "</td><td>" + toFa(c[1]) + "</td></tr>";
        })
        .join("") +
      "</tbody></table>" +
      '<p class="kw-hint">اگر جایی «زیاد» زده‌ای و غلط بوده، آن همان بدفهمی است؛ برو سراغش.</p>';

    $("kwDrillConf").hidden = true;
    $("kwDrillFb").hidden = true;
    $("kwDrillNext").hidden = false;
    if(db.note!==state.note) db.exam=null;
    db.note=state.note;
    db.practice=null;
    db.practiced=true;
    save();
    host.insertAdjacentHTML("beforeend",'<button class="btn btn-primary" id="goExam">رفتن به آزمون</button>');
    $("goExam").onclick=()=>tab("kwExam");
    $("kwDrillNext").textContent = "تمرینِ تازه";
    $("kwDrillNext").onclick = function () {
      $("kwDrillNext").onclick = null;
      $("kwDrillBody").hidden = true;
      $("kwDrillEmpty").hidden = false;
      $("kwDrillStart").disabled = false;
      $("kwDrillStart").textContent = "ساختِ ۱۰ سؤالِ تازه";
      state.drill = null;
    };
    $("kwDrillSkip").hidden = true;
    $("kwDrillStep").textContent = "نتیجهٔ تمرین";
    $("kwDrillBar").style.width = "100%";
  }

  /* ----------------------------------------------------------------- ۳) آزمون */

  function examStart() {
    var n = +$("kwExamN").value || 10;
    var min = +$("kwExamMin").value || 15;
    var mix = $("kwExamMix").value;
    var neg = +$("kwExamNeg").value || 0;
    var btn = $("kwExamStart");

    btn.disabled = true;
    $("kwExamStatus").textContent = "سؤال‌ها ساخته می‌شوند…";

    state.examDone = null;
    state.buildingExam=true;
    buildQuestions(n, mix)
      .then(function (qs) {
        state.exam = {
          qs: qs,
          i: 0,
          ans: qs.map(function () {
            return null;
          }),
          flags: qs.map(function () {
            return false;
          }),
          grades: {},
          left: min * 60,
          neg: neg,
          t0: Date.now(),
          per: qs.map(function () {
            return 0;
          }),
          tickAt: Date.now()
        };
        $("kwExamSetup").hidden = true;
        $("kwExamRun").hidden = false;
        $("kwExamResult").hidden = true;
        paintExam();
        startTimer();
      })
      .catch(function (err) {
        $("kwExamStatus").textContent = (err && err.message) || "ساختِ سؤال ممکن نشد.";
        btn.disabled = false;
      });
  }

  function checkpoint(){
    const e=state.exam;
    if(!e || e.finishing)return;
    if(db.note!==state.note){db.practiced=false;db.practice=null;db.exam=null;}
    db.note=state.note;
    e.deadline ||= e.t0 + e.left*1000;
    db.running=e;
    save();
  }
  function startTimer() {
    stopTimer();
    state.exam.timer = setInterval(function () {
      var e = state.exam;
      if (!e) return;
      var now = Date.now();
      e.per[e.i] += now - e.tickAt;
      e.tickAt = now;
      e.left=Math.ceil((e.deadline-now)/1000);
      if (e.left <= 0) {
        e.left = 0;
        paintTimer();
        finishExam(true);
        return;
      }
      paintTimer();
    }, 1000);
  }

  function stopTimer() {
    if (state.exam && state.exam.timer) {
      clearInterval(state.exam.timer);
      state.exam.timer = null;
    }
  }

  function paintTimer() {
    var e = state.exam;
    if (!e) return;
    var m = Math.floor(e.left / 60);
    var s = e.left % 60;
    var t = $("kwTimer");
    t.textContent = toFa(m) + ":" + (s < 10 ? "۰" : "") + toFa(s);
    t.classList.toggle("is-low", e.left <= 60);
  }

  function paintExam() {
    checkpoint();
    var e = state.exam;
    if (!e) return;
    var q = e.qs[e.i];
    $("kwExamStep").textContent = "سؤال " + toFa(e.i + 1) + " از " + toFa(e.qs.length);
    paintTimer();

    var host = $("kwExamQ");
    paintQuestion(host, q, e.ans[e.i], function (v) {
      e.ans[e.i] = v;
      if(q.type!=="mcq" && q.type!=="tf") checkpoint();
      if (q.type === "mcq" || q.type === "tf") {
        paintExam();
      } else {
        var pb = $("kwPalette").children[e.i];
        if (pb) pb.classList.toggle("is-done", hasVal(v));
      }
    }, false);

    $("kwExamFlag").classList.toggle("is-on", !!e.flags[e.i]);
    $("kwExamPrev").disabled = e.i === 0;
    $("kwExamNext").textContent = e.i + 1 >= e.qs.length ? "پایان" : "بعدی";

    var pal = $("kwPalette");
    pal.innerHTML = "";
    e.qs.forEach(function (_, idx) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "kw-pal";
      if (hasVal(e.ans[idx])) b.classList.add("is-done");
      if (e.flags[idx]) b.classList.add("is-flag");
      if (idx === e.i) b.classList.add("is-now");
      b.textContent = toFa(idx + 1);
      b.setAttribute("aria-label", "سؤال " + toFa(idx + 1));
      b.addEventListener("click", function () {
        e.per[e.i] += Date.now() - e.tickAt;
        e.tickAt = Date.now();
        e.i = idx;
        paintExam();
      });
      pal.appendChild(b);
    });
  }

  function finishExam(auto) {
    var e = state.exam;
    if (!e || e.finishing) return;
    if (!auto && !confirm("آزمون تمام شود؟")) return;
    e.finishing = true;
    e.per[e.i] += Date.now() - e.tickAt;
    stopTimer();
    $("kwExamRun").hidden = true;
    $("kwExamResult").hidden = false;

    var shorts = [];
    e.qs.forEach(function (q, i) {
      if (q.type === "short" && hasVal(e.ans[i])) shorts.push({ q: q, ans: e.ans[i], idx: i });
    });

    if (!shorts.length) {
      paintResult();
      state.exam = null;
      return;
    }

    $("kwExamResult").innerHTML =
      '<div class="kw-card"><p class="kw-hint kw-hint--center">در حال تصحیحِ پاسخ‌های تشریحی…</p></div>';

    gradeShort(shorts)
      .then(function (res) {
        if (res) {
          res.forEach(function (g, k) {
            if (g) e.grades[shorts[k].idx] = g;
          });
        }
      })
      .catch(function () {
        /* داوری نیامد؛ در بازبینی با پوششِ کلیدواژه سنجیده و همان‌جا گفته می‌شود */
      })
      .then(function () {
        paintResult();
        state.examDone = e;
        state.exam = null;
      });
  }

  function paintResult() {
    /* db.exam فقط خلاصهٔ ذخیره‌شده است و qs ندارد — با آن اشتباه گرفته نشود */
    var e = state.exam || state.examDone;
    if (!e || !e.qs || !e.qs.length) return;
    var right = 0;
    var wrong = 0;
    var blank = 0;
    var topics = {};
    var types = { unknown: 0, slip: 0, miscon: 0 };

    e.qs.forEach(function (q, i) {
      var v = e.ans[i];
      var filled = hasVal(v);
      var ok = filled && gradeFor(e, q, i).ok;
      if (!filled) blank++;
      else if (ok) right++;
      else wrong++;

      topics[q.topic] = topics[q.topic] || { r: 0, w: 0 };
      if (filled) {
        if (ok) topics[q.topic].r++;
        else topics[q.topic].w++;
      }

      if (!filled) types.unknown++;
      else if (ok) return;
      else if (e.per[i] && e.per[i] < 8000) types.slip++;
      else types.miscon++;
    });

    var score = right - e.neg * wrong;
    var pct = Math.max(0, Math.round((score / e.qs.length) * 100));
    e.ended ||= Date.now();
    var total = Math.round((e.t0 ? (e.ended - e.t0) / 1000 : 0) || 0);

    var bars = Object.keys(topics)
      .map(function (t) {
        var v = topics[t];
        var p = v.r + v.w ? Math.round((v.r / (v.r + v.w)) * 100) : 0;
        return (
          '<div class="kw-bar__row"><span class="kw-bar__name">' +
          escapeHtml(t) +
          '</span><span class="kw-bar__track"><span class="kw-bar__fill" style="width:' +
          p +
          '%"></span></span><span class="kw-bar__val">' +
          toFa(p) +
          "٪</span></div>"
        );
      })
      .join("");

    var weak = Object.keys(topics)
      .map(function (t) {
        var v = topics[t];
        return { t: t, p: v.r + v.w ? v.r / (v.r + v.w) : 0 };
      })
      .sort(function (a, b) {
        return a.p - b.p;
      })
      .slice(0, 2);

    var plan = [];
    if (types.unknown) plan.push(toFa(types.unknown) + " سؤال را خالی گذاشتی — همان‌ها را از جزوه بخوان و دوباره بزن.");
    if (weak.length) plan.push("فردا ۱۵ دقیقه روی «" + escapeHtml(weak[0].t) + "»؛ ضعیف‌ترین موضوعِ این آزمون.");
    plan.push("۱۰ کارت مرور از همین فصل بساز و فردا مرور کن.");
    plan.push("یک آزمونِ ۱۰ سؤالی از همان موضوع بگیر؛ فاصلهٔ کوتاه بهتر از مرورِ طولانی است.");

    /* بازبینیِ کلِ برگه: هر سؤال با پاسخِ درست، دلیل و ارجاع */
    var reviewList = e.qs.map(function (q, i) {
      var v = e.ans[i];
      var filled = hasVal(v);
      var g = filled ? gradeFor(e, q, i) : { ok: false, empty: true };
      var mine = myText(q, v);
      var judge =
        q.type === "short"
          ? g.ai
            ? '<p class="kw-review__cov">داوریِ هوش مصنوعی' +
              (g.why ? ": " + escapeHtml(g.why) : "") +
              " · انطباق " +
              toFa(Math.round((g.score || 0) * 100)) +
              "٪</p>"
            : g.cov != null
              ? '<p class="kw-review__cov">تصحیحِ هوش مصنوعی ممکن نشد؛ با پوششِ کلیدواژه سنجیده شد (' +
                toFa(Math.round(g.cov * 100)) +
                "٪).</p>"
              : ""
          : "";
      var html =
        '<div class="kw-review ' +
        (g.ok ? "is-right" : filled ? "is-wrong" : "is-empty") +
        '"><div class="kw-review__head"><span class="kw-review__no">' +
        toFa(i + 1) +
        '</span><span class="kw-review__type">' +
        (TYPE_LABEL[q.type] || "سؤال") +
        '</span><span class="kw-review__verdict">' +
        (g.ok ? "درست" : filled ? "غلط" : "بی‌پاسخ") +
        '</span></div><p class="kw-review__q">' +
        escapeHtml(q.stem) +
        "</p>" +
        (mine ? '<p class="kw-review__mine">پاسخِ تو: ' + escapeHtml(mine.slice(0, 240)) + "</p>" : "") +
        /* وقتی گزینه/جای‌خالی درست است، تکرارِ پاسخِ درست فقط شلوغی است */
        (g.ok && q.type !== "short"
          ? ""
          : '<p class="kw-review__model">پاسخِ درست: ' +
            escapeHtml(correctText(q).slice(0, 320)) +
            "</p>") +
        (q.why ? '<p class="kw-review__why">' + escapeHtml(q.why) + "</p>" : "") +
        judge +
        (q.cite ? '<p class="kw-review__cite">ارجاع: ' + escapeHtml(q.cite) + "</p>" : "") +
        "</div>";
      return { ok: g.ok, html: html };
    });

    var allHtml = reviewList
      .map(function (r) {
        return r.html;
      })
      .join("");
    var wrongList = reviewList.filter(function (r) {
      return !r.ok;
    });
    var wrongHtml = wrongList
      .map(function (r) {
        return r.html;
      })
      .join("");

    /* تشریحی‌ای که داوریِ مدل برایش نیامده است */
    var fellBack = e.qs.some(function (q, i) {
      return q.type === "short" && hasVal(e.ans[i]) && !(e.grades && e.grades[i]);
    });

    var reviewBlock =
      '<h3 class="kw-sub">بازبینیِ برگه</h3>' +
      '<p class="kw-hint">هر سؤال با پاسخِ درست، دلیل و ارجاع به جزوه. جای‌خالی با مقایسهٔ پاسخ سنجیده می‌شود و تشریحی را هوش مصنوعی داوری می‌کند؛ املا و جمله‌بندی ایراد نیست.</p>' +
      '<div class="kw-review__filter" role="group" aria-label="نمایشِ بازبینی">' +
      '<button type="button" class="kw-chip' +
      (wrongList.length ? " is-on" : "") +
      '" data-rv="wrong">فقط غلط‌ها و بی‌پاسخ (' +
      toFa(wrongList.length) +
      ")</button>" +
      '<button type="button" class="kw-chip' +
      (wrongList.length ? "" : " is-on") +
      '" data-rv="all">همهٔ سؤال‌ها (' +
      toFa(reviewList.length) +
      ")</button>" +
      (fellBack ? '<button type="button" class="kw-chip kw-chip--solid" id="kwRegrade">تصحیحِ دوباره با هوش مصنوعی</button>' : "") +
      "</div>" +
      (wrongList.length
        ? ""
        : '<p class="kw-hint">همه را درست زدی — با «همهٔ سؤال‌ها» یک بارِ دیگر برگه را ببین.</p>') +
      '<div class="kw-reviews" id="kwReviews">' +
      (wrongList.length ? wrongHtml : allHtml) +
      "</div>";

    $("kwExamResult").innerHTML =
      '<div class="kw-card">' +
      '<div class="kw-result__top"><span class="kw-result__score">' +
      toFa(pct) +
      '٪</span><span class="kw-result__meta">' +
      toFa(right) +
      " درست · " +
      toFa(wrong) +
      " غلط · " +
      toFa(blank) +
      " بی‌پاسخ · " +
      toFa(Math.round(total / 60)) +
      " دقیقه</span></div>" +
      '<p class="kw-hint">نمرهٔ خام: ' +
      toFa(Math.round(score * 10) / 10) +
      " از " +
      toFa(e.qs.length) +
      (e.neg ? " (با نمرهٔ منفیِ یک‌سوم)" : "") +
      "</p>" +
      '<h3 class="kw-sub">تسلط موضوعی</h3><div class="kw-bars">' +
      bars +
      "</div>" +
      '<h3 class="kw-sub">نوعِ خطا</h3>' +
      '<table class="kw-table"><thead><tr><th>ندانستن</th><th>بدفهمی</th><th>بی‌دقتی</th></tr></thead><tbody><tr><td>' +
      toFa(types.unknown) +
      "</td><td>" +
      toFa(types.miscon) +
      "</td><td>" +
      toFa(types.slip) +
      "</td></tr></tbody></table>" +
      '<p class="kw-hint">بی‌دقتی = پاسخِ غلط در کمتر از ۸ ثانیه؛ بقیه بدفهمی حساب می‌شود.</p>' +
      reviewBlock +
      '<h3 class="kw-sub">برنامهٔ جبران</h3><ol class="kw-plan__list">' +
      plan
        .map(function (p) {
          return "<li>" + p + "</li>";
        })
        .join("") +
      "</ol>" +
      '<div class="kw-quiz__foot"><button type="button" class="btn btn-ghost" id="kwExamAgain">آزمونِ تازه</button></div>' +
      "</div>";

    var rg = $("kwRegrade");
    if (rg) {
      rg.addEventListener("click", function () {
        var shorts = [];
        e.qs.forEach(function (q, i) {
          if (q.type === "short" && hasVal(e.ans[i])) shorts.push({ q: q, ans: e.ans[i], idx: i });
        });
        if (!shorts.length) return;
        rg.disabled = true;
        rg.textContent = "در حال تصحیح…";
        gradeShort(shorts)
          .then(function (res) {
            if (res) {
              res.forEach(function (g, k) {
                if (g) e.grades[shorts[k].idx] = g;
              });
            }
          })
          .catch(function () {})
          .then(function () {
            paintResult();
          });
      });
    }

    var rvBox = $("kwReviews");
    if (rvBox) {
      var rvChips = document.querySelectorAll("#kwExamResult [data-rv]");
      Array.prototype.forEach.call(rvChips, function (c) {
        c.addEventListener("click", function () {
          Array.prototype.forEach.call(rvChips, function (x) {
            x.classList.toggle("is-on", x === c);
          });
          rvBox.innerHTML = c.dataset.rv === "all" ? allHtml : wrongHtml;
        });
      });
    }

    if (!e.counted) {
      e.counted = true;
      db.running=null;
      db.last=e;
      e.qs.forEach((q,i)=>{if(!hasVal(e.ans[i]) || !gradeFor(e,q,i).ok)addMistake(q,true);});
      db.exam = { at: Date.now(), pct: pct, right: right, wrong: wrong, blank: blank, topics: topics };
      Object.keys(topics).forEach(function (t) {
        var v = topics[t];
        db.mastery[t] = db.mastery[t] || { r: 0, w: 0 };
        db.mastery[t].r += v.r;
        db.mastery[t].w += v.w;
      });
      log("exam", e.qs.length);
      save();
    }
    paintStats();
    paintDash();

    $("kwExamResult").insertAdjacentHTML("afterbegin",'<a class="btn btn-primary" href="path.html#review">مرور کارت‌های من</a>');
    $("kwExamAgain").addEventListener("click", function () {
      $("kwExamResult").hidden = true;
      $("kwExamSetup").hidden = false;
      $("kwExamStart").disabled = false;
      $("kwExamStatus").textContent = "";
    });
  }

  /* --------------------------------------------------------------- ۴) پیشرفت */

  function totals() {
    var r = 0;
    var w = 0;
    Object.keys(db.mastery).forEach(function (t) {
      r += db.mastery[t].r;
      w += db.mastery[t].w;
    });
    return { r: r, w: w, pct: r + w ? Math.round((r / (r + w)) * 100) : 0 };
  }

  function paintStats() {
    var t = totals();
    var acts = db.activity[today()] || { ask: 0, drill: 0, exam: 0 };
    var open = db.mistakes.filter(function (m) {
      return !m.fixed;
    }).length;

    $("kwStats").innerHTML =
      '<div class="kw-stat"><span class="kw-stat__num">' +
      toFa(t.pct) +
      '٪</span><span class="kw-stat__label">تسلطِ کلی</span></div>' +
      '<div class="kw-stat"><span class="kw-stat__num">' +
      toFa(db.cards.length) +
      '</span><span class="kw-stat__label">کارتِ مرور</span></div>' +
      '<div class="kw-stat"><span class="kw-stat__num">' +
      toFa(open) +
      '</span><span class="kw-stat__label">اشتباهِ باز</span></div>' +
      '<div class="kw-stat"><span class="kw-stat__num">' +
      toFa((acts.drill || 0) + (acts.exam || 0)) +
      '</span><span class="kw-stat__label">سؤالِ امروز</span></div>';
  }

  function radarSvg() {
    var entries = Object.keys(db.mastery)
      .map(function (t) {
        var v = db.mastery[t];
        return { t: t, p: v.r + v.w ? v.r / (v.r + v.w) : 0 };
      })
      .sort(function (a, b) {
        return b.r + b.w - (a.r + a.w);
      })
      .slice(0, 6);

    if (entries.length < 3) {
      return '<p class="kw-hint">برای نمودارِ رادارِ دست‌کم سه موضوع لازم است. یک تمرین بزن تا ساخته شود.</p>';
    }

    var cx = 130;
    var cy = 120;
    var R = 88;
    var n = entries.length;
    var rings = [0.25, 0.5, 0.75, 1];

    function pt(i, v) {
      var ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      return [cx + Math.cos(ang) * R * v, cy + Math.sin(ang) * R * v];
    }

    var grid = rings
      .map(function (r) {
        var d = "";
        for (var i = 0; i < n; i++) {
          var p = pt(i, r);
          d += (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1);
        }
        return '<path d="' + d + 'Z" fill="none" stroke="rgba(167,169,211,0.14)" stroke-width="1"/>';
      })
      .join("");

    var spokes = entries
      .map(function (_, i) {
        var p = pt(i, 1);
        return (
          '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) +
          '" stroke="rgba(167,169,211,0.12)" stroke-width="1"/>'
        );
      })
      .join("");

    var poly = entries
      .map(function (e, i) {
        var p = pt(i, Math.max(0.06, e.p));
        return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1);
      })
      .join("");

    var labels = entries
      .map(function (e, i) {
        var p = pt(i, 1.16);
        var anchor = p[0] > cx + 4 ? "start" : p[0] < cx - 4 ? "end" : "middle";
        return (
          '<text x="' + p[0].toFixed(1) + '" y="' + (p[1] + 4).toFixed(1) + '" fill="#aeb0cb" font-size="9.5" text-anchor="' +
          anchor + '" font-family="Leila, Peyda, sans-serif">' + escapeHtml(e.t.slice(0, 14)) + "</text>"
        );
      })
      .join("");

    return (
      '<svg viewBox="0 0 260 240" role="img" aria-label="نمودار تسلط موضوعی">' +
      grid + spokes +
      '<path d="' + poly + 'Z" fill="rgba(48,54,152,0.28)" stroke="#6c71b6" stroke-width="1.6"/>' +
      labels +
      "</svg>"
    );
  }

  function heatSvg() {
    var days = 42;
    var cells = [];
    var max = 1;
    var start = new Date();
    start.setDate(start.getDate() - (days - 1));

    for (var i = 0; i < days; i++) {
      var d = new Date(start);
      d.setDate(start.getDate() + i);
      var k =
        d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      var a = db.activity[k];
      var v = a ? (a.ask || 0) + (a.drill || 0) + (a.exam || 0) : 0;
      if (v > max) max = v;
      cells.push({ k: k, v: v });
    }

    /* چیدمانِ نواری: هر ردیف دو هفته (۱۴ روز)، سه ردیف = شش هفته */
    var perRow = 14;
    var cell = 26;
    var gap = 6;
    var svg = "";
    cells.forEach(function (c, i) {
      var col = i % perRow;
      var row = Math.floor(i / perRow);
      var alpha = c.v ? 0.16 + (c.v / max) * 0.72 : 0;
      var fill = c.v ? "rgba(48,54,152," + alpha.toFixed(2) + ")" : "rgba(255,255,255,0.05)";
      svg +=
        '<rect x="' + (col * (cell + gap)) + '" y="' + (row * (cell + gap)) + '" width="' + cell + '" height="' + cell +
        '" rx="6" fill="' + fill + '"><title>' + c.k + " — " + c.v + "</title></rect>";
    });

    var rows = Math.ceil(days / perRow);
    var W = perRow * (cell + gap) - gap;
    var H = rows * (cell + gap) - gap;

    return (
      '<div class="kw-heat__plot">' +
        '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="هیت‌مپ شش هفته">' + svg + "</svg>" +
      "</div>" +
      '<div class="kw-heat__legend" aria-hidden="true">' +
        "<span>کم</span>" +
        '<i style="background:rgba(255,255,255,0.05)"></i>' +
        '<i style="background:rgba(48,54,152,0.22)"></i>' +
        '<i style="background:rgba(48,54,152,0.5)"></i>' +
        '<i style="background:rgba(48,54,152,0.88)"></i>' +
        "<span>زیاد</span>" +
      "</div>"
    );
  }

  function paintDash() {
    $("kwRadar").innerHTML = radarSvg();
    $("kwHeat").innerHTML = heatSvg();

    var open = db.mistakes.filter(function (m) {
      return !m.fixed;
    });
    var weak = Object.keys(db.mastery)
      .map(function (t) {
        var v = db.mastery[t];
        return { t: t, p: v.r + v.w ? v.r / (v.r + v.w) : 0 };
      })
      .sort(function (a, b) {
        return a.p - b.p;
      });

    var plan = [];
    if (open.length) plan.push("۱۰ دقیقه: " + toFa(Math.min(3, open.length)) + " اشتباهِ باز را از «اشتباه‌های طلایی» دوباره حل کن.");
    if (db.cards.length) plan.push(toFa(Math.min(15, db.cards.length)) + " کارتِ مرور (شروع از قدیمی‌ترین).");
    if (weak.length) plan.push("یک تمرینِ ۱۰ سؤالی از «" + escapeHtml(weak[0].t) + "» — ضعیف‌ترین موضوعِ فعلی.");
    if (!plan.length) plan.push("یک تمرینِ ۱۰ سؤالی بزن تا داده‌ات ساخته شود.");

    $("kwPlanList").innerHTML = plan
      .map(function (p) {
        return "<li>" + p + "</li>";
      })
      .join("");
  }

  function paintMistakes() {
    var list = $("kwMistakeList");
    var empty = $("kwMistakeEmpty");
    $("kwMistakeCount").textContent = toFa(db.mistakes.length);
    list.innerHTML = "";
    if (!db.mistakes.length) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    db.mistakes.slice(0, 12).forEach(function (m) {
      var li = document.createElement("li");
      li.className = "kw-mitem";
      li.innerHTML =
        '<span class="kw-mitem__topic">' +
        escapeHtml(m.topic) +
        "</span>" +
        '<p class="kw-mitem__q">' +
        escapeHtml(String(m.stem).slice(0, 160)) +
        "</p>" +
        (m.right ? '<p class="kw-mitem__note">پاسخِ درست: ' + escapeHtml(String(m.right).slice(0, 90)) + "</p>" : "") +
        '<div class="kw-mitem__acts"><button type="button" class="kw-mini" data-fix="' +
        m.id +
        '">' +
        (m.fixed ? "برگرداندن" : "حل شد") +
        "</button></div>";
      list.appendChild(li);
    });
    Array.prototype.forEach.call(list.querySelectorAll("[data-fix]"), function (b) {
      b.addEventListener("click", function () {
        var m = db.mistakes.filter(function (x) {
          return x.id === b.dataset.fix;
        })[0];
        if (!m) return;
        m.fixed = !m.fixed;
        save();
        paintMistakes();
        paintStats();
      });
    });
  }

  /* -------------------------------------------------------------------- دمو */

  var DEMO_QS = [
    {
      n: 1,
      type: "mcq",
      stem: "خون از بطن چپ به کدام مسیر می\u200cرود؟",
      options: ["گردش ششی", "گردش عمومی", "دهلیز راست", "شش\u200cها"],
      answer: 1,
      why: "بطن چپ خون را به همهٔ بدن می\u200cفرستد؛ این مسیر گردش عمومی است. گردش ششی از بطن راست شروع می\u200cشود.",
      cite: "گردش خون دو مسیر دارد",
      topic: "گردش خون",
      level: "متوسط"
    },
    {
      n: 2,
      type: "tf",
      stem: "سرخرگ\u200cها خون را از قلب دور می\u200cکنند و دیوارهٔ ضخیم و کشسان دارند.",
      answer: 0,
      why: "فشار خون در سرخرگ\u200cها بالاست، پس دیوارهٔ ضخیم و کشسان لازم دارند؛ جهتِ جریان هم از قلب به بیرون است.",
      cite: "سرخرگ خون را از قلب دور می\u200cکند",
      topic: "رگ\u200cها",
      level: "آسان"
    },
    {
      n: 3,
      type: "blank",
      stem: "هموگلوبین داخلِ ____ قرار دارد و اکسیژن را حمل می\u200cکند.",
      answers: ["گویچهٔ قرمز", "گویچه قرمز", "گلبول قرمز"],
      why: "هموگلوبین پروتئینِ داخلِ گویچهٔ قرمز است؛ پلاسما آن را ندارد.",
      cite: "خون از پلاسما، گویچهٔ قرمز…",
      topic: "خون",
      level: "آسان"
    },
    {
      n: 4,
      type: "mcq",
      stem: "دیوارهٔ کدام حفرهٔ قلب ضخیم\u200cتر است؟",
      options: ["دهلیز چپ", "دهلیز راست", "بطن چپ", "بطن راست"],
      answer: 2,
      why: "بطن چپ خون را به کلِ بدن می\u200cفرستد، پس عضلهٔ ضخیم\u200cتری دارد.",
      cite: "قلب کیسه\u200cای عضلانی با چهار حفره",
      topic: "قلب",
      level: "متوسط"
    },
    {
      n: 5,
      type: "short",
      stem: "دستگاه لنفی چه نقشی در بدن دارد؟",
      model: "لنف مایعِ میان\u200cبافتی را جمع می\u200cکند و به خون برمی\u200cگرداند؛ در دفاعِ بدن هم نقش دارد.",
      keywords: ["مایع میان\u200cبافتی", "دفاع", "خون"],
      why: "دو کارِ اصلیِ دستگاه لنفی: برگرداندنِ مایعِ میان\u200cبافتی به خون و شرکت در دفاع.",
      cite: "دستگاه لنفی شامل…",
      topic: "دستگاه لنفی",
      level: "متوسط"
    }
  ];

  [
    ["قلب انسان چند حفره دارد؟",["دو","سه","چهار","شش"],2,"دو دهلیز و دو بطن دارد.","قلب"],
    ["خون از کدام رگ به قلب برمی‌گردد؟",["سیاهرگ","سرخرگ","مویرگ","رگ لنفی"],0,"سیاهرگ خون را به قلب بازمی‌گرداند.","رگ‌ها"],
    ["گردش ششی از کجا شروع می‌شود؟",["دهلیز چپ","بطن راست","بطن چپ","دهلیز راست"],1,"بطن راست خون را به شش‌ها می‌فرستد.","گردش خون"],
    ["کدام مورد از اجزای خون است؟",["دریچه","دهلیز","پلاکت","طحال"],2,"پلاکت از اجزای خون است.","خون"],
    ["دیوارهٔ کدام رگ فقط یک لایه یاخته دارد؟",["سرخرگ","مویرگ","سیاهرگ","آئورت"],1,"مویرگ دیواره‌ای تک‌لایه دارد.","رگ‌ها"]
  ].forEach(([stem,options,answer,why,topic],i)=>DEMO_QS.push({n:i+6,type:"mcq",stem,options,answer,why,topic,cite:"جزوهٔ نمونه · "+topic,level:"آسان"}));

  function demo(tab) {
    if (!state.note) setNote(SAMPLE_NOTE);
    if (tab === "drill") {
      state.drill = { qs: DEMO_QS.slice(), i: 0, val: null, conf: null, answered: false, right: 0, log: [] };
      $("kwDrillEmpty").hidden = true;
      $("kwDrillBody").hidden = false;
      paintDrill();
    }
    if (tab === "exam") {
      state.examDone = null;
      state.exam = {
        qs: DEMO_QS.slice(),
        i: 0,
        ans: DEMO_QS.map(function () {
          return null;
        }),
        flags: DEMO_QS.map(function () {
          return false;
        }),
        grades: {},
        left: 900,
        neg: 0,
        t0: Date.now(),
        per: DEMO_QS.map(function () {
          return 0;
        }),
        tickAt: Date.now()
      };
      $("kwExamSetup").hidden = true;
      $("kwExamRun").hidden = false;
      $("kwExamResult").hidden = true;
      paintExam();
    }
    if (tab === "dash") {
      const previous = db;
      db = {...db,activity:{}};
      db.mastery = { "گردش خون": { r: 6, w: 2 }, قلب: { r: 4, w: 3 }, "رگ‌ها": { r: 5, w: 1 }, خون: { r: 3, w: 2 } };
      var t = today();
      db.activity[t] = { ask: 3, drill: 5, exam: 10 };
      paintStats();
      paintDash();
      db=previous;
    }
    if (tab === "ask") {
      var thread = $("kwThread");
      thread.innerHTML = "";
      state.thread = [];
      pushMsg("q", "توضیح بده — دربارهٔ: «دیوارهٔ بطن چپ»", {});
      var a = pushMsg(
        "a",
        "دیوارهٔ بطن چپ ضخیم‌تر از بقیهٔ حفره‌هاست، چون خون را به همهٔ بدن می‌فرستد و باید فشارِ بیشتری بسازد. همین ضخامت است که آن را از بطن راست جدا می‌کند؛ بطن راست فقط تا شش‌ها خون می‌برد.",
        { kind: "explain" }
      );
      var c = document.createElement("span");
      c.className = "kw-msg__cite";
      c.textContent = "ارجاع: قلب کیسه‌ای عضلانی با چهار حفره";
      a.root.appendChild(c);
      state.thread.push({ role: "q" }, { role: "a" });
      threadEmpty();
    }
  }

  /* ------------------------------------------------------------------- سیم‌کشی */

  function tab(id) {
    Array.prototype.forEach.call(document.querySelectorAll(".kw__tab"), function (b) {
      var on = b.dataset.panel === id;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".kw-panel"), function (p) {
      p.hidden = p.id !== id;
    });
    hideFloat();
    if (id === "kwDash") {
      paintStats();
      paintDash();
    }
    if (id === "kwDrill") paintMistakes();
  }

  function init() {
    KEY_STORE = KY.scope(KEY_STORE);
    load();
    draft = JSON.parse(KY.getItem(DRAFT_STORE)||"{}")||{};
    state.note = db.running ? db.note : noteText() || db.note;
    if (!state.note && ["#drill","#exam"].includes(location.hash)) state.note=SAMPLE_NOTE;
    renderNote();

    Array.prototype.forEach.call(document.querySelectorAll(".kw__tab"), function (b) {
      b.addEventListener("click", function () {
        tab(b.dataset.panel);
      });
    });

    /* جزوه */
    $("kwNoteDemo").addEventListener("click", function () {
      setNote(SAMPLE_NOTE);
    });
    $("kwReadDemo").addEventListener("click", function () {
      setNote(SAMPLE_NOTE);
    });

    /* انتخاب متن */
    var read = $("kwRead");
    read.addEventListener("mouseup", function () {
      setTimeout(function () {
        var s = readSelection();
        if (!s) {
          hideFloat();
          return;
        }
        state.sel = s.text;
        $("kwQuick").hidden = false;
        showFloat(s.rect);
      }, 10);
    });
    read.addEventListener("keyup", function (e) {
      if (e.shiftKey) read.dispatchEvent(new Event("mouseup"));
    });
    document.addEventListener("mousedown", function (e) {
      if (!$("kwFloat").contains(e.target) && !read.contains(e.target)) hideFloat();
    });
    window.addEventListener("scroll", hideFloat, { passive: true });

    Array.prototype.forEach.call($("kwFloat").querySelectorAll("[data-act]"), function (b) {
      b.addEventListener("click", function () {
        var act = b.dataset.act;
        hideFloat();
        ask(act, "", state.sel);
      });
    });
    Array.prototype.forEach.call($("kwQuick").querySelectorAll("[data-act]"), function (b) {
      b.addEventListener("click", function () {
        ask(b.dataset.act, "", state.sel);
      });
    });

    /* سؤال آزاد */
    $("kwAskForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = $("kwAskInput").value.trim();
      if (!v) return;
      $("kwAskInput").value = "";
      ask("free", v, state.sel);
    });

    $("kwAskClear").addEventListener("click", function () {
      $("kwThread").innerHTML = '<div class="kw-empty" id="kwThreadEmpty"><p>گفت‌وگو پاک شد.</p></div>';
      state.thread = [];
      threadEmpty();
    });

    /* تمرین */
    $("kwDrillStart").addEventListener("click", drillStart);
    Array.prototype.forEach.call($("kwDrillConf").querySelectorAll("[data-conf]"), function (b) {
      b.addEventListener("click", function () {
        drillAnswer(b.dataset.conf);
      });
    });
    $("kwDrillNext").addEventListener("click", drillNext);
    $("kwDrillSkip").addEventListener("click", function () {
      var d = state.drill;
      if (!d) return;
      d.val = null;
      d.conf = "low";
      d.answered = true;
      paintDrill();
    });

    /* آزمون */
    $("kwExamStart").addEventListener("click", examStart);
    $("kwExamNext").addEventListener("click", function () {
      var e = state.exam;
      if (!e) return;
      if (e.i + 1 >= e.qs.length) finishExam(false);
      else {
        e.per[e.i] += Date.now() - e.tickAt;
        e.tickAt = Date.now();
        e.i++;
        paintExam();
      }
    });
    $("kwExamPrev").addEventListener("click", function () {
      var e = state.exam;
      if (!e || e.i === 0) return;
      e.per[e.i] += Date.now() - e.tickAt;
      e.tickAt = Date.now();
      e.i--;
      paintExam();
    });
    $("kwExamFlag").addEventListener("click", function () {
      var e = state.exam;
      if (!e) return;
      e.flags[e.i] = !e.flags[e.i];
      paintExam();
    });
    $("kwExamFinish").addEventListener("click", function () {
      finishExam(false);
    });

    paintMistakes();
    paintStats();
    paintDash();
    threadEmpty();

    const panel = {"#drill":"kwDrill","#exam":"kwExam","#dash":"kwDash","#ask":"kwAsk"}[location.hash];
    if(panel) tab(panel);
    if(db.practice && db.note===state.note && !db.running){
      state.drill=db.practice;
      $("kwDrillEmpty").hidden=true;
      $("kwDrillBody").hidden=false;
      paintDrill();
    }
    if(db.running){
      const e=state.exam=db.running;
      e.timer=null;
      e.left=Math.max(0,Math.ceil((e.deadline-Date.now())/1000));
      e.per[e.i]+=Math.max(0,Math.min(Date.now(),e.deadline)-e.tickAt);
      e.tickAt=Date.now();
      $("kwExamSetup").hidden=true;
      $("kwExamRun").hidden=false;
      tab("kwExam");
      paintExam();
      if(e.left)startTimer();else finishExam(true);
    }else if(db.last && panel==="kwDash"){
      $("kwExamSetup").hidden=true;
      $("kwExamResult").hidden=false;
      state.examDone=db.last;
      paintResult();
      const btn=document.createElement("button");
      btn.className="btn btn-primary";
      btn.textContent="بازبینی آخرین آزمون";
      btn.onclick=()=>tab("kwExam");
      $("kwDash").prepend(btn);
    }
    window.KH_KW = {
      demo: demo,
      ask: ask,
      state: state,
      db: db,
      tab: tab,
      drillStart: drillStart,
      examStart: examStart,
      paintResult: paintResult,
      get route() { return { worker: VIA_WORKER, endpoint: ENDPOINT, local: LOCAL }; }
    };
  }

  KY.ready.then(init).catch(KY.warn);
})();
