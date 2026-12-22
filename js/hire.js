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
const ST={pending:["รอตอบ","wait"],approved:["รับงานแล้ว","ok"],rejected:["ไม่รับงาน","miss"]};
const TK="gear-hire-tokens",PK="gear-hire-profile";
const ls={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d;}catch(e){return d;}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2600);}
const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:false}}):null;
let CAT={crew:[],busy:[],org:"",contacts:[],contactNote:"",phone:""},sel=new Set(),posF="",loaded=false,pref="phone";
const t0=dstr(new Date());$("#bFrom").value=t0;$("#bTo").value=t0;$("#bFrom").min=t0;$("#bTo").min=t0;
const prof=ls.get(PK,{});["Name","Phone","OrgIn","Line","Email"].forEach(k=>{if(prof[k])$("#b"+k).value=prof[k];});if(prof.pref)pref=prof.pref;
const byId=id=>CAT.crew.find(c=>c.id===id);
// อุปกรณ์ (จากแคตตาล็อกเดียวกับหน้าขอยืม)
let GC={items:[],kits:[],busy:[]},gsel=new Map(),gcat="";
const gItem=id=>GC.items.find(i=>i.id===id);
const gQty=id=>{const q=(gItem(id)||{}).qty;return q==null?1:Math.max(0,+q||0);}; // 0 = ส่งซ่อมทุกชิ้น
const gFree=(id,a,b)=>Math.max(0,gQty(id)-GC.busy.filter(x=>x.i===id&&a<x.b&&x.a<b).reduce((s,x)=>s+(x.n||1),0));
const gN=()=>[...gsel.values()].reduce((a,b)=>a+b,0);
const kitNeed=(k,id)=>Math.min(Math.max(1,gQty(id)),Math.max(1,+k.items[id]||1));
const kitIds=k=>Object.keys(k.items||{}).filter(gItem);
const kitOn=k=>{const ids=kitIds(k).filter(id=>gQty(id));return ids.length&&ids.every(id=>(gsel.get(id)||0)>=kitNeed(k,id));};
function renderGear(F,T,ok){
  const kits=(GC.kits||[]).filter(k=>kitIds(k).length);
  $("#gKits").innerHTML=kits.length?`<p class="klabel">ชุดอุปกรณ์ · กดเพื่อเลือกทั้งชุด</p><div class="kits">${kits.map(k=>{const ids=kitIds(k),on=kitOn(k),fx=ids.some(id=>!gQty(id)),busy=fx||ok&&ids.some(id=>gFree(id,F,T)<kitNeed(k,id));
    return `<div role="button" tabindex="0" class="kit${on?" on":""}${busy?" busy":""}" data-kit="${esc(k.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><span class="kh"><i>SET</i><b>${esc(k.name)}</b></span>${k.note?`<small>${esc(k.note)}</small>`:""}<small>${ids.map(id=>esc(gItem(id).name)+(kitNeed(k,id)>1?" ×"+kitNeed(k,id):"")).join(" · ")}</small><span class="st">${fx?"บางชิ้นส่งซ่อมอยู่":busy?"บางชิ้นไม่ว่างช่วงนี้":"ว่างทั้งชุด"}</span></div>`;}).join("")}</div>`:"";
  if(!GC.items.length){$("#gCats").innerHTML="";$("#gItems").innerHTML=`<p class="none">ไม่มีอุปกรณ์ให้เลือก</p>`;}
  else{
    const cn={};GC.items.forEach(i=>{const c=i.cat||"อื่น ๆ";cn[c]=(cn[c]||0)+1;});const cs=Object.keys(cn).sort((a,b)=>a.localeCompare(b,"th"));if(gcat&&!cn[gcat])gcat="";
    $("#gCats").innerHTML=cs.length>1?`<button type="button" data-gc="" aria-pressed="${!gcat}">ทั้งหมด<span>${GC.items.length}</span></button>`+cs.map(c=>`<button type="button" data-gc="${esc(c)}" aria-pressed="${gcat===c}">${esc(c)}<span>${cn[c]}</span></button>`).join(""):"";
    const q=v("#gSearch").toLowerCase();
    const list=GC.items.filter(i=>(!gcat||(i.cat||"อื่น ๆ")===gcat)&&(!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q)||String(i.cat).toLowerCase().includes(q)));
    $("#gItems").innerHTML=list.length?`<div class="tiles">${list.map(i=>{const Q=gQty(i.id),fr=ok?gFree(i.id,F,T):Q,on=gsel.has(i.id),n=gsel.get(i.id)||1,short=!Q||(ok&&fr<(on?n:1));
      return `<div role="button" tabindex="0" class="tile${on?" on":""}${short?" busy":""}" data-gi="${esc(i.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><b>${esc(i.name)}</b><span class="cat">${esc(i.cat||"อื่น ๆ")} · <code>${esc(i.code)}</code></span>${on&&Q>1?`<span class="step-q"><button type="button" data-gd="${esc(i.id)}" ${n<=1?"disabled":""}>−</button><b>${n}</b><button type="button" data-gu="${esc(i.id)}" ${n>=Q?"disabled":""}>+</button></span>`:""}<span class="st">${!Q?"ส่งซ่อมอยู่":short?(fr>0?"ว่างแค่ "+fr+" ชิ้น":"ไม่ว่าง"):(Q>1?"ว่าง "+fr+"/"+Q+" ชิ้น":"ว่าง")}</span></div>`;}).join("")}</div>`:`<div class="empty"><p>ไม่พบอุปกรณ์ที่ค้นหา</p></div>`;
  }
  $("#gAll").textContent=gcat?"เลือกทั้งหมดในหมวด "+gcat:"เลือกทั้งหมด";$("#gCount").textContent=gsel.size?"เลือก "+gN()+" ชิ้น":"";
  $("#st4").classList.toggle("ok",gsel.size>0);
}
const busyOf=(id,a,b)=>CAT.busy.find(x=>x.c===id&&a<x.b&&x.a<b);
window.pkDayState=v=>{const a=tsOf(v,"00:00"),b=tsOf(v,"23:59"),cs=[...sel],gs=[...gsel.keys()];
  if(cs.length||gs.length)return cs.some(id=>busyOf(id,a,b))||gs.some(id=>gFree(id,a,b)<(gsel.get(id)||1))?"b":"f";
  if(!CAT.crew.length)return"";return CAT.crew.some(c=>!busyOf(c.id,a,b))?"f":"b";};
