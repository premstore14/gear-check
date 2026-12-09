// Public borrow page: no login. Reads the catalog and submits requests through
// security-definer RPCs, so this page can never touch the team's data directly.
(function(){
const WF=window.GearWorkflow;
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
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2600);}
const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:false}}):null;
const TOKEN=new URLSearchParams(location.search).get("t")||"";
let ME=null,view="pending",openWhy="",openCS="",calM=dstr(new Date()).slice(0,8)+"01",calSel="";
function mapLink(place,map){const m=String(map||"").trim();if(/^https:\/\//i.test(m))return m;const ll=m.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);if(ll)return "https://www.google.com/maps/search/?api=1&query="+ll[1]+","+ll[2];const q=m||String(place||"").trim();return q?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(q):"";}
function mapEmbed(place,map){const m=String(map||"").trim();let q="";const ll=m.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);if(ll)q=ll[1]+","+ll[2];else{const at=m.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||m.match(/[?&]q(?:uery)?=(-?\d+\.\d+),(-?\d+\.\d+)/);if(at)q=at[1]+","+at[2];else if(m&&!/^https?:/i.test(m))q=m;else q=String(place||"").trim();}return q?"https://maps.google.com/maps?q="+encodeURIComponent(q)+"&z=15&output=embed":"";}
const IC={clock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',pin:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',user:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/></svg>'};
const span=j=>{const a=tsOf(j.from,j.ft);let e=tsOf(j.to,j.tt);if(e<=a)e+=86400000;return[a,e];};
const live=j=>j.jstatus!=="cancelled"&&j.status!=="declined";
const myComplete=j=>WF.departments(j).filter(dep=>!j.department||j.department==="both"||j.department===dep).every(dep=>WF.stage(j,dep)==="done");
function lists(){const now=Date.now(),J=(ME&&ME.jobs)||[];
  return{pending:J.filter(j=>j.status==="pending"&&j.jstatus!=="cancelled"&&span(j)[1]>=now),
         up:J.filter(j=>live(j)&&j.status==="accepted"&&(span(j)[1]>=now||!myComplete(j))),
         past:J.filter(j=>(span(j)[1]<now&&(j.status!=="accepted"||myComplete(j)))||j.jstatus==="cancelled"||j.status==="declined").sort((a,b)=>span(b)[0]-span(a)[0]).slice(0,30)};}
function card(j){
  const[a,e]=span(j),d=new Date(a),st=j.jstatus==="cancelled"?["งานยกเลิก","cancelled"]:j.status==="pending"?["รอคุณตอบรับ","pending"]:j.status==="accepted"?["รับงานแล้ว","accepted"]:["ปฏิเสธแล้ว","declined"];
  const past=e<Date.now(),canAct=!past&&j.jstatus!=="cancelled";
  return `<article class="jc ${j.jstatus==="cancelled"?"cancelled dim":j.status}${past?" dim":""}" id="j-${esc(j.id)}">
    <div class="dt"><small>${d.toLocaleDateString("th-TH",{month:"short"})}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString("th-TH",{weekday:"short"})}</small></div>
    <div class="bd"><span class="tag ${st[1]}">${st[0]}</span>${j.jstatus==="tentative"?`<span class="tag tent">เผื่อไว้</span>`:""}
      <h3>${esc(j.title)}</h3><div class="wf-scope">${WF.typeName(j)} · ${WF.labels[j.department||"both"]}</div>
      ${j.mycall?`<div class="mycall">เวลาเรียกของคุณ <b>${esc(j.mycall)}</b></div>`:""}
      <div class="meta"><span>${IC.clock}${tSpan(a,e)} · ${durTxt(e-a)}</span>${(j.place||(j.sheet||{}).map)?`<span>${IC.pin}<a href="${esc(mapLink(j.place,(j.sheet||{}).map))}" target="_blank" rel="noopener">${esc(j.place||"เปิดแผนที่")}</a></span>`:""}${j.client?`<span>${IC.user}${esc(j.client)}</span>`:""}${window.gcalAdd&&j.status!=="cancelled"?`<span><a class="gcal" href="${esc(gcalAdd(j.title,a,e,j.place,location.href))}" target="_blank" rel="noopener">+ Google Calendar</a></span>`:""}</div>
      ${j.note?`<div class="note">${esc(j.note)}</div>`:""}
      ${j.jstatus!=="cancelled"?`<button class="cs-btn" data-cs="${esc(j.id)}">${openCS===j.id?"ซ่อน Call Sheet":"เปิด Call Sheet · แผนที่ · ตารางเวลา"}</button>`:""}
      ${openCS===j.id?csView(j):""}
      ${j.status==="accepted"&&j.jstatus!=="cancelled"?progView(j):""}
      ${(j.team||[]).length?`<div class="team">${j.team.map(t=>`<span class="${esc(t.status)}">${esc(t.name)}${t.pos?" · "+esc(t.pos):""}</span>`).join("")}</div>`:""}
      ${j.reason&&j.status==="declined"?`<div class="note">เหตุผลของคุณ: ${esc(j.reason)}</div>`:""}
      ${canAct&&j.status==="pending"?`<div class="acts2"><button class="btn danger" data-no="${esc(j.id)}">ปฏิเสธ</button><button class="btn" data-ok="${esc(j.id)}">รับงาน</button></div>`:""}
      ${canAct&&j.status!=="pending"?`<button class="lnk" data-no="${esc(j.id)}">${j.status==="accepted"?"ไปไม่ได้แล้ว? แจ้งหัวหน้า":"เปลี่ยนใจ รับงานนี้"}</button>`:""}
      ${canAct&&j.status==="accepted"?` · <button class="lnk" data-ics="${esc(j.id)}">เพิ่มลงปฏิทิน</button>`:""}
      <div class="why${openWhy===j.id?" show":""}" data-why="${esc(j.id)}"><div class="q">${["ติดงานอื่น","ไม่สบาย","ติดธุระ","เดินทางไม่สะดวก"].map(q=>`<button type="button" data-q="${q}">${q}</button>`).join("")}</div><textarea placeholder="บอกเหตุผลให้หัวหน้า (ไม่บังคับ)"></textarea><div class="acts2"><button class="btn soft" data-cancelwhy>กลับ</button><button class="btn danger" data-sendno="${esc(j.id)}">ยืนยันปฏิเสธ</button></div></div>
    </div></article>`;
}
function progView(j){
  const deps=WF.departments(j).filter(dep=>!j.department||j.department==="both"||j.department===dep),today=dstr(new Date());
  return [...deps,"shared"].map(dep=>{
    const ts=WF.tasks(j,dep),mine=ts.filter(t=>t.mine||t.open),others=ts.filter(t=>!t.mine&&!t.open),p=dep==="shared"?null:WF.progress(j,dep);
    if(!p&&!ts.length)return "";
    const si=p?WF.stages[dep].findIndex(s=>s[0]===WF.stage(j,dep)):0;
    return `<div class="pv" data-workflow="${dep}"><div class="pv-h"><span>${WF.labels[dep]}</span><b>${p?p.pct+"%":ts.length+" รายการ"}</b></div>${p?`<div class="pv-st">${WF.stages[dep].map(([k,n],i)=>`<span class="${i<si?"past":i===si?"cur":""}">${n}</span>`).join("")}</div><div class="pv-bar"><i style="width:${p.pct}%"></i></div>`:""}
    ${mine.length?`<div class="pv-l"><em>สิ่งที่คุณต้องทำ</em>${mine.map(t=>`<button type="button" class="pv-t${t.done?" done":""}" data-tk="${esc(j.id)}|${esc(t.id)}|${t.done?0:1}" aria-pressed="${!!t.done}"><span class="box">${CHECK}</span><span><b>${esc(t.t)}</b>${t.due?`<small${!t.done&&t.due<today?' class="late"':""}>ส่ง ${fD(t.due)}</small>`:""}</span></button>`).join("")}</div>`:""}
    ${others.length?`<div class="pv-l"><em>ของทีม</em>${others.map(t=>`<div class="pv-t ro${t.done?" done":""}"><span class="box">${CHECK}</span><span><b>${esc(t.t)}</b><small>${esc(t.who)}${t.due?" · ส่ง "+fD(t.due):""}</small></span></div>`).join("")}</div>`:""}${!ts.length?`<p class="note">ยังไม่มีรายการที่ต้องทำ</p>`:""}</div>`;
  }).join("");
}
function csText(j){const sh=j.sheet||{},[a,e]=span(j),ml=mapLink(j.place,sh.map),L="━━━━━━━━━━━━",d=new Date(a).toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const sch=(sh.schedule||[]).filter(r=>r.t||r.d),team=[{name:ME.name,pos:ME.pos,call:j.mycall}].concat((j.team||[]).filter(t=>t.status!=="declined"));
  return [`🎬 CALL SHEET`,`《 ${j.title} 》`,ME.org?`by ${ME.org}`:"",L,`📅 ${d}`,`⏰ คอล ${j.ft} · เลิกประมาณ ${j.tt}`,j.place?`📍 ${j.place}`:"",ml?`🗺 แผนที่: ${ml}`:"",sh.parking?`🅿️ ที่จอดรถ: ${sh.parking}`:"",
    sch.length?`${L}\n⏱ ตารางเวลา\n`+sch.map(r=>`${r.t||"--:--"}  ${r.d||""}`).join("\n"):"",
    `${L}\n👥 ทีมงาน (เวลาเรียก)\n`+team.map(t=>`${t.call||j.ft}  ${t.name}${t.pos?" · "+t.pos:""}`).join("\n"),
    sh.dress?`👕 เตรียม: ${sh.dress}`:"",...(()=>{const o=window.Site?Site.lines(sh,j.from):{};return [o.wx||"",o.wet||"",o.sun||""];})(),sh.hospital?`🏥 รพ.ใกล้สุด: ${sh.hospital}`:"",j.note?`📝 ${j.note}`:"",ME.orgPhone?`${L}\n☎️ ติดต่อออฟฟิศ: ${ME.orgPhone}`:""].filter(Boolean).join("\n");}
function csView(j){const sh=j.sheet||{},emb=mapEmbed(j.place,sh.map),ml=mapLink(j.place,sh.map),sch=(sh.schedule||[]).filter(r=>r.t||r.d);
  return `<div class="cs">${emb?`<iframe class="cs-map" src="${esc(emb)}" loading="lazy" title="แผนที่"></iframe>`:""}${ml?`<a class="btn wide cs-go" href="${esc(ml)}" target="_blank" rel="noopener">🧭 นำทางด้วย Google Maps</a>`:""}<div class="acts2" style="margin-top:0"><a class="btn cs-line" href="https://line.me/R/share?text=${encodeURIComponent(csText(j))}" target="_blank" rel="noopener">💬 ส่งเข้า LINE</a><button class="btn soft" data-cscopy="${esc(j.id)}">📋 คัดลอก</button></div>
    ${(()=>{if(!window.Site)return"";const o=Site.lines(sh,j.from);if(!o.wx&&!o.sun)return"";return `<div class="cs-site">${o.wx?`<div><span>🌦 สภาพอากาศ</span><b>${esc(o.wx)}</b>${o.wet?`<small>${esc(o.wet)}</small>`:""}</div>`:""}${o.sun?`<div><span>🌅 พระอาทิตย์</span><b>${esc(o.sun)}</b><small>${esc(o.golden)}</small></div>`:""}</div>`;})()}
    ${sch.length?`<div class="cs-h">⏱ ตารางเวลา</div><div class="cs-sch">${sch.map(r=>`<div><b>${esc(r.t||"")}</b><span>${esc(r.d||"")}</span></div>`).join("")}</div>`:""}
    ${(j.team||[]).length?`<div class="cs-h">👥 ทีมงานในกอง</div><div class="cs-team">${j.team.filter(t=>t.status!=="declined").map(t=>`<div><span>${t.status==="accepted"?"✅":"⏳"} <b>${esc(t.name)}</b> ${esc(t.pos||"")}${t.call?` · ⏰ ${esc(t.call)}`:""}</span>${t.phone?`<a href="tel:${esc(String(t.phone).replace(/[^0-9+]/g,""))}">${esc(t.phone)}</a>`:""}</div>`).join("")}</div>`:""}
    <div class="cs-kv">${sh.parking?`<div><span>🅿️ ที่จอดรถ</span><b>${esc(sh.parking)}</b></div>`:""}${sh.dress?`<div><span>👕 แต่งกาย / เตรียม</span><b>${esc(sh.dress)}</b></div>`:""}${sh.hospital?`<div><span>🏥 โรงพยาบาลใกล้สุด</span><b>${esc(sh.hospital)}${sh.hosp&&sh.hosp.lat&&window.Site?` · <a href="${esc(Site.gnav(sh.hosp.lat,sh.hosp.lng))}" target="_blank" rel="noopener">🧭 นำทาง${sh.hosp.km!=null?" "+sh.hosp.km+" กม.":""}</a>`:""}</b></div>`:""}${ME.orgPhone?`<div><span>☎️ ติดต่อออฟฟิศ</span><b><a href="tel:${esc(String(ME.orgPhone).replace(/[^0-9+]/g,""))}">${esc(ME.orgPhone)}</a></b></div>`:""}</div></div>`;}
const liveJobs=()=>(ME.jobs||[]).filter(j=>j.jstatus!=="cancelled"&&j.status!=="declined");
function jobsOn(d){const d0=tsOf(d,"00:00"),d1=tsOf(addD(d,1),"00:00");return liveJobs().filter(j=>{const[a,e]=span(j);return a<d1&&d0<e;});}
function renderCal(){
  const m0=pd(calM),y=m0.getFullYear(),mo=m0.getMonth(),today=dstr(new Date());
  $("#mMonth").textContent=m0.toLocaleDateString("th-TH",{month:"long",year:"numeric"});
  const start=new Date(y,mo,1-m0.getDay());let h="";
  for(let k=0;k<42;k++){const dt=new Date(start.getFullYear(),start.getMonth(),start.getDate()+k),d=dstr(dt),js=jobsOn(d),out=dt.getMonth()!==mo;
    if(k===35&&out)break;
    h+=`<button type="button" class="mc${out?" out":""}${d===today?" today":""}${d===calSel?" sel":""}${js.length?" has":""}" data-day="${d}"><b>${dt.getDate()}</b>${js.slice(0,2).map(j=>`<i class="${j.status==="pending"?"pd":"ok"}">${esc(j.title)}</i>`).join("")}${js.length>2?`<em>+${js.length-2}</em>`:""}</button>`;}
  $("#mGrid").innerHTML=h;
  const dd=$("#mDay");
  if(!calSel){dd.innerHTML="";return;}
  const js=jobsOn(calSel);
  dd.innerHTML=`<div class="dayh"><b>${pd(calSel).toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"long"})}</b><button type="button" id="mDayX">ปิด</button></div>`+(js.length?js.map(card).join(""):`<div class="mempty"><b>ว่างทั้งวัน</b>ไม่มีงานในวันนี้</div>`);
}
function render(){
  if(!ME)return;
  document.title="คิวงาน · "+ME.name;
  $("#mHero").style.setProperty("--c",ME.color||"#007AFF");
  $("#mAvt").textContent=String(ME.name||"?").slice(0,2);$("#mName").textContent=ME.name;$("#mPos").textContent=[ME.full,ME.pos].filter(Boolean).join(" · ");$("#mOrg").textContent=ME.org?"ทีม "+ME.org:"คิวงานของฉัน";
  const L=lists(),m0=new Date();m0.setDate(1);m0.setHours(0,0,0,0);const m1=new Date(m0);m1.setMonth(m1.getMonth()+1);
  const month=(ME.jobs||[]).filter(j=>live(j)&&j.status==="accepted"&&span(j)[0]<m1&&span(j)[1]>m0).length;
  $("#mStats").innerHTML=`<div><b>${L.pending.length}</b><span>รอตอบรับ</span></div><div><b>${L.up.length}</b><span>คิวที่จะถึง</span></div><div><b>${month}</b><span>งานเดือนนี้</span></div>`;
  $("#nPend").textContent=L.pending.length||"";$("#nUp").textContent=L.up.length||"";
  renderCal();
  $$("#mSeg [data-v]").forEach(b=>b.setAttribute("aria-selected",b.dataset.v===view));
  const arr=L[view];
  $("#mList").innerHTML=arr.length?arr.map(card).join(""):`<div class="mempty"><b>${view==="pending"?"ไม่มีงานรอตอบ":view==="up"?"ยังไม่มีคิวงาน":"ยังไม่มีประวัติงาน"}</b>${view==="pending"?"งานใหม่จะขึ้นตรงนี้ให้กดรับ":""}</div>`;
}
const $$=s=>Array.from(document.querySelectorAll(s));
async function load(){
  if(!sb){$("#mName").textContent="ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์";return;}
  if(!/^[0-9a-f-]{36}$/i.test(TOKEN)){$("#mName").textContent="ลิงก์ไม่ถูกต้อง";$("#mList").innerHTML=`<div class="mempty"><b>เปิดจากลิงก์ที่หัวหน้าส่งให้</b>ขอลิงก์ใหม่จากหัวหน้างาน</div>`;return;}
  const{data,error}=await sb.rpc("crew_me",{p_token:TOKEN});
  if(error||!data){$("#mName").textContent="ลิงก์ใช้ไม่ได้";$("#mList").innerHTML=`<div class="mempty"><b>ลิงก์นี้ถูกยกเลิกหรือไม่ถูกต้อง</b>ขอลิงก์ใหม่จากหัวหน้างาน</div>`;return;}
  const first=!ME;ME=data;
  if(first){const L=lists();if(!L.pending.length)view="up";}
  render();
  if(first&&window.CalCard)window.CalCard($("#mCal"),{toast,sub:"งานของคุณขึ้นใน Google Calendar เอง อัปเดตอัตโนมัติ",url:async()=>window.CAL_FN+"?c="+TOKEN+".ics"});
  if(first&&window.LineCard)window.LineCard($("#mLine"),{toast,pitch:"รู้ทันทีเมื่อมีงานใหม่ งานเปลี่ยน หรือใกล้เวลาคอล",
    topics:[["new_job","งานใหม่เข้า","กดรับหรือปฏิเสธได้จากลิงก์"],["change","งานเปลี่ยนหรือยกเลิก","วัน เวลา หรือสถานที่เปลี่ยน"],["remind","เตือนก่อนคอล","ล่วงหน้า 12 ชม. พร้อมแผนที่"],["task","งานย่อยใกล้ครบกำหนด","แจ้งก่อน 1 วัน"]],
    status:async()=>{const{data,error}=await sb.rpc("line_crew_status",{p_token:TOKEN});if(error)throw error;return data;},
    code:async()=>{const{data,error}=await sb.rpc("line_crew_code",{p_token:TOKEN});if(error)throw error;return data;},
    set:async(p,u)=>{const{error}=await sb.rpc("line_crew_set",{p_token:TOKEN,p_prefs:p,p_unlink:!!u});if(error)throw error;}});
}
async function respond(id,status,reason){
  const{error}=await sb.rpc("crew_respond",{p_token:TOKEN,p_job:id,p_status:status,p_reason:reason||""});
  if(error){toast(error.message||"ส่งไม่สำเร็จ ลองใหม่");return;}
  openWhy="";toast(status==="accepted"?"รับงานแล้ว หัวหน้าเห็นทันที":"แจ้งหัวหน้าแล้ว");await load();
}
function ics(J){J=Array.isArray(J)?J:[J];const f=t=>new Date(t).toISOString().replace(/[-:]/g,"").replace(/\.\d+/,"");const x=s=>String(s||"").replace(/[\\,;]/g,m=>"\\"+m).replace(/\n/g,"\\n");
  const ev=J.map(j=>{const[a,e]=span(j);return ["BEGIN:VEVENT","UID:"+j.id+"@gearcheck","DTSTAMP:"+f(Date.now()),"DTSTART:"+f(a),"DTEND:"+f(e),"SUMMARY:"+x(j.title),"LOCATION:"+x(j.place),"DESCRIPTION:"+x([j.mycall?"เวลาเรียก "+j.mycall:"",j.client,j.note].filter(Boolean).join("\n")),"BEGIN:VALARM","TRIGGER:-PT12H","ACTION:DISPLAY","DESCRIPTION:"+x(j.title),"END:VALARM","END:VEVENT"];}).flat();
  const body=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//GearCheck//Crew//TH"].concat(ev,["END:VCALENDAR"]).join("\r\n");
  const el=document.createElement("a");el.href=URL.createObjectURL(new Blob([body],{type:"text/calendar"}));el.download=(J.length===1?J[0].title:"คิวงาน-"+ME.name)+".ics";document.body.appendChild(el);el.click();setTimeout(()=>{URL.revokeObjectURL(el.href);el.remove();},3000);}
document.addEventListener("click",e=>{if(!e.target.closest("#mList,#mDay"))return;
  const g=k=>e.target.closest(k);let x;
  if(x=g("[data-ok]")){x.disabled=true;respond(x.dataset.ok,"accepted");return;}
  if(x=g("[data-no]")){const j=(ME.jobs||[]).find(z=>z.id===x.dataset.no);if(j&&j.status==="declined"){respond(j.id,"accepted");return;}openWhy=x.dataset.no;render();const w=document.querySelector(`[data-why="${CSS.escape(openWhy)}"] textarea`);w&&w.focus();return;}
  if(g("[data-cancelwhy]")){openWhy="";render();return;}
  if(x=g("[data-tk]")){const[jid,tid,dn]=x.dataset.tk.split("|");x.disabled=true;sb.rpc("crew_task",{p_token:TOKEN,p_job:jid,p_task:tid,p_done:dn==="1"}).then(({error})=>{if(error){toast(error.message||"บันทึกไม่สำเร็จ");x.disabled=false;return;}toast(dn==="1"?"เยี่ยม! ติ๊กแล้ว":"ยกเลิกติ๊กแล้ว");load();});return;}
  if(x=g("[data-cscopy]")){const j=(ME.jobs||[]).find(z=>z.id===x.dataset.cscopy);if(j){const t=csText(j);navigator.clipboard.writeText(t).then(()=>toast("คัดลอกแล้ว วางใน LINE ได้เลย"),()=>toast("คัดลอกไม่ได้ กดส่งเข้า LINE แทน"));}return;}
  if(x=g("[data-cs]")){openCS=openCS===x.dataset.cs?"":x.dataset.cs;render();return;}
  if(x=g("[data-q]")){const t=x.closest(".why").querySelector("textarea");t.value=x.dataset.q;return;}
  if(x=g("[data-sendno]")){const t=x.closest(".why").querySelector("textarea").value.trim();x.disabled=true;respond(x.dataset.sendno,"declined",t);return;}
  if(x=g("[data-ics]")){const j=(ME.jobs||[]).find(z=>z.id===x.dataset.ics);if(j)ics(j);}
});
$("#mSeg").addEventListener("click",e=>{const b=e.target.closest("[data-v]");if(!b)return;view=b.dataset.v;openWhy="";render();});
$("#mGrid").addEventListener("click",e=>{const b=e.target.closest("[data-day]");if(!b||!ME)return;const d=b.dataset.day;calSel=calSel===d?"":d;if(d.slice(0,7)!==calM.slice(0,7))calM=d.slice(0,8)+"01";openCS="";render();if(calSel)setTimeout(()=>$("#mDay").scrollIntoView({behavior:"smooth",block:"start"}),50);});
$("#mDay").addEventListener("click",e=>{if(e.target.closest("#mDayX")){calSel="";render();}});
$("#mPrev").onclick=()=>{const d=pd(calM);d.setMonth(d.getMonth()-1);calM=dstr(d);render();};
$("#mNext").onclick=()=>{const d=pd(calM);d.setMonth(d.getMonth()+1);calM=dstr(d);render();};
$("#mToday").onclick=()=>{calM=dstr(new Date()).slice(0,8)+"01";calSel=dstr(new Date());render();};
$("#mIcs").onclick=()=>{const js=liveJobs().filter(j=>j.status==="accepted"&&span(j)[1]>Date.now());if(!js.length){toast("ยังไม่มีงานที่รับแล้ว");return;}ics(js);};
$("#mRefresh").onclick=()=>{load();toast("อัปเดตแล้ว");};
document.addEventListener("visibilitychange",()=>{if(!document.hidden)load();});
setInterval(()=>{if(!document.hidden&&!openWhy&&!openCS)load();},60000);
load();
})();


