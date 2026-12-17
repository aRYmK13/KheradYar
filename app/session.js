window.KY = (() => {
  let user = {}, queue = Promise.resolve(), pending = 0;
  const local = location.protocol === "file:";
  const full = /\/(path|darsnameh|kargah|profile)(\.html)?\/?$/.test(location.pathname);
  /* ریشهٔ سایت از روی نشانیِ صفحه: /app/x.html → /  و /زیرپوشه/app/x.html → /زیرپوشه/
     اگر صفحه از نشانیِ دلخواهی سرو شود (صفحهٔ ۴۰۴)، مسیرِ خودِ همین اسکریپت مرجع است. */
  const SELF = (document.currentScript && document.currentScript.src) || "";
  const DIR = SELF ? SELF.replace(/[^/]*$/, "") : "";
  const ROOT = DIR ? DIR.replace(/\/app\/$/, "/") : location.pathname.replace(/\/app\/[^/]*$/, "/");
  function warn(error) {
    const box = document.getElementById("kyError") || document.body.appendChild(document.createElement("div"));
    box.id = "kyError";
    box.setAttribute("role","alert");
    box.style.cssText = "position:fixed;bottom:12px;right:4%;max-width:92%;background:#62224a;color:white;padding:12px;border-radius:14px;z-index:99999";
    box.textContent = error.message;
  }
  function brief(text) {
    return String(text || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
  }
  async function api(action, data={}) {
    let response;
    try {
      response = await fetch(ROOT + "api/" + action, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({uid:user.uid,...data}), signal:AbortSignal.timeout(15000)
      });
    } catch (e) {
      const timeout = e && (e.name === "TimeoutError" || e.name === "AbortError");
      throw Error(timeout
        ? "پاسخِ سرور خردیار دیر آمد (زمانِ انتظار تمام شد). صفحه را تازه کن یا کمی بعد دوباره امتحان کن."
        : "اتصال به سرور خردیار برقرار نشد. صفحه را تازه کن یا کمی بعد دوباره امتحان کن.");
    }
    let result, text = "";
    try { text = await response.text(); } catch {}
    try {
      result = JSON.parse(text);
    } catch {
      const snippet = brief(text);
      throw Error("سرور خردیار پاسخِ معتبر نداد (کد " + response.status + (snippet ? "؛ " + snippet : "") +
        "). اگر تکرار شد، وجودِ api.php و .htaccess را در ریشهٔ سایت بررسی کن.");
    }
    if (!result || typeof result !== "object") {
      throw Error("سرور خردیار پاسخِ معتبر نداد (کد " + response.status + "). صفحه را تازه کن یا کمی بعد دوباره امتحان کن.");
    }
    if (result.error) throw Error(result.error);
    return result;
  }
  const ready = (local ? Promise.resolve({}) : api("me",{full})).then(info=>{
    user=info||{};
    if(!user.items || typeof user.items !== "object") user.items={};
    if (user.uid) {
      document.querySelectorAll('a[href^="auth.html"]').forEach(a=>{
        a.textContent = a.hash ? "ادامهٔ یادگیری" : "حساب من";
        a.href = a.hash ? "path.html" : "path.html#account";
      });
    }
    return user;
  }).catch(error=>{
    if(full || /auth|yavar/.test(location.pathname)) warn(error);
    return user={offline:true};
  });
  function getItem(key) {
    if (user.offline) return null;
    if(!user.items) user.items={};
    return user.uid ? JSON.stringify(user.items[key]?.value || null) : localStorage.getItem(key);
  }
  function setItem(key,raw) {
    if(user.offline) return warn(Error("اتصال قطع است. تغییرات ذخیره نمی‌شوند."));
    if(!user.uid) {
      try {localStorage.setItem(key,raw)} catch {warn(Error("ذخیره در مرورگر ممکن نشد."))}
      return;
    }
    if(!user.items) user.items={};
    const item = user.items[key] ||= {revision:0};
    const value = item.value = JSON.parse(raw);
    pending++;
    queue = queue.then(async()=>{
      await api("save",{key,value,revision:item.revision});
      item.revision++;
    }).catch(warn).finally(()=>pending--);
    return queue;
  }
  document.addEventListener("click",event=>{
    if(event.target.closest("a[href]")) window.dispatchEvent(new Event("kyflush"));
    const a=event.target.closest("a[href]");
    if(pending && a && a.origin===location.origin && !a.target){
      event.preventDefault();
      event.stopImmediatePropagation();
      queue.then(()=>{if(!document.getElementById("kyError")) location.href=a.href});
    }
  },true);
  addEventListener("beforeunload",e=>{if(pending){e.preventDefault();e.returnValue=true}});
  addEventListener("pageshow",e=>{if(e.persisted)location.reload()});
  return {ready,api,warn,getItem,setItem,scope:key=>user.uid ? key+"."+user.uid : key};
})();