function rng(){const a=tsOf($("#bFrom").value,$("#bFromT").value);let b=tsOf($("#bTo").value,$("#bToT").value);return[a,b];}
const v=id=>$(id).value.trim();
// 1 คิว = 12 ชม./วัน (ครึ่งคิว = 6 ชม.) เกินจากนั้นนับเป็น OT
function qTxt(F,T){const d0=pd(v("#bFrom")),d1=pd(v("#bTo")),days=Math.round((d1-d0)/864e5)+1,per=(T-F)/36e5/days;
  if(days===1){const h=(T-F)/36e5;const q=h<=6?0.5:1,ot=Math.max(0,h-12);return (q===0.5?"ครึ่งคิว":"1 คิว")+(ot>0?" + OT "+Math.round(ot*10)/10+" ชม.":"");}
  const ot=Math.max(0,(tsOf(v("#bTo"),v("#bToT"))-tsOf(v("#bTo"),v("#bFromT")))/36e5-12);return days+" คิว"+(ot>0?" + OT "+Math.round(ot*10)/10+" ชม./วัน":"");}
const ini=n=>String(n||"?").trim().slice(0,2);

function render(){
  const q=v("#bSearch").toLowerCase(),[F,T]=rng(),ok=isFinite(F)&&isFinite(T)&&T>F,onlyFree=$("#bAvail").checked;
  if(CAT.org)$("#hOrg").textContent="ทีมงาน "+CAT.org+" · ดูคิวว่างแล้วส่งคำขอจ้าง";
  $("#bDur").classList.toggle("bad",!ok);$("#bDur").lastElementChild.textContent=ok?durTxt(T-F)+" · "+qTxt(F,T):"เวลาจบต้องหลังเวลาเริ่ม";
  $("#st1").classList.toggle("ok",!!(v("#bName")&&v("#bPhone")));$("#st2").classList.toggle("ok",ok);$("#st3").classList.toggle("ok",sel.size>0);
  document.querySelectorAll("#bPref button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.v===pref));
  if(loaded){
    if(!CAT.crew.length){$("#bCats").innerHTML="";$("#bCrew").innerHTML=`<div class="empty"><p>ยังไม่มีรายชื่อทีมงาน</p></div>`;}
    else{
      const pn={};CAT.crew.forEach(c=>{const p=c.pos||"ทีมงาน";pn[p]=(pn[p]||0)+1;});const ps=Object.keys(pn).sort((a,b)=>a.localeCompare(b,"th"));if(posF&&!pn[posF])posF="";
      $("#bCats").innerHTML=ps.length>1?`<button type="button" data-c="" aria-pressed="${!posF}">ทั้งหมด<span>${CAT.crew.length}</span></button>`+ps.map(p=>`<button type="button" data-c="${esc(p)}" aria-pressed="${posF===p}">${esc(p)}<span>${pn[p]}</span></button>`).join(""):"";
      const base=dstr(new Date()),days=Array.from({length:14},(_,k)=>addD(base,k));
      const list=CAT.crew.filter(c=>(!posF||(c.pos||"ทีมงาน")===posF)&&(!q||c.name.toLowerCase().includes(q)||String(c.pos).toLowerCase().includes(q))&&(!onlyFree||!ok||!busyOf(c.id,F,T)||sel.has(c.id)));
      const fd=$("#bFrom").value,td=$("#bTo").value;
      $("#bCrew").innerHTML=list.length?`<div class="people">${list.map(c=>{const b=ok&&busyOf(c.id,F,T),on=sel.has(c.id);
        const strip=days.map(d=>{const d0=tsOf(d,"00:00"),d1=tsOf(addD(d,1),"00:00"),bz=CAT.busy.some(x=>x.c===c.id&&x.a<d1&&d0<x.b);const wk=[0,6].includes(pd(d).getDay());return `<span class="${bz?"b":""}${d>=fd&&d<=td?" s":""}${wk?" w":""}" title="${fD(d)} ${bz?"ติดคิว":"ว่าง"}"></span>`;}).join("");
        return `<div role="button" tabindex="0" class="pc${on?" on":""}${b?" busy":""}" data-pi="${esc(c.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><span class="top"><span class="avt" style="--c:${esc(c.color||"#007AFF")}">${esc(ini(c.name))}</span><span class="nm"><b>${esc(c.name)}</b><small>${esc(c.pos||"ทีมงาน")}</small></span></span><span class="strip">${strip}</span><span class="st">${b?"ติดคิว "+tSpan(b.a,b.b):ok?"ว่างช่วงที่เลือก":"เลือกวันเวลาก่อน"}</span></div>`;}).join("")}</div>`:`<div class="empty"><p>ไม่พบทีมงานที่ค้นหา</p></div>`;
    }
  }
  renderGear(F,T,ok);
  $("#bCount").textContent=sel.size?"เลือกแล้ว "+sel.size+" คน":"";
  $("#sWho").textContent=v("#bName")?(v("#bName")+(v("#bPhone")?" · "+v("#bPhone"):"")):"–";
  $("#sWhen").textContent=ok?tSpan(F,T):"–";
  const ids=[...sel].filter(byId),busyN=ok?ids.filter(id=>busyOf(id,F,T)).length:0;
  const gids=[...gsel.keys()].filter(gItem),gshort=ok?gids.filter(id=>gFree(id,F,T)<gsel.get(id)).length:0;
  $("#sSel").innerHTML=(ids.length||gids.length)?ids.map(id=>{const c=byId(id),b=ok&&busyOf(id,F,T);return `<div class="si${b?" busy":""}"><span>${esc(c.name)} · ${esc(c.pos||"ทีมงาน")}${b?" · ติดคิว":""}</span><button type="button" data-rm="${esc(id)}" aria-label="เอาออก">×</button></div>`;}).join("")+gids.map(id=>{const i=gItem(id),n=gsel.get(id),b=ok&&gFree(id,F,T)<n;return `<div class="si${b?" busy":""}"><span>${esc(i.name)}${n>1?" ×"+n:""}${b?" · ไม่พอ":""}</span><button type="button" data-grm="${esc(id)}" aria-label="เอาออก">×</button></div>`;}).join(""):`<p class="none">ยังไม่ได้เลือกทีมงานหรืออุปกรณ์</p>`;
  const w=[busyN?busyN+" คนติดคิว":"",gshort?gshort+" รายการอุปกรณ์ไม่พอ":""].filter(Boolean).join(" · ");
  $("#sWarn").hidden=!w;$("#sWarn").textContent=w?w+" ช่วงนี้ ส่งได้ เราจะเสนอทางเลือกอื่นให้":"";
  $("#mCnt").textContent=(sel.size||gsel.size)?[sel.size?sel.size+" คน":"",gsel.size?"อุปกรณ์ "+gN()+" ชิ้น":""].filter(Boolean).join(" · "):"ยังไม่ได้เลือก";$("#mWhen").textContent=ok?tSpan(F,T):"";
  const Fd=v("#bFrom"),Td=v("#bTo"),ft=v("#bFromT"),tt=v("#bToT");
  document.querySelectorAll("#bPre [data-q]").forEach(b=>{const q=b.dataset.q,on=q==="am"?(Fd===Td&&ft==="06:00"&&tt==="12:00"):q==="pm"?(Fd===Td&&ft==="12:00"&&tt==="18:00"):(Td===addD(Fd,+q-1)&&ft==="06:00"&&tt==="18:00");b.setAttribute("aria-pressed",on);});
  document.querySelectorAll("#bPre [data-p]").forEach(b=>{const p=b.dataset.p,on=p==="half"?(Fd===Td&&ft==="08:00"&&tt==="13:00"):(Td===addD(Fd,+p-1)&&ft==="08:00"&&tt==="18:00");b.setAttribute("aria-pressed",on);});
}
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

async function load(){
  if(!sb){loaded=true;$("#bCrew").innerHTML=`<div class="empty"><p>หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</p></div>`;return;}
  const{data,error}=await sb.rpc("crew_public");
  if(error){$("#bCrew").innerHTML=`<div class="empty"><p>${/crew_public|function|schema/i.test(error.message||"")?"ระบบจ้างงานยังไม่เปิดใช้":"โหลดรายชื่อไม่สำเร็จ ลองเปิดหน้านี้ใหม่"}</p></div>`;return;}
  CAT=Object.assign({crew:[],busy:[],org:"",contacts:[],contactNote:"",phone:""},data||{});
  CAT.busy=(CAT.busy||[]).map(b=>{const a=tsOf(b.f,b.ft||"00:00");let e=tsOf(b.t,b.tt||"23:59");if(e<=a)e+=86400000;return{c:b.c,a,b:e};});
  [...sel].forEach(id=>{if(!byId(id))sel.delete(id);});
  loaded=true;renderOwner();render();
}
async function loadGear(){
  if(!sb)return;const{data,error}=await sb.rpc("public_catalog");if(error||!data)return;
  GC={items:data.items||[],kits:data.kits||[],busy:(data.busy||[]).map(b=>({i:b.i,n:Math.max(1,+b.n||1),a:tsOf(b.f,b.ft||"00:00"),b:tsOf(b.t,b.tt||"23:59")}))};
  [...gsel.keys()].forEach(id=>{if(!gItem(id))gsel.delete(id);});render();
}
async function loadMine(){
  const toks=ls.get(TK,[]);if(!sb||!toks.length)return;
  const{data,error}=await sb.rpc("hire_status",{p_tokens:toks});if(error||!data)return;
  $("#bMine").innerHTML=data.length?`<div class="agenda">${data.map(x=>{const s=ST[x.status]||["",""];
    return `<div class="ag static"><i class="stripe" style="background:${x.status==="rejected"?"var(--red)":x.status==="approved"?"var(--green)":"var(--orange)"}"></i><span class="t"><b>${esc(x.title||"งานจ้าง")} · ${tSpan(tsOf(x.from,x.ft),tsOf(x.to,x.tt))}</b><small>${esc([(x.crew||[]).join(", "),(x.items||[]).join(", ")].filter(Boolean).join(" · "))}</small>${x.reply?`<span class="reply"><em>ข้อความจากทีม</em>${esc(x.reply)}</span>`:""}</span><span class="pill ${s[1]}">${s[0]}</span></div>`;}).join("")}</div>`:`<p class="none">ยังไม่มีคำขอจากเครื่องนี้</p>`;
}
function tog(id){sel.has(id)?sel.delete(id):sel.add(id);render();}
$("#bCrew").addEventListener("click",e=>{const b=e.target.closest("[data-pi]");if(b)tog(b.dataset.pi);});
$("#bCrew").addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-pi]")){e.preventDefault();tog(e.target.dataset.pi);}});
$("#sSel").addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(b){sel.delete(b.dataset.rm);render();return;}const g=e.target.closest("[data-grm]");if(g){gsel.delete(g.dataset.grm);render();}});
$("#gKits").addEventListener("click",e=>{const b=e.target.closest("[data-kit]");if(!b)return;const k=GC.kits.find(x=>x.id===b.dataset.kit);if(!k)return;const all=kitIds(k),ids=all.filter(id=>gQty(id));if(!ids.length){toast("อุปกรณ์ในชุดนี้ส่งซ่อมอยู่");return;}if(ids.length<all.length)toast("ข้ามชิ้นที่ส่งซ่อมอยู่");
  if(kitOn(k))ids.forEach(id=>gsel.delete(id));else ids.forEach(id=>gsel.set(id,Math.max(gsel.get(id)||0,kitNeed(k,id))));render();});
