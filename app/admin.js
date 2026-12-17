(() => {
  const $ = id => document.getElementById(id);
  const fa = n => Number(n || 0).toLocaleString("fa-IR");
  const ROOT = location.pathname.replace(/\/app\/[^/]*$/, "/");
  const params = new URLSearchParams(location.search);
  let token = params.get("k") || "";
  let tokenDeadline = 0;
  let refreshing = false;
  let state = null;
  const STATUS_LABEL = { active: "پلاسِ فعال", free: "رایگان", cancelled: "لغوشده", expired: "منقضی" };

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function api(sub, data = {}) {
    let res;
    try {
      res = await fetch(ROOT + "api/admin/" + sub, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data), signal: AbortSignal.timeout(20000)
      });
    } catch (e) {
      throw Error("اتصال به سرور برقرار نشد. صفحه را تازه کن یا کمی بعد دوباره امتحان کن.");
    }
    let text = "", json = null;
    try { text = await res.text(); } catch {}
    try { json = JSON.parse(text); } catch {}
    if (!json || typeof json !== "object") {
      throw Error("سرور پاسخِ معتبر نداد (کد " + res.status + ").");
    }
    if (!res.ok || json.error) {
      const err = Error(json.error || ("خطای " + res.status));
      err.status = res.status;
      err.expired = !!json.expired;
      throw err;
    }
    return json;
  }

  function lock(msg) {
    $("panel").hidden = true;
    $("locked").hidden = false;
    $("lockMsg").textContent = msg || "دسترسی به پنل ممکن نیست.";
  }

  function toast(msg, bad) {
    const t = $("toast");
    t.textContent = msg;
    t.className = bad ? "bad" : "good";
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 4200);
  }

  function handleErr(err) {
    if (err && (err.status === 401 || err.status === 403)) return lock(err.message);
    toast(err && err.message ? err.message : "خطایی رخ داد.", true);
  }

  function fmtDate(ts) {
    if (!ts) return "—";
    try {
      return new Date(ts * 1000).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short" });
    } catch {
      return new Date(ts * 1000).toLocaleDateString("fa-IR");
    }
  }

  function renderStats() {
    const host = $("stats");
    host.replaceChildren();
    const items = [
      ["کاربران", state.stats.users], ["پلاسِ فعال", state.stats.active], ["منقضی", state.stats.expired],
      ["لغوشده", state.stats.cancelled], ["رایگان", state.stats.free],
      ["آزمون‌ها", state.stats.results], ["بخش‌های ذخیره‌شده", state.stats.items]
    ];
    for (const [label, val] of items) {
      const box = el("div", "stat");
      box.append(el("b", "", fa(val)), el("span", "", label));
      host.append(box);
    }
  }

  function renderUsers() {
    const body = $("usersBody");
    body.replaceChildren();
    for (const u of state.users) {
      const tr = document.createElement("tr");
      tr.dataset.uid = u.uid;
      const st = u.subscription.status;

      const tdName = document.createElement("td");
      tdName.append(el("b", "", u.name));
      if (u.admin) tdName.append(el("span", "badge admin", "مدیر"));
      tr.append(tdName);

      const tdId = document.createElement("td");
      tdId.dir = "ltr"; tdId.textContent = u.identity;
      tr.append(tdId);

      const tdDate = document.createElement("td");
      tdDate.textContent = fmtDate(u.created);
      tr.append(tdDate);

      const tdSub = document.createElement("td");
      tdSub.append(el("span", "badge " + st, STATUS_LABEL[st] || st));
      tr.append(tdSub);

      const tdEnd = document.createElement("td");
      tdEnd.textContent = u.subscription.ends ? fmtDate(u.subscription.ends) : "—";
      tr.append(tdEnd);

      const tdData = document.createElement("td");
      tdData.textContent = fa(u.results) + " آزمون · " + fa(u.items) + " بخش";
      tr.append(tdData);

      const tdAct = document.createElement("td");
      const wrap = el("div", "acts");
      const sel = document.createElement("select");
      sel.className = "days"; sel.setAttribute("aria-label", "مدتِ اشتراک");
      for (const d of [7, 30, 90, 365]) {
        const o = document.createElement("option");
        o.value = d; o.textContent = fa(d) + " روز";
        if (d === 30) o.selected = true;
        sel.append(o);
      }
      const btnPlus = el("button", "primary", st === "active" ? "تمدید" : "فعال‌سازی پلاس");
      btnPlus.dataset.act = "plus"; btnPlus.dataset.uid = u.uid;
      const btnCancel = el("button", "", "لغو");
      btnCancel.dataset.act = "cancel"; btnCancel.dataset.uid = u.uid;
      btnCancel.disabled = st === "free" || st === "cancelled";
      const btnFree = el("button", "", "رایگان");
      btnFree.dataset.act = "free"; btnFree.dataset.uid = u.uid;
      btnFree.disabled = st === "free";
      const btnRename = el("button", "", "تغییر نام");
      btnRename.dataset.act = "rename"; btnRename.dataset.uid = u.uid;
      const btnDel = el("button", "danger", "حذف");
      btnDel.dataset.act = "delete"; btnDel.dataset.uid = u.uid;
      btnDel.disabled = !!u.admin;
      wrap.append(sel, btnPlus, btnCancel, btnFree, btnRename, btnDel);
      tdAct.append(wrap);
      tr.append(tdAct);
      body.append(tr);
    }
  }

  function renderAi() {
    const ai = state.ai;
    $("aiStyle").value = ai.style;
    $("aiModel").value = ai.model || "";
    $("aiUrl").value = ai.url || "";
    $("aiKey").value = "";
    $("aiKey").placeholder = ai.key_set
      ? "ذخیره‌شده: " + ai.key_hint + " — برای تغییر، کلیدِ جدید را بنویس"
      : "کلیدی تنظیم نشده";
    $("aiSession").value = "";
    $("aiSession").placeholder = ai.session_set
      ? "ذخیره‌شده: " + ai.session_hint + " — برای تغییر، نشستِ جدید را بنویس"
      : "توکنِ نشست (فقط برای deepseek)";
    $("aiSearch").value = "";
    $("aiSearch").placeholder = ai.search_set
      ? "ذخیره‌شده: " + ai.search_hint + " — برای تغییر، کلیدِ جدید را بنویس"
      : "بدونِ کلید: گوگل‌نیوز + داک‌داک‌گو + بینگ";
    $("aiProxy").value = "";
    $("aiProxy").placeholder = ai.proxy_set
      ? "ذخیره‌شده" + (ai.proxy_count > 1 ? " (" + fa(ai.proxy_count) + " پروکسی)" : "") + ": " + ai.proxy_hint + " — برای تغییر، نشانی‌های جدید را بنویس"
      : "هر خط یک پروکسی: host:port یا user:pass@host:port";
    $("aiWorker").value = ai.worker || "";
    $("aiWorker").placeholder = ai.worker
      ? "ذخیره‌شده" + (ai.worker_source === "file" ? " در ai-config.js" : " در پنل") + " — برای غیرفعال‌کردن خالی کن"
      : "خالی = بدونِ ورکر؛ درخواست‌ها از سرور می‌روند";
    $("aiToken").value = "";
    $("aiToken").placeholder = ai.token_set
      ? "ذخیره‌شده: " + ai.token_hint + " — برای تغییر، توکنِ جدید را بنویس"
      : "اگر روی ورکر KY_TOKEN گذاشته‌ای، همان را بنویس";
    const base = ai.base || {};
    const names = { style: "سبک", model: "مدل", url: "نشانی", key: "کلید", session: "نشست", search: "کلیدِ جست‌وجو", proxy: "پروکسی", worker: "ورکر", token: "توکنِ ورکر" };
    $("aiHint").textContent = "پیش‌فرضِ سرور: سبک " + (base.style || "—") + " · مدل " + (base.model || "—") +
      " · نشانی " + (base.url || "—") +
      (ai.overrides.length
        ? " · ذخیره‌شده در پنل: " + ai.overrides.map(k => names[k] || k).join("، ")
        : " · هنوز چیزی در پنل ذخیره نشده") +
      (ai.worker ? " · ورکر: " + (ai.worker_source === "file" ? "از ai-config.js" : "از پنل") : " · ورکر: غیرفعال");
    $("workerWarn").hidden = !ai.worker;
  }

  async function loadState() {
    const st = await api("state", {});
    state = st;
    $("who").textContent = (st.user.name || "") + " · " + (st.user.identity || "");
    const stale = !st.build || !st.ai || typeof st.ai.proxy_count !== "number";
    $("staleWarn").hidden = !stale;
    const admName = (st.user.name || "").trim();
    $("admAvatar").textContent = Array.from(admName)[0] || "خ";
    $("admName").textContent = admName || "مدیر";
    const meta = ["شناسه: " + (st.user.identity || "—")];
    if (st.user.created) {
      const d = new Date(st.user.created * 1000);
      try { meta.push("عضو از " + d.toLocaleDateString("fa-IR", { dateStyle: "long" })); }
      catch { meta.push("عضو از " + d.toLocaleDateString("fa-IR")); }
    }
    $("admMeta").textContent = meta.join(" · ");
    $("defaultWarn").hidden = !st.default_password;
    renderStats();
    renderUsers();
    renderAi();
    return st;
  }

  function updateCountdown() {
    const left = Math.max(0, Math.ceil((tokenDeadline - Date.now()) / 1000));
    $("countdown").textContent = "اعتبارِ نشانی: " + fa(left) + " ثانیه";
    if (left <= 0 && !refreshing && !$("panel").hidden) refreshToken();
  }

  function applyToken(newToken, ttl) {
    if (!newToken) return;
    token = newToken;
    tokenDeadline = Date.now() + Math.max(1, Number(ttl) || 0) * 1000;
    const path = location.pathname.replace(/[^/]*$/, "") + "admin.html?k=" + encodeURIComponent(token);
    try { history.replaceState(null, "", path); } catch {}
    $("curUrl").textContent = location.origin + path;
    updateCountdown();
  }

  async function refreshToken() {
    if (refreshing) return;
    refreshing = true;
    try {
      const r = await api("token", {});
      applyToken(r.token, r.ttl);
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) return lock(err.message);
      tokenDeadline = Date.now() + 3000;
    } finally {
      refreshing = false;
    }
  }

  setInterval(() => {
    if ($("panel").hidden) return;
    updateCountdown();
  }, 500);

  $("usersBody").addEventListener("click", async e => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const uid = btn.dataset.uid, act = btn.dataset.act;
    const row = btn.closest("tr");
    const user = state.users.find(u => u.uid === uid);
    if (!user) return;
    try {
      if (act === "plus") {
        const days = Number(row.querySelector("select.days").value);
        await api("subscription", { uid, action: "extend", days });
        toast("اشتراکِ " + user.name + " برای " + fa(days) + " روز فعال/تمدید شد.");
      } else if (act === "cancel") {
        if (!confirm("دورهٔ " + user.name + " همین حالا لغو شود؟")) return;
        await api("subscription", { uid, action: "cancel" });
        toast("دورهٔ " + user.name + " لغو شد.");
      } else if (act === "free") {
        if (!confirm("اشتراکِ " + user.name + " به رایگان برگردد؟")) return;
        await api("subscription", { uid, action: "free" });
        toast(user.name + " رایگان شد.");
      } else if (act === "rename") {
        const name = prompt("نامِ تازه برای " + user.name, user.name);
        if (name === null) return;
        await api("user", { uid, action: "rename", name });
        toast("نام عوض شد.");
      } else if (act === "delete") {
        if (!confirm("حسابِ " + user.name + " و همهٔ داده‌هایش برای همیشه حذف شود؟")) return;
        await api("user", { uid, action: "delete" });
        toast("حسابِ " + user.name + " حذف شد.");
      }
      await loadState();
    } catch (err) {
      handleErr(err);
    }
  });

  $("aiForm").onsubmit = async e => {
    e.preventDefault();
    const payload = { style: $("aiStyle").value, model: $("aiModel").value.trim(), url: $("aiUrl").value.trim(), worker: $("aiWorker").value.trim() };
    if ($("aiKey").value.trim()) payload.key = $("aiKey").value.trim();
    if ($("aiSession").value.trim()) payload.session = $("aiSession").value.trim();
    if ($("aiSearch").value.trim()) payload.search = $("aiSearch").value.trim();
    if ($("aiProxy").value.trim()) payload.proxy = $("aiProxy").value.trim();
    if ($("aiToken").value.trim()) payload.token = $("aiToken").value.trim();
    try {
      await api("ai-set", payload);
      await loadState();
      $("aiResult").textContent = "تنظیمات ذخیره شد.";
      $("aiResult").className = "good";
      toast("تنظیماتِ هوش مصنوعی ذخیره شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiTest").onclick = async () => {
    const out = $("aiResult");
    out.className = "";
    out.textContent = "در حال آزمونِ اتصال…";
    const payload = { style: $("aiStyle").value, model: $("aiModel").value.trim(), url: $("aiUrl").value.trim() };
    if ($("aiKey").value.trim()) payload.key = $("aiKey").value.trim();
    if ($("aiSession").value.trim()) payload.session = $("aiSession").value.trim();
    if ($("aiProxy").value.trim()) payload.proxy = $("aiProxy").value.trim();
    try {
      const r = await api("ai-test", payload);
      if (r.ok) {
        out.className = "good";
        out.textContent = "اتصال برقرار است (کد " + r.status + " · " + fa(r.ms) + " میلی‌ثانیه)" + (r.reply ? " · پاسخ: " + r.reply : "");
      } else {
        out.className = "bad";
        out.textContent = "اتصال برقرار نشد" + (r.status ? " (کد " + r.status + ")" : "") + ": " + (r.error || "خطای نامشخص");
      }
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiProxyTest").onclick = async () => {
    const out = $("proxyResult");
    out.className = "";
    out.textContent = "در حال آزمونِ پروکسی‌ها… (ممکن است چند ثانیه طول بکشد)";
    const payload = {};
    if ($("aiProxy").value.trim()) payload.proxy = $("aiProxy").value.trim();
    try {
      const r = await api("proxy-test", payload);
      if (!r.ok) {
        out.className = "bad";
        out.textContent = r.error || "آزمونِ پروکسی ممکن نشد.";
        return;
      }
      const lines = (r.results || []).map(x => x.ok
        ? "پروکسی " + fa(x.index) + " (" + x.proxy + "): وصل شد · " + fa(x.ms) + " میلی‌ثانیه" +
          (x.status ? " · کد " + fa(x.status) : "") + (x.ip ? " · IPِ خروجی: " + x.ip : "")
        : "پروکسی " + fa(x.index) + " (" + x.proxy + "): وصل نشد — " + (x.error || "خطای نامشخص"));
      if (r.count > r.tested) lines.push("(فقط " + fa(r.tested) + " پروکسیِ اول آزموده شد.)");
      out.className = r.all_ok ? "good" : "bad";
      out.textContent = lines.join("\n");
    } catch (err) {
      handleErr(err);
      out.className = "bad";
      out.textContent = err && err.message ? err.message : "آزمونِ پروکسی ممکن نشد.";
    }
  };

  $("aiClearKey").onclick = async () => {
    if (!confirm("کلیدِ ذخیره‌شده در پنل حذف شود و کلیدِ پیش‌فرضِ سرور به کار برود؟")) return;
    try {
      await api("ai-set", { clear_key: true });
      await loadState();
      toast("کلیدِ ذخیره‌شده حذف شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiClearSearch").onclick = async () => {
    if (!confirm("کلیدِ جست‌وجوی گوگل از پنل حذف شود؟")) return;
    try {
      await api("ai-set", { clear_search: true });
      await loadState();
      toast("کلیدِ جست‌وجو حذف شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiClearProxy").onclick = async () => {
    if (!confirm("پروکسیِ SOCKS5 از پنل حذف شود و درخواست‌ها مستقیم بروند؟")) return;
    try {
      await api("ai-set", { clear_proxy: true });
      await loadState();
      toast("پروکسی حذف شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiClearWorker").onclick = async () => {
    if (!confirm("نشانیِ ورکر از پنل حذف شود؟ (اگر در app/ai-config.js ورکری باشد دوباره به کار می‌رود)")) return;
    try {
      await api("ai-set", { clear_worker: true });
      await loadState();
      toast("ورکر از پنل حذف شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("aiClearToken").onclick = async () => {
    if (!confirm("توکنِ ورکرِ ذخیره‌شده در پنل حذف شود؟")) return;
    try {
      await api("ai-set", { clear_token: true });
      await loadState();
      toast("توکنِ ورکر حذف شد.");
    } catch (err) {
      handleErr(err);
    }
  };

  $("pwForm").onsubmit = async e => {
    e.preventDefault();
    const msg = $("pwMsg");
    const cur = $("pwCur").value, nxt = $("pwNew").value, nxt2 = $("pwNew2").value;
    msg.className = ""; msg.textContent = "";
    if (nxt !== nxt2) {
      msg.className = "bad"; msg.textContent = "تکرارِ رمزِ جدید یکی نیست.";
      return;
    }
    try {
      const r = await api("password", { current: cur, next: nxt });
      applyToken(r.token, r.ttl);
      $("pwForm").reset();
      msg.className = "good"; msg.textContent = "رمز عوض شد؛ نشانیِ پنل هم تازه شد.";
      toast("رمزِ مدیریت عوض شد.");
    } catch (err) {
      if (err.status === 401 && /رمزِ فعلی/.test(err.message || "")) {
        msg.className = "bad"; msg.textContent = err.message;
        return;
      }
      handleErr(err);
    }
  };

  async function boot() {
    if (!token) {
      return lock("نشانیِ پنل کامل نیست. از داشبورد روی «پنل مدیریت» بزن و رمز را وارد کن.");
    }
    try {
      const chk = await api("check", { k: token });
      applyToken(chk.token, chk.ttl);
      await loadState();
      $("defaultWarn").hidden = !chk.default_password;
      $("locked").hidden = true;
      $("panel").hidden = false;
    } catch (err) {
      lock(err && err.message ? err.message : "دسترسی به پنل ممکن نیست.");
    }
  }
  boot();
})();
