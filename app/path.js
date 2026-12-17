KY.ready.then(user=>{
  const $=id=>document.getElementById(id), fa=n=>n.toLocaleString("fa-IR");
  const read=k=>JSON.parse(KY.getItem(k))||{}, key="kheradyar.kargah.v1";
  const draft=read("kheradyar.darsnameh.draft"), db=read(key), prefs=read("preferences");
  $("intro").textContent=user.uid ? user.name+"، پیشرفتت در این حساب ذخیره می‌شود." : "حالت مهمان · پیشرفت فقط در همین مرورگر می‌ماند.";
  $("source").textContent=draft.sample?"نمونهٔ زیست‌شناسی · گردش مواد":draft.subject||"با جزوهٔ خودت یا نمونهٔ زیست شروع کن.";
  const same=db.note===draft.raw || (!draft.raw && db.note);
  let next=false;
  function step(label,url,done){
    const a=document.createElement("a"), n=document.createElement("b");
    n.textContent=done?"✓":fa($("steps").children.length+1);
    a.append(n,label);a.href=url;
    if(done)a.className="done";
    else if(!next){a.className="now";next=true}
    $("steps").append(a);
  }
  step("جزوه و درسنامه","darsnameh.html",draft.docMd);
  step(same && db.practice?"ادامهٔ تمرین":"پرسش از متن و تمرین","kargah.html#drill",same && db.practiced && !db.practice);
  step(db.running?"ادامهٔ آزمون":"آزمون زمان‌دار","kargah.html#exam",same && db.exam && !db.running);
  step("تحلیل و جبران","kargah.html#dash");
  if(!draft.raw)step("شروع با نمونهٔ آماده","darsnameh.html#sample");
  for(const id of ["grade","goal","minutes"])if(prefs[id])$(id).value=prefs[id];
  function schedule(){
    const t=+$("minutes").value/3;
    $("schedule").textContent="برای "+$("goal").value+"، "+fa(t)+" دقیقه مطالعه، "+fa(t)+" دقیقه تمرین و "+fa(t)+" دقیقه مرور.";
  }
  schedule();
  $("prefs").onsubmit=async e=>{
    e.preventDefault();
    await KY.setItem("preferences",JSON.stringify({grade:$("grade").value,minutes:$("minutes").value,goal:$("goal").value}));
    schedule();
    if(!$("kyError"))$("schedule").prepend("ذخیره شد. ");
  };
  function review(){
    const cards=(db.cards||[]).slice().sort((a,b)=>(a.due||0)-(b.due||0));
    const due=cards.filter(c=>!c.due||c.due<=Date.now()), c=due[0], host=$("card");
    host.replaceChildren();
    $("due").textContent=c?fa(due.length)+" کارت آمادهٔ مرور":cards.length?"مرور بعدی در "+new Date(cards[0].due).toLocaleString("fa-IR"):"از اشتباهات تمرین و آزمون برایت کارت می‌سازیم.";
    if(!c)return;
    function button(title,fn){
      const b=document.createElement("button");b.textContent=title;b.onclick=fn;host.append(b);
    }
    const p=document.createElement("p");p.textContent=c.front;host.append(p);
    button("نمایش پاسخ",e=>{
      e.target.remove();
      const answer=document.createElement("p");answer.textContent=c.back;host.append(answer);
      function rate(ok){
        c.level=ok?Math.min(4,(c.level||0)+1):0;
        c.due=Date.now()+(ok?[0,1,3,7,14][c.level]*86400000:600000);
        KY.setItem(key,JSON.stringify(db));review();
      }
      button("یادم بود",()=>rate(true));button("۱۰ دقیقهٔ دیگر",()=>rate(false));
    });
  }
  review();
  const rows=user.results || (db.exam?[{stamp:db.exam.at,pct:db.exam.pct}]:[]);
  $("results").textContent=rows.map(r=>new Date(r.stamp).toLocaleDateString("fa-IR")+" · "+fa(r.pct)+"٪").join("  |  ")||"هنوز آزمونی تمام نکرده‌ای.";
  if(!user.uid)return;
  $("identity").href="#account";$("identity").textContent="حساب من";
  $("account").hidden=false;
  if(user.admin){
    const dlg=$("adminDialog"), err=$("adminErr"), form=$("adminForm"), pass=$("adminPass");
    const closeDlg=()=>{if(typeof dlg.close==="function")dlg.close();else dlg.removeAttribute("open")};
    $("adminRow").hidden=false;
    $("adminBtn").onclick=()=>{
      err.textContent="";pass.value="";
      if(typeof dlg.showModal==="function")dlg.showModal();else dlg.setAttribute("open","");
      setTimeout(()=>pass.focus(),30);
    };
    $("adminClose").onclick=closeDlg;
    form.onsubmit=async e=>{
      e.preventDefault();
      err.textContent="";
      const btn=form.querySelector('button[type="submit"]');
      btn.disabled=true;
      try{
        const ROOT=location.pathname.replace(/\/app\/[^/]*$/,"/");
        const res=await fetch(ROOT+"api/admin/enter",{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({password:pass.value}),signal:AbortSignal.timeout(15000)
        });
        let data={};try{data=await res.json()}catch{}
        if(!res.ok||!data.url)throw Error(data.error||"ورود به پنل ممکن نشد.");
        location.href=data.url;
      }catch(ex){
        err.textContent=ex.message||"ورود به پنل ممکن نشد.";
        btn.disabled=false;pass.select();
      }
    };
  }
  const s=user.subscription, active=s.status==="active";
  $("plan").textContent=user.identity+" · "+(active?"پلاس آزمایشی تا "+new Date(s.ends*1000).toLocaleString("fa-IR")+" · تاریخچهٔ همهٔ نمره‌ها":"رایگان · نمایش آخرین نمره · "+({free:"با پلاس تاریخچهٔ نمره‌ها را ببین. بدون پرداخت یا تمدید خودکار.",cancelled:"دوره لغو شد.",expired:"دوره تمام شد."}[s.status]));
  $("trial").hidden=!!s.ends;$("cancel").hidden=!active;
  function action(id,data){
    KY.api(id,data).then(()=>{
      if(id==="delete"||id==="logout"){
        if(id==="delete") localStorage.removeItem(KY.scope("kheradyar.yavar.v1"));
        localStorage.removeItem(KY.scope("kheradyar.groq.key"));
        location.replace("index.html");
      }else location.reload();
    }).catch(KY.warn);
  }
  for(const id of ["trial","cancel","logout","clear"])$(id).onclick=()=>{
    if(id==="cancel"&&!confirm("دوره همین حالا تمام شود؟ امکان فعال‌سازی مجدد نیست."))return;
    if(id==="clear"&&!confirm("تمام داده‌های آموزشی حذف شود؟"))return;
    action(id);
  };
  $("danger").onsubmit=e=>{
    e.preventDefault();
    if(confirm("حساب و همهٔ داده‌های آن برای همیشه حذف شود؟"))action("delete",{password:e.target.querySelector("input").value});
  };
  $("download").onclick=()=>KY.api("me",{full:true,export:true}).then(data=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    a.download="kheradyar.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }).catch(KY.warn);
  if(location.hash==="#account")$("account").scrollIntoView();
}).catch(KY.warn);
