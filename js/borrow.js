// Public borrow page: no login. Reads the catalog and submits requests through
// security-definer RPCs, so this page can never touch the team's data directly.
(function(){
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2"><path d="M5 12l5 5 9-10"/></svg>';
const pad2=n=>String(n).padStart(2,"0");
const dstr=d=>d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
const pd=s=>{const[a,b,c]=String(s).split("-").map(Number);return new Date(a,b-1,c);};
const addD=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return dstr(d);};
const fD=s=>s?pd(String(s).slice(0,10)).toLocaleDateString("th-TH",{day:"numeric",month:"short"}):"";
const tsOf=(d,t)=>{if(!d)return NaN;const[a,b,c]=String(d).slice(0,10).split("-").map(Number);const[h,m]=String(t||"00:00").split(":").map(Number);return new Date(a,b-1,c,h||0,m||0).getTime();};
const fT=ts=>{const d=new Date(ts);return pad2(d.getHours())+":"+pad2(d.getMinutes());};
const tSpan=(a,b)=>dstr(new Date(a))===dstr(new Date(b))?fD(dstr(new Date(a)))+" "+fT(a)+"–"+fT(b):fD(dstr(new Date(a)))+" "+fT(a)+" → "+fD(dstr(new Date(b)))+" "+fT(b);
const durTxt=ms=>{let m=Math.round(Math.abs(ms)/60000);const d=Math.floor(m/1440);m-=d*1440;const h=Math.floor(m/60);m-=h*60;return [d?d+" วัน":"",h?h+" ชม.":"",(!d&&m)?m+" น.":""].filter(Boolean).join(" ")||"0 น.";};
const ST={pending:["รออนุมัติ","wait"],approved:["อนุมัติแล้ว รอรับของ","blue"],out:["ยืมอยู่","wait"],returned:["คืนแล้ว","ok"],rejected:["ไม่อนุมัติ","miss"]};
const TK="gear-borrow-tokens",PK="gear-borrow-profile";
const ls={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d;}catch(e){return d;}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2600);}

const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:false}}):null;
let CAT={items:[],busy:[],org:"",contacts:[],contactNote:"",phone:""},sel=new Map(),catF="",loaded=false,pref="phone";

const t0=dstr(new Date());$("#bFrom").value=t0;$("#bTo").value=t0;$("#bFrom").min=t0;$("#bTo").min=t0;
const prof=ls.get(PK,{});["Name","Phone","OrgIn","Line","Email"].forEach(k=>{if(prof[k])$("#b"+k).value=prof[k];});if(prof.pref)pref=prof.pref;

const byId=id=>CAT.items.find(i=>i.id===id);
const qtyOf=id=>{const q=(byId(id)||{}).qty;return q==null?1:Math.max(0,+q||0);}; // 0 = ส่งซ่อมทุกชิ้น
// units still free for this item in [a,b)
function freeOf(id,a,b){const used=CAT.busy.filter(x=>x.i===id&&a<x.b&&x.a<b).reduce((s,x)=>s+(x.n||1),0);return Math.max(0,qtyOf(id)-used);}
window.pkDayState=v=>{const ids=[...sel.keys()].filter(byId);if(!ids.length)return"";const a=tsOf(v,"00:00"),b=tsOf(v,"23:59");return ids.some(id=>freeOf(id,a,b)<(sel.get(id)||1))?"b":"f";};
function busyOf(id,a,b){return CAT.busy.find(x=>x.i===id&&a<x.b&&x.a<b);}
function shortOf(id,a,b){return freeOf(id,a,b)<(sel.get(id)||1);}
function rng(){return[tsOf($("#bFrom").value,$("#bFromT").value),tsOf($("#bTo").value,$("#bToT").value)];}
const v=id=>$(id).value.trim();
const nSel=()=>[...sel.values()].reduce((a,b)=>a+b,0);
const stepper=(id,n,max)=>`<span class="step-q"><button type="button" data-dec="${esc(id)}" aria-label="ลดจำนวน" ${n<=1?"disabled":""}>−</button><b>${n}</b><button type="button" data-inc="${esc(id)}" aria-label="เพิ่มจำนวน" ${n>=max?"disabled":""}>+</button></span>`;