$("#gItems").addEventListener("click",e=>{const u=e.target.closest("[data-gu]"),d=e.target.closest("[data-gd]");
  if(u||d){const id=(u||d).dataset[u?"gu":"gd"];gsel.set(id,Math.min(gQty(id),Math.max(1,(gsel.get(id)||1)+(u?1:-1))));render();return;}
  const t=e.target.closest("[data-gi]");if(t){const id=t.dataset.gi;if(!gsel.has(id)&&!gQty(id)){toast("ชิ้นนี้ส่งซ่อมอยู่");return;}gsel.has(id)?gsel.delete(id):gsel.set(id,1);render();}});
$("#gCats").addEventListener("click",e=>{const b=e.target.closest("[data-gc]");if(!b)return;gcat=b.dataset.gc;render();});
$("#gSearch").addEventListener("input",render);
// เลือกทั้งหมด: เฉพาะที่เห็นอยู่ (ตามหมวด/คำค้น) และว่างในช่วงเวลาที่เลือก
const gVisible=()=>{const q=v("#gSearch").toLowerCase();return GC.items.filter(i=>(!gcat||(i.cat||"อื่น ๆ")===gcat)&&(!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q)||String(i.cat).toLowerCase().includes(q)));};
$("#gAll").onclick=()=>{const[F,T]=rng(),ok=isFinite(F)&&isFinite(T)&&T>F;let n=0,skip=0;gVisible().forEach(i=>{const fr=ok?gFree(i.id,F,T):gQty(i.id);if(fr>0){gsel.set(i.id,Math.max(gsel.get(i.id)||0,fr));n++;}else skip++;});render();toast("เลือก "+n+" รายการ"+(skip?" · ข้าม "+skip+" รายการที่ไม่ว่าง":""));};
$("#gClr").onclick=()=>{gVisible().forEach(i=>gsel.delete(i.id));render();};
$("#bCats").addEventListener("click",e=>{const b=e.target.closest("[data-c]");if(!b)return;posF=b.dataset.c;render();});
$("#bPref").addEventListener("click",e=>{const b=e.target.closest("[data-v]");if(!b)return;pref=b.dataset.v;render();});
$("#bPre").addEventListener("click",e=>{const qb=e.target.closest("[data-q]");if(qb){const q=qb.dataset.q,F=v("#bFrom")||t0;
    if(q==="am"){$("#bTo").value=F;$("#bFromT").value="06:00";$("#bToT").value="12:00";}else if(q==="pm"){$("#bTo").value=F;$("#bFromT").value="12:00";$("#bToT").value="18:00";}
    else{$("#bTo").value=addD(F,+q-1);$("#bFromT").value="06:00";$("#bToT").value="18:00";}render();return;}
  const b=e.target.closest("[data-p]");if(!b)return;const p=b.dataset.p,F=v("#bFrom")||t0;
  if(p==="half"){$("#bTo").value=F;$("#bFromT").value="08:00";$("#bToT").value="13:00";}else{$("#bTo").value=addD(F,+p-1);$("#bFromT").value="08:00";$("#bToT").value="18:00";}render();});
