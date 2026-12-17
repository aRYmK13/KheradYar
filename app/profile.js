KY.ready.then(user=>{
  const $=id=>document.getElementById(id), fa=n=>Number(n||0).toLocaleString("fa-IR");
  const STATUS={active:"پلاسِ فعال",free:"رایگان",cancelled:"لغوشده",expired:"منقضی"};
  const statusLine={free:"با پلاس تاریخچهٔ نمره‌ها را ببین. بدون پرداخت یا تمدید خودکار.",
    cancelled:"دوره لغو شد.",expired:"دوره تمام شد."};
  const items=user.items||{};
  const kargah=(items["kheradyar.kargah.v1"]&&items["kheradyar.kargah.v1"].value)||{};
  const cards=Array.isArray(kargah.cards)?kargah.cards:[];
  const results=Array.isArray(user.results)?user.results:[];
  const saved=Object.keys(items).filter(k=>{
    const v=items[k]&&items[k].value;
    return v&&typeof v==="object"&&Object.keys(v).length>0;
  }).length;
  function fmtDate(ts){
    if(!ts)return "";
    try{return new Date(ts*1000).toLocaleDateString("fa-IR",{dateStyle:"long"})}
    catch{return new Date(ts*1000).toLocaleDateString("fa-IR")}
  }
  function el(tag,cls,text){
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!==undefined)n.textContent=text;
    return n;
  }
  if(user.offline){
    $("intro").textContent="اتصال به سرور خردیار برقرار نشد. کمی بعد دوباره تلاش کن.";
    return;
  }
  if(!user.uid){
    $("intro").textContent="برای دیدن پروفایل و آمار یادگیری‌ات وارد حساب شو.";
    $("guest").hidden=false;
    return;
  }
  $("identity").href="path.html#account";$("identity").textContent="حساب من";
  $("intro").textContent=user.name+"، این خلاصهٔ حساب و پیشرفت توست.";
  $("profile").hidden=false;

  function renderHead(){
    const name=(user.name||"").trim(), ch=Array.from(name)[0]||"خ";
    $("avatar").textContent=ch;
    $("pname").textContent=name||"بی‌نام";
    $("nameInput").value=name;
    $("pident").textContent=user.identity||"—";
    const s=user.subscription||{status:"free"}, st=s.status||"free";
    $("pbadge").textContent=STATUS[st]||st;
    $("pbadge").className="badge "+st;
    $("padmin").hidden=!user.admin;
    const joined=user.created||s.started;
    $("pjoined").textContent=joined?"عضو از "+fmtDate(joined):"";
    $("planLine").textContent=st==="active"
      ?"پلاس تا "+new Date(s.ends*1000).toLocaleString("fa-IR")+" · تاریخچهٔ همهٔ نمره‌ها فعال است."
      :"اشتراک رایگان · "+(statusLine[st]||"");
  }
  function renderStats(){
    const host=$("stats");
    host.replaceChildren();
    const due=cards.filter(c=>!c.due||c.due<=Date.now()).length;
    const active=(user.subscription||{}).status==="active";
    const rows=[];
    if(active&&results.length){
      const avg=Math.round(results.reduce((a,r)=>a+(+r.pct||0),0)/results.length);
      rows.push([fa(results.length),"آزمون‌ها"],[fa(avg)+"٪","میانگین نمره"]);
    }else{
      rows.push([results.length?fa(results[0].pct)+"٪":"—","آخرین نمره"]);
    }
    rows.push([fa(cards.length),"کارت مرور"],[fa(due),"کارت آمادهٔ مرور"],[fa(saved),"بخش‌های ذخیره‌شده"]);
    for(const [val,label] of rows){
      const box=el("div","stat");
      box.append(el("b","",val),el("span","",label));
      host.append(box);
    }
  }
  renderHead();
  renderStats();

  $("nameForm").onsubmit=async e=>{
    e.preventDefault();
    const msg=$("nameMsg"), name=$("nameInput").value.trim();
    msg.className="";msg.textContent="";
    if(name.length<3||name.length>80){
      msg.className="bad";msg.textContent="نام باید بین ۳ تا ۸۰ نویسه باشد.";
      return;
    }
    if(name===user.name){msg.textContent="نام تغییری نکرد.";return;}
    try{
      const r=await KY.api("rename",{name});
      user.name=r.name||name;
      $("nameInput").value=user.name;
      renderHead();
      $("intro").textContent=user.name+"، این خلاصهٔ حساب و پیشرفت توست.";
      msg.className="good";msg.textContent="نام ذخیره شد.";
    }catch(err){
      msg.className="bad";msg.textContent=err.message||"ذخیرهٔ نام ممکن نشد.";
    }
  };

  $("pwForm").onsubmit=async e=>{
    e.preventDefault();
    const msg=$("pwMsg"), cur=$("pwCur").value, nxt=$("pwNew").value, nxt2=$("pwNew2").value;
    msg.className="";msg.textContent="";
    if(nxt!==nxt2){
      msg.className="bad";msg.textContent="تکرار رمز جدید یکی نیست.";
      return;
    }
    const btn=$("pwForm").querySelector('button[type="submit"]');
    btn.disabled=true;
    try{
      await KY.api("password",{current:cur,next:nxt});
      $("pwForm").reset();
      msg.className="good";msg.textContent="رمز عوض شد؛ نشست‌های دیگر بسته شدند.";
    }catch(err){
      msg.className="bad";msg.textContent=err.message||"تغییر رمز ممکن نشد.";
    }finally{
      btn.disabled=false;
    }
  };

  $("download").onclick=()=>KY.api("me",{full:true,export:true}).then(data=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    a.download="kheradyar.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }).catch(KY.warn);

  $("logout").onclick=()=>{
    KY.api("logout").then(()=>{
      localStorage.removeItem(KY.scope("kheradyar.yavar.v1"));
      localStorage.removeItem("kheradyar.groq.key");
      location.replace("index.html");
    }).catch(KY.warn);
  };
}).catch(KY.warn);