function render(){
  const q=v("#bSearch").toLowerCase(),[F,T]=rng(),ok=isFinite(F)&&isFinite(T)&&T>F,onlyFree=$("#bAvail").checked;
  if(CAT.org)$("#bOrg").textContent="จาก "+CAT.org+" · ไม่ต้องสมัครสมาชิก";
  $("#bDur").classList.toggle("bad",!ok);$("#bDur").lastElementChild.textContent=ok?durTxt(T-F):"เวลาคืนต้องหลังเวลารับ";
  $("#st1").classList.toggle("ok",!!(v("#bName")&&v("#bPhone")));$("#st2").classList.toggle("ok",ok);$("#st3").classList.toggle("ok",sel.size>0);
  document.querySelectorAll("#bPref button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.v===pref));
  if(loaded){
    if(!CAT.items.length){$("#bCats").innerHTML="";$("#bItems").innerHTML=`<div class="empty"><p>ยังไม่มีอุปกรณ์ให้ยืม</p></div>`;}
    else{
      const cn={};CAT.items.forEach(i=>{const c=i.cat||"อื่น ๆ";cn[c]=(cn[c]||0)+1;});
      const cs=Object.keys(cn).sort((a,b)=>a.localeCompare(b,"th"));if(catF&&!cn[catF])catF="";
      $("#bCats").innerHTML=cs.length>1?`<button type="button" data-c="" aria-pressed="${!catF}">ทั้งหมด<span>${CAT.items.length}</span></button>`+cs.map(c=>`<button type="button" data-c="${esc(c)}" aria-pressed="${catF===c}">${esc(c)}<span>${cn[c]}</span></button>`).join(""):"";
      const items=CAT.items.filter(i=>(!catF||(i.cat||"อื่น ๆ")===catF)&&(!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q))&&(!onlyFree||!ok||freeOf(i.id,F,T)>0||sel.has(i.id)));
      items.sort((a,b)=>(a.cat||"").localeCompare(b.cat||"","th")||String(a.code).localeCompare(String(b.code)));
      $("#bItems").innerHTML=(items.length?`<div class="tiles">${items.map(i=>{const Q=qtyOf(i.id),fr=ok?freeOf(i.id,F,T):Q,on=sel.has(i.id),n=sel.get(i.id)||1,short=!Q||(ok&&fr<(on?n:1)),b=busyOf(i.id,F,T);
        const st=!Q?"ส่งซ่อมอยู่":short?(fr>0?"ว่างแค่ "+fr+" ชิ้น":"ไม่ว่าง"+(b?" "+tSpan(b.a,b.b):"")):(Q>1?"ว่าง "+fr+"/"+Q+" ชิ้น":"ว่าง");
        return `<div role="button" tabindex="0" class="tile${on?" on":""}${short?" busy":""}" data-pi="${esc(i.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><b>${esc(i.name)}</b><span class="cat">${esc(i.cat||"อื่น ๆ")} · <code>${esc(i.code)}</code></span>${on&&Q>1?stepper(i.id,n,Q):""}<span class="st">${st}</span></div>`;}).join("")}</div>`:"")||`<div class="empty"><p>ไม่พบอุปกรณ์ที่ค้นหา</p></div>`;
    }
  }
  const kits=(CAT.kits||[]).filter(k=>Object.keys(k.items||{}).some(id=>byId(id)));
  $("#bKits").innerHTML=kits.length?`<p class="klabel">ชุดอุปกรณ์ · กดเพื่อเลือกทั้งชุด</p><div class="kits">${kits.map(k=>{const ids=Object.keys(k.items).filter(byId),need=id=>Math.min(Math.max(1,qtyOf(id)),Math.max(1,+k.items[id]||1));
    const fx=ids.some(id=>!qtyOf(id)),okI=ids.filter(id=>qtyOf(id)),on=okI.length>0&&okI.every(id=>(sel.get(id)||0)>=need(id)),busy=fx||ok&&ids.some(id=>freeOf(id,F,T)<need(id));
    return `<div role="button" tabindex="0" class="kit${on?" on":""}${busy?" busy":""}" data-kit="${esc(k.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><span class="kh"><i>SET</i><b>${esc(k.name)}</b></span>${k.note?`<small>${esc(k.note)}</small>`:""}<small>${ids.map(id=>esc(byId(id).name)+(need(id)>1?" ×"+need(id):"")).join(" · ")}</small><span class="st">${fx?"บางชิ้นส่งซ่อมอยู่":busy?"บางชิ้นไม่ว่างช่วงนี้":"ว่างทั้งชุด"}</span></div>`;}).join("")}</div>`:"";
  $("#bCount").textContent=sel.size?"เลือกแล้ว "+nSel()+" ชิ้น":"";
  $("#sWho").textContent=v("#bName")?(v("#bName")+(v("#bPhone")?" · "+v("#bPhone"):"")):"–";
  $("#sWhen").textContent=ok?tSpan(F,T):"–";
  const ids=[...sel.keys()].filter(byId),busyN=ok?ids.filter(id=>shortOf(id,F,T)).length:0;
  $("#sSel").innerHTML=ids.length?ids.map(id=>{const i=byId(id),b=ok&&shortOf(id,F,T),n=sel.get(id);return `<div class="si${b?" busy":""}"><span title="${esc(i.name)}">${esc(i.name)}${n>1?" ×"+n:""}${b?" · ไม่พอ":""}</span><button type="button" data-rm="${esc(id)}" aria-label="เอาออก">×</button></div>`;}).join(""):`<p class="none">ยังไม่ได้เลือกอุปกรณ์</p>`;
  $("#sWarn").hidden=!busyN;$("#sWarn").textContent=busyN?busyN+" รายการมีไม่พอช่วงนี้ ส่งได้ แต่อาจไม่ได้รับอนุมัติ":"";
  $("#mCnt").textContent=sel.size?"เลือก "+nSel()+" ชิ้น":"ยังไม่ได้เลือกอุปกรณ์";$("#mWhen").textContent=ok?tSpan(F,T):"";
  presetState();
}
function presetState(){const F=v("#bFrom"),T=v("#bTo"),ft=v("#bFromT"),tt=v("#bToT");
  document.querySelectorAll("#bPre button").forEach(b=>{const p=b.dataset.p,on=p==="half"?(F===T&&ft==="09:00"&&tt==="13:00"):(T===addD(F,+p-1)&&ft==="09:00"&&tt==="18:00");b.setAttribute("aria-pressed",on);});}

// owner's contact channels (set by admin in the app settings)
function ctLink(t,val){
  const k=String(t||"").toLowerCase(),x=String(val||"").trim();
  if(/^https:\/\//i.test(x))return {href:x,cls:/facebook|fb\.com/i.test(x)?"fb":/instagram/i.test(x)?"ig":/line\.me/i.test(x)?"line":"",ic:/facebook|fb\.com/i.test(x)?"FB":/instagram/i.test(x)?"IG":/line\.me/i.test(x)?"LINE":"WEB"};
  if(/line|ไลน์/.test(k))return {href:"https://line.me/R/ti/p/"+encodeURIComponent(x.startsWith("@")?x:"~"+x),cls:"line",ic:"LINE"};
  if(/mail|อีเมล/.test(k)||/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))return {href:"mailto:"+x,cls:"mail",ic:"@"};
  if(/โทร|tel|phone|เบอร์/.test(k)||/^[0-9+\-\s()]{6,}$/.test(x))return {href:"tel:"+x.replace(/[^0-9+]/g,""),cls:"",ic:"โทร"};
  if(/facebook|fb/.test(k))return {href:"",cls:"fb",ic:"FB"};
  if(/instagram|ig/.test(k))return {href:"https://instagram.com/"+encodeURIComponent(x.replace(/^@/,"")),cls:"ig",ic:"IG"};
  if(/ที่อยู่|map|address/.test(k))return {href:"https://www.google.com/maps/search/"+encodeURIComponent(x),cls:"map",ic:"MAP"};
  return {href:"",cls:"",ic:"•"};
}
function renderOwner(){
  let cts=(Array.isArray(CAT.contacts)?CAT.contacts:[]).filter(c=>c&&c.v);
  if(!cts.length&&CAT.phone)cts=[{t:"โทร",v:CAT.phone}];
  const box=$("#bOwner");box.hidden=!cts.length&&!CAT.contactNote;$("#bGoContact").hidden=box.hidden;
  if(box.hidden)return;
  box.innerHTML=`<h3>ติดต่อ${CAT.org?" "+esc(CAT.org):"เจ้าของอุปกรณ์"}</h3>${CAT.contactNote?`<p class="on">${esc(CAT.contactNote)}</p>`:""}`+cts.map((c,k)=>{const L=ctLink(c.t,c.v);
    return `<div class="ct"><i class="${L.cls}">${esc(L.ic)}</i><span class="cv"><small>${esc(c.t||"ติดต่อ")}</small>${L.href?`<a href="${esc(L.href)}" target="_blank" rel="noopener">${esc(c.v)}</a>`:`<b>${esc(c.v)}</b>`}</span><button type="button" data-copy="${k}">คัดลอก</button></div>`;}).join("");
  box._cts=cts;
}
$("#bOwner").addEventListener("click",async e=>{const b=e.target.closest("[data-copy]");if(!b)return;const c=$("#bOwner")._cts[+b.dataset.copy];
  try{await navigator.clipboard.writeText(c.v);toast("คัดลอกแล้ว");}catch(err){toast(c.v);}});
$("#bGoContact").onclick=()=>$("#bOwner").scrollIntoView({behavior:"smooth",block:"center"});

async function loadCatalog(){
  if(!sb){loaded=true;$("#bItems").innerHTML=`<div class="empty"><p>หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</p></div>`;return;}
  const{data,error}=await sb.rpc("public_catalog");
  if(error){$("#bItems").innerHTML=`<div class="empty"><p>โหลดรายการอุปกรณ์ไม่สำเร็จ ลองเปิดหน้านี้ใหม่</p></div>`;return;}
  CAT=Object.assign({items:[],busy:[],kits:[],org:"",contacts:[],contactNote:"",phone:""},data||{});
  CAT.busy=(CAT.busy||[]).map(b=>({i:b.i,n:Math.max(1,+b.n||1),a:tsOf(b.f,b.ft||"00:00"),b:tsOf(b.t,b.tt||"23:59")}));
  [...sel.keys()].forEach(id=>{if(!byId(id))sel.delete(id);else sel.set(id,Math.min(sel.get(id),qtyOf(id)));});
  loaded=true;renderOwner();render();
}
async function loadMine(){
  const toks=ls.get(TK,[]);if(!sb||!toks.length)return;
  const{data,error}=await sb.rpc("request_status",{p_tokens:toks});if(error||!data)return;
  $("#bMine").innerHTML=data.length?`<div class="agenda">${data.map(x=>{const s=ST[x.status]||["",""],alt=Array.isArray(x.alt)?x.alt:[];
    return `<div class="ag static"><i class="stripe" style="background:${x.status==="rejected"?"var(--red)":x.status==="returned"?"var(--green)":x.status==="approved"?"var(--blue)":"var(--orange)"}"></i><span class="t"><b>${tSpan(tsOf(x.from,x.ft),tsOf(x.to,x.tt))} · ${(x.items||[]).length} รายการ</b><small>${esc((x.items||[]).join(", "))}</small>${x.reply?`<span class="reply"><em>ข้อความจากเจ้าของ</em>${esc(x.reply)}</span>`:""}${alt.length?`<span class="reply alt"><em>ของที่ยืมได้แทน</em>${esc(alt.join(", "))}</span>`:""}</span><span class="pill ${s[1]}">${s[0]}</span></div>`;}).join("")}</div>`:`<p class="none">ยังไม่มีคำขอจากเครื่องนี้</p>`;
}

function toggleItem(id){if(sel.has(id))sel.delete(id);else if(!qtyOf(id)){toast("ชิ้นนี้ส่งซ่อมอยู่");return;}else sel.set(id,1);render();}
$("#bItems").addEventListener("click",e=>{
  const inc=e.target.closest("[data-inc]"),dec=e.target.closest("[data-dec]");
  if(inc||dec){const id=(inc||dec).dataset[inc?"inc":"dec"];sel.set(id,Math.min(qtyOf(id),Math.max(1,(sel.get(id)||1)+(inc?1:-1))));render();return;}
  const b=e.target.closest("[data-pi]");if(b)toggleItem(b.dataset.pi);});
$("#bItems").addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-pi]")){e.preventDefault();toggleItem(e.target.dataset.pi);}});
$("#bKits").addEventListener("click",e=>{const b=e.target.closest("[data-kit]");if(!b)return;const k=(CAT.kits||[]).find(x=>x.id===b.dataset.kit);if(!k)return;
  const all=Object.keys(k.items).filter(byId),ids=all.filter(id=>qtyOf(id)>0),need=id=>Math.min(qtyOf(id),Math.max(1,+k.items[id]||1));
  if(!ids.length){toast("อุปกรณ์ในชุดนี้ส่งซ่อมอยู่");return;}if(ids.length<all.length)toast("ข้ามชิ้นที่ส่งซ่อมอยู่");
  if(ids.every(id=>(sel.get(id)||0)>=need(id)))ids.forEach(id=>sel.delete(id));else ids.forEach(id=>sel.set(id,Math.max(sel.get(id)||0,need(id))));render();});