["#bName","#bPhone","#bOrgIn","#bLine","#bEmail","#bSearch","#bFrom","#bTo","#bFromT","#bToT","#bAvail","#bTitle","#bPlace"].forEach(id=>$(id).addEventListener("input",e=>{
  if(id==="#bFrom"&&$("#bTo").value<$("#bFrom").value)$("#bTo").value=$("#bFrom").value;e.target.classList.remove("err");render();}));
$("#bAvail").addEventListener("change",render);
$("#bRefresh").onclick=()=>{load();loadGear();loadMine();toast("อัปเดตแล้ว");};
let sending=false;
async function send(){
  if(sending)return;
  const F=v("#bFrom"),T=v("#bTo"),FT=v("#bFromT"),TT=v("#bToT");
  const need=(id,msg)=>{toast(msg);const el=$(id);el.classList.add("err");el.scrollIntoView({behavior:"smooth",block:"center"});setTimeout(()=>el.focus({preventScroll:true}),300);};
  if(!v("#bName"))return need("#bName","ใส่ชื่อผู้จ้าง");
  if(!v("#bPhone"))return need("#bPhone","ใส่เบอร์โทร");
  if(pref==="line"&&!v("#bLine"))return need("#bLine","ใส่ LINE ID หรือเลือกช่องทางอื่น");
  if(pref==="email"&&!v("#bEmail"))return need("#bEmail","ใส่อีเมล หรือเลือกช่องทางอื่น");
  if(v("#bEmail")&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v("#bEmail")))return need("#bEmail","รูปแบบอีเมลไม่ถูกต้อง");
  if(!(tsOf(T,TT)>tsOf(F,FT))){toast("เวลาจบต้องหลังเวลาเริ่ม");$("#st2").scrollIntoView({behavior:"smooth",block:"center"});return;}
  if(!sel.size&&!gsel.size){toast("เลือกทีมงานหรืออุปกรณ์อย่างน้อย 1 รายการ");$("#st3").scrollIntoView({behavior:"smooth",block:"start"});return;}
  if(!sb){toast("หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์");return;}
  sending=true;const btns=[$("#bSend"),$("#mSend")];btns.forEach(b=>{b.disabled=true;b.dataset.t=b.textContent;b.textContent="กำลังส่ง…";});
  const r=await sb.rpc("submit_hire",{p_name:v("#bName"),p_phone:v("#bPhone"),p_org:v("#bOrgIn"),p_title:v("#bTitle"),p_place:v("#bPlace"),p_note:v("#bNote"),p_from:F,p_to:T,p_from_time:FT,p_to_time:TT,p_crew:[...sel],p_contact:{line:v("#bLine"),email:v("#bEmail"),pref},p_items:Object.fromEntries(gsel),p_kits:(GC.kits||[]).filter(kitOn).map(k=>k.id)});
  sending=false;btns.forEach(b=>{b.disabled=false;b.textContent=b.dataset.t;});
  if(r.error){toast(r.error.message||"ส่งคำขอไม่สำเร็จ ลองใหม่");return;}
  ls.set(TK,[r.data,...ls.get(TK,[])].slice(0,50));ls.set(PK,{Name:v("#bName"),Phone:v("#bPhone"),OrgIn:v("#bOrgIn"),Line:v("#bLine"),Email:v("#bEmail"),pref});
  sel.clear();gsel.clear();$("#bNote").value="";render();await loadMine();
  toast("ส่งคำขอแล้ว รอทีมติดต่อกลับ");$("#bMine").scrollIntoView({behavior:"smooth",block:"center"});
}
$("#bSend").onclick=send;$("#mSend").onclick=send;
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadMine();});
setInterval(()=>{if(!document.hidden)loadMine();},30000);
render();load();loadGear();loadMine();
})();