$("#sSel").addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(!b)return;sel.delete(b.dataset.rm);render();});
$("#bCats").addEventListener("click",e=>{const b=e.target.closest("[data-c]");if(!b)return;catF=b.dataset.c;render();});
$("#bPref").addEventListener("click",e=>{const b=e.target.closest("[data-v]");if(!b)return;pref=b.dataset.v;render();});
$("#bPre").addEventListener("click",e=>{const b=e.target.closest("[data-p]");if(!b)return;const p=b.dataset.p,F=v("#bFrom")||t0;
  if(p==="half"){$("#bTo").value=F;$("#bFromT").value="09:00";$("#bToT").value="13:00";}else{$("#bTo").value=addD(F,+p-1);$("#bFromT").value="09:00";$("#bToT").value="18:00";}render();});
["#bName","#bPhone","#bOrgIn","#bLine","#bEmail","#bSearch","#bFrom","#bTo","#bFromT","#bToT","#bAvail"].forEach(id=>$(id).addEventListener("input",e=>{
  if(id==="#bFrom"&&$("#bTo").value<$("#bFrom").value)$("#bTo").value=$("#bFrom").value;
  e.target.classList.remove("err");render();}));
$("#bAvail").addEventListener("change",render);
$("#bRefresh").onclick=()=>{loadCatalog();loadMine();toast("อัปเดตแล้ว");};

let sending=false;
async function send(){
  if(sending)return;
  const F=v("#bFrom"),T=v("#bTo"),FT=v("#bFromT"),TT=v("#bToT");
  const need=(id,msg)=>{toast(msg);const el=$(id);el.classList.add("err");el.scrollIntoView({behavior:"smooth",block:"center"});setTimeout(()=>el.focus({preventScroll:true}),300);};
  if(!v("#bName"))return need("#bName","ใส่ชื่อผู้ยืม");
  if(!v("#bPhone"))return need("#bPhone","ใส่เบอร์โทร");
  if(pref==="line"&&!v("#bLine"))return need("#bLine","ใส่ LINE ID หรือเลือกช่องทางอื่น");
  if(pref==="email"&&!v("#bEmail"))return need("#bEmail","ใส่อีเมล หรือเลือกช่องทางอื่น");
  if(v("#bEmail")&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v("#bEmail")))return need("#bEmail","รูปแบบอีเมลไม่ถูกต้อง");
  if(!(tsOf(T,TT)>tsOf(F,FT))){toast("เวลาคืนต้องหลังเวลารับ");$("#st2").scrollIntoView({behavior:"smooth",block:"center"});return;}
  if(!sel.size){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");$("#st3").scrollIntoView({behavior:"smooth",block:"start"});return;}
  if(!sb){toast("หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์");return;}
  sending=true;const btns=[$("#bSend"),$("#mSend")];btns.forEach(b=>{b.disabled=true;b.dataset.t=b.textContent;b.textContent="กำลังส่ง…";});
  const qty={};sel.forEach((n,id)=>{if(n>1)qty[id]=n;});
  const base={p_name:v("#bName"),p_phone:v("#bPhone"),p_org:v("#bOrgIn"),p_note:v("#bNote"),p_from:F,p_to:T,p_items:[...sel.keys()],p_from_time:FT,p_to_time:TT};
  let r=await sb.rpc("submit_request",Object.assign({},base,{p_qty:qty,p_contact:{line:v("#bLine"),email:v("#bEmail"),pref}}));
  // server not updated yet: send without the new fields, keep them in the note
  if(r.error&&/submit_request|function|schema cache/i.test(r.error.message||"")){
    const extra=[v("#bLine")&&"LINE: "+v("#bLine"),v("#bEmail")&&"อีเมล: "+v("#bEmail"),Object.keys(qty).length&&"จำนวน: "+Object.entries(qty).map(([id,n])=>(byId(id)||{}).name+" ×"+n).join(", ")].filter(Boolean).join(" · ");
    r=await sb.rpc("submit_request",Object.assign({},base,{p_note:[v("#bNote"),extra].filter(Boolean).join("\n")}));
  }
  sending=false;btns.forEach(b=>{b.disabled=false;b.textContent=b.dataset.t;});
  if(r.error){toast(r.error.message||"ส่งคำขอไม่สำเร็จ ลองใหม่");return;}
  ls.set(TK,[r.data,...ls.get(TK,[])].slice(0,50));ls.set(PK,{Name:v("#bName"),Phone:v("#bPhone"),OrgIn:v("#bOrgIn"),Line:v("#bLine"),Email:v("#bEmail"),pref});
  sel.clear();$("#bNote").value="";render();await loadMine();
  toast("ส่งคำขอแล้ว รอเจ้าของอนุมัติ");$("#bMine").scrollIntoView({behavior:"smooth",block:"center"});
}
$("#bSend").onclick=send;$("#mSend").onclick=send;
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadMine();});
setInterval(()=>{if(!document.hidden)loadMine();},30000);
render();loadCatalog();loadMine();
})();

