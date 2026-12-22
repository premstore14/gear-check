(function(){
const WF=window.GearWorkflow;
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-3);
const norm=c=>String(c||"").trim().toUpperCase();
const LS="gear-checklist-v1";
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>';
const TAPE=["#F2C230","#E0563B","#3B82C4","#3DA35D","#8E5BC7","#E58A2B","#2BA6A0","#C94F86","#7A8A2E","#6B7280"];

function blank(){const j={id:uid(),name:"งานแรก",created:Date.now(),itemIds:null,out:{},in:{}};return{v:1,items:[],jobs:[j],activeJob:j.id,mode:"out",rev:"",updatedAt:0};}
let S; try{S=JSON.parse(localStorage.getItem(LS))||blank();}catch(e){S=blank();}
if(!S.jobs||!S.jobs.length)S=blank();
if(S.mode!=="out"&&S.mode!=="in")S.mode="out";
let tab="scan",filter="todo",picking=false,recent=[];

/* ---------- persistence ---------- */
/* ---------- Supabase sync ---------- */
const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
let NAMES={};
let ROLE="none",ME_EMAIL="",ME_NAME="",ME_PROF=null,ready=false,synced=null,saveT=null,syncBusy=false,syncAgain=false,pullT=null,rt=null,reqRows=[];
function save(){
  try{localStorage.setItem(LS,JSON.stringify(S));}catch(e){}
  if(!ready)return;clearTimeout(saveT);setSync("saving");saveT=setTimeout(syncNow,350);
}
function rowsOf(st){
  const r={items:{},jobs:{},checks:{},loans:{},settings:null};
  (st.items||[]).forEach(i=>r.items[i.id]=({id:i.id,name:i.name,cat:i.cat||"อื่น ๆ",code:i.code,qty:Math.min(999,Math.max(1,Math.round(+i.qty)||1)),repair:i.repair||{}}));
  (st.jobs||[]).forEach(j=>{r.jobs[j.id]={id:j.id,name:j.name,created:Math.round(j.created||0),item_ids:j.itemIds||null,day:j.day||null,day_end:j.dayEnd||null,call_time:j.callT||null,wrap_time:j.wrapT||null,meta:j.meta||{}};
    ["out","in"].forEach(k=>Object.keys(j[k]||{}).forEach(iid=>{r.checks[j.id+"|"+iid+"|"+k]={job_id:j.id,item_id:iid,kind:k,at:Math.round(j[k][iid])};}));});
  (st.loans||[]).forEach(l=>{r.loans[l.id]={id:l.id,status:l.status,from_day:l.from||null,to_day:l.to||null,items:l.items||[],data:l};});
  if(st.settings)r.settings={id:1,data:st.settings};
  return r;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function must(q){const{error}=await q;if(error)throw error;}
async function syncNow(){
  saveT=null;if(!sb||!ready||!synced)return;
  if(syncBusy){syncAgain=true;return;}syncBusy=true;
  const cur=rowsOf(S);
  try{
    for(const t of ["items","jobs","loans"]){
      const up=Object.keys(cur[t]).filter(k=>!same(cur[t][k],synced[t][k])).map(k=>cur[t][k]);
      const del=Object.keys(synced[t]).filter(k=>!cur[t][k]);
      if(up.length)await must(sb.from(t).upsert(up));
      if(del.length)await must(sb.from(t).delete().in("id",del));
      synced[t]=cur[t];
    }
    const cu=Object.keys(cur.checks).filter(k=>!same(cur.checks[k],synced.checks[k])).map(k=>cur.checks[k]);
    if(cu.length)await must(sb.from("checks").upsert(cu,{onConflict:"job_id,item_id,kind"}));
    for(const k of Object.keys(synced.checks).filter(k=>!cur.checks[k])){
      const c=synced.checks[k];if(!cur.jobs[c.job_id])continue;
      await must(sb.from("checks").delete().match({job_id:c.job_id,item_id:c.item_id,kind:c.kind}));
    }
    synced.checks=cur.checks;
    if(cur.settings&&!same(cur.settings,synced.settings)){await must(sb.from("settings").upsert(cur.settings));synced.settings=cur.settings;}
    setSync("cloud");
  }catch(e){
    const offline=!navigator.onLine||(e&&(e.name==="TypeError"||/fetch|network/i.test(e.message||"")));
    if(offline){setSync("offline");}
    else{setSync("error");toast("บันทึกไม่สำเร็จ: "+(e.message||"ไม่มีสิทธิ์"));schedulePull(true);}
  }
  syncBusy=false;if(syncAgain){syncAgain=false;syncNow();}
}
window.addEventListener("online",()=>{if(ready)syncNow();});
function schedulePull(now){clearTimeout(pullT);pullT=setTimeout(async()=>{if(saveT||syncBusy){schedulePull();return;}try{await pullAll();}catch(e){}},now?50:500);}
async function pullAll(){
  if(!sb)return;
  const q=t=>sb.from(t).select("*");
  const [it,jb,ck,ln,st,rq]=await Promise.all([q("items"),q("jobs"),q("checks"),q("loans"),q("settings"),sb.from("requests").select("*").eq("status","pending").order("created_at")]);
  for(const r of [it,jb,ck,ln,st])if(r.error)throw r.error;
  const items=it.data.map(r=>Object.assign({id:r.id,name:r.name,cat:r.cat,code:r.code},(+r.qty>1)?{qty:+r.qty}:{},(r.repair&&Object.keys(r.repair).length)?{repair:r.repair}:{})).sort((a,b)=>String(a.code).localeCompare(String(b.code),"en",{numeric:true}));
  const jobs=jb.data.map(r=>({id:r.id,name:r.name,created:Number(r.created)||0,itemIds:r.item_ids||null,day:r.day||"",dayEnd:r.day_end||"",callT:r.call_time||"",wrapT:r.wrap_time||"",meta:r.meta&&Object.keys(r.meta).length?r.meta:undefined,out:{},in:{}})).sort((a,b)=>b.created-a.created);
  const jm={};jobs.forEach(j=>jm[j.id]=j);
  ck.data.forEach(c=>{const j=jm[c.job_id];if(j)j[c.kind][c.item_id]=Number(c.at);});
  const loansL=ln.data.map(r=>Object.assign({},r.data||{},{id:r.id,status:r.status,from:r.from_day||"",to:r.to_day||"",items:r.items||[]})).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  reqRows=rq.error?[]:rq.data;
  S.items=items;S.jobs=jobs;S.loans=loansL;S.settings=(st.data[0]&&st.data[0].data)||{};
  synced=rowsOf(S);synced.settings=st.data[0]?{id:1,data:st.data[0].data||{}}:null;
  loadPrints();
  if(!S.jobs.length){const j={id:uid(),name:"งานแรก",created:Date.now(),itemIds:null,out:{},in:{}};S.jobs=[j];}
  if(!S.jobs.find(j=>j.id===S.activeJob))S.activeJob=S.jobs[0].id;
  try{localStorage.setItem(LS,JSON.stringify(S));}catch(e){}
  render();if(!same(rowsOf(S).jobs,synced.jobs))save();
}
function setSync(st){
  const m={cloud:"ซิงก์กับเซิร์ฟเวอร์แล้ว ทีมเห็นข้อมูลชุดเดียวกัน",saving:"กำลังบันทึก…",offline:"ออฟไลน์อยู่ จะบันทึกเมื่อกลับมาออนไลน์",error:"บันทึกไม่สำเร็จ โหลดข้อมูลล่าสุดใหม่แล้ว",local:"ยังไม่ได้เชื่อมต่อเซิร์ฟเวอร์"};
  const el=$("#sync");if(!el)return;el.className="sync "+(st==="saving"?"local":st==="offline"?"error":st);$("#syncTxt").textContent=m[st]||"";
}

/* ---------- auth & roles ---------- */
const ROLE_TH={admin:"Admin",staff:"ทีมงาน",none:"รอสิทธิ์"};
const pname=x=>x&&x.nickname?x.nickname+(x.full_name?" ("+x.full_name+")":""):(x&&x.email)||"";
async function loadNames(){try{const{data}=await sb.from("profiles").select("*");(data||[]).forEach(x=>{if(x.nickname)NAMES[x.email]=x.nickname;});}catch(e){}}
function askName(force){
  if(!ME_PROF||!("nickname" in ME_PROF))return; // ฐานข้อมูลยังไม่อัปเดต
  if(ME_PROF.nickname&&!force)return;
  sheet({html:`<h3>${force?"แก้ชื่อของฉัน":"ตั้งชื่อที่ทีมจะเห็น"}</h3><p>ใช้แสดงแทนอีเมล ในประวัติการยืม การอนุมัติ และรายชื่อทีม</p>
    <label class="f">ชื่อเล่น<input type="text" id="nN" value="${esc(ME_PROF.nickname||"")}" placeholder="เช่น เปรม"></label>
    <label class="f">ชื่อ–นามสกุล<input type="text" id="nF" value="${esc(ME_PROF.full_name||"")}" placeholder="ไม่บังคับ"></label>
    <div class="acts"><button class="btn soft" data-v="0">${force?"ยกเลิก":"ไว้ทีหลัง"}</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
  bind:(el,close)=>{el.querySelector('[data-v="0"]').onclick=()=>close();el.querySelector('[data-v="1"]').onclick=async()=>{
    const n=el.querySelector("#nN").value.trim(),f=el.querySelector("#nF").value.trim();if(!n){toast("ใส่ชื่อเล่น");return;}
    const{error}=await sb.rpc("set_my_name",{p_nick:n,p_full:f});if(error){toast("บันทึกไม่สำเร็จ");return;}
    ME_PROF.nickname=n;ME_PROF.full_name=f;ME_NAME=n;$("#acctName").textContent=n+(f?" · "+f:"");paintMe();close();toast("บันทึกชื่อแล้ว");};}});
}
function gate(mode){
  document.body.classList.remove("booting");
  const g=$("#gate");g.hidden=!mode;document.body.classList.toggle("gated",!!mode);
  ["Login","Pending","Config"].forEach(k=>$("#gate"+k).hidden=mode!==k.toLowerCase());
  $("#gateSub").textContent=mode==="pending"?"บัญชีนี้ยังไม่มีสิทธิ์ใช้งาน":mode==="config"?"ยังไม่ได้เชื่อมต่อฐานข้อมูล":"เข้าสู่ระบบเพื่อจัดการอุปกรณ์";
}
async function onSession(session){
  if(!session){ready=false;stopRealtime();gate("login");return;}
  ME_EMAIL=session.user.email||"";
  const{data,error}=await sb.from("profiles").select("*").eq("id",session.user.id).maybeSingle();ME_PROF=data||null;ME_NAME=(data&&data.nickname)||"";
  ROLE=(!error&&data&&data.role)||"none";
  if(ROLE!=="admin"&&ROLE!=="staff"){ready=false;$("#pEmail").textContent=ME_EMAIL;gate("pending");return;}
  document.body.classList.toggle("role-staff",ROLE==="staff");document.body.classList.toggle("role-admin",ROLE==="admin");
  $("#acctEmail").textContent=ME_EMAIL;$("#acctName").textContent=ME_NAME?(ME_NAME+(ME_PROF.full_name?" · "+ME_PROF.full_name:"")):"ยังไม่ได้ตั้งชื่อ";$("#acctRole").textContent=ROLE_TH[ROLE];paintMe();
  gate(null);
  try{await pullAll();ready=true;setSync("cloud");startRealtime();loadCrew();askName();loadNames();initLine();}
  catch(e){toast("โหลดข้อมูลไม่สำเร็จ: "+(e.message||""));ready=false;setSync("error");}
}
let lineUI=null;
function paintMe(){const n=ME_NAME||ME_EMAIL||"?";$("#pAv").textContent=$("#mAv").textContent=n.slice(0,2);$("#mNm").textContent=ME_NAME||"ยังไม่ได้ตั้งชื่อ";}
function initLine(){
  if(ROLE==="admin"){const u=location.origin+location.pathname.replace(/\/[^/]*$/,"");if(ST().siteUrl!==u){setST({siteUrl:u});}}
  if(!window._calUI&&window.CalCard){window._calUI=1;window.CalCard($("#calCard"),{toast,reset:async()=>{const{data,error}=await sb.rpc("cal_me_token",{p_reset:true});if(error)throw error;return data;},sub:"งานทีมทั้งหมด + วันรับ/คืนของยืม ขึ้นในปฏิทินของคุณ",
    url:async()=>{const{data,error}=await sb.rpc("cal_me_token");if(error)throw error;return window.CAL_FN+"?u="+data+".ics";}});}
  if(lineUI){lineUI.reload();return;}if(!window.LineCard)return;
  const topics=[["request","คำขอยืมใหม่","จากหน้าขอยืม"],["hire","คำขอจ้างใหม่","จากหน้าจ้างทีม"],["respond","ทีมรับหรือปฏิเสธงาน",""],["overdue","ของเลยกำหนดคืน","สรุปวันละครั้ง 09:00"],["morning","สรุปงานเช้า","ทุกวัน 08:00"]];
  lineUI=window.LineCard($("#lineCard"),{toast,admin:ROLE==="admin",topics,pitch:"คำขอใหม่ ทีมตอบรับ ของเลยกำหนด เด้งเข้า LINE",
    status:async()=>{const{data,error}=await sb.rpc("line_me_status");if(error)throw error;return data;},
    code:async()=>{const{data,error}=await sb.rpc("line_me_code");if(error)throw error;return data;},
    set:async(p,u)=>{const{error}=await sb.rpc("line_me_set",{p_prefs:p,p_unlink:!!u});if(error)throw error;}});
}
const TABKEYS=["scan","list","cal","crew","gear","labels","settings"];
document.addEventListener("keydown",e=>{
  if(document.querySelector(".scrim"))return;
  const typing=/^(INPUT|TEXTAREA|SELECT)$/.test((e.target||{}).tagName||"")||(e.target&&e.target.isContentEditable);
  if(e.altKey&&!e.ctrlKey&&!e.metaKey&&/^Digit[1-7]$/.test(e.code)){e.preventDefault();setTab(TABKEYS[+e.code.slice(5)-1]);return;}
  // หน้าสแกน: พิมพ์หรือยิงเครื่องสแกน USB ได้เลยโดยไม่ต้องคลิกช่อง
  if(tab==="scan"&&!typing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key.length===1&&/[\w-]/.test(e.key)){const m=$("#manualCode");m.focus();}
});
function startRealtime(){
  stopRealtime();
  rt=sb.channel("gear-all");
  ["items","jobs","checks","loans","settings","requests"].forEach(t=>rt.on("postgres_changes",{event:"*",schema:"public",table:t},()=>schedulePull()));
  ["crew","crew_jobs","crew_assign","hire_requests"].forEach(t=>rt.on("postgres_changes",{event:"*",schema:"public",table:t},()=>scheduleCrew()));
  rt.subscribe();
}
function stopRealtime(){if(rt){try{sb.removeChannel(rt);}catch(e){}rt=null;}}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&ready){schedulePull(true);if(typeof scheduleCrew==="function")scheduleCrew();}});
async function authAction(kind){
  const email=$("#aEmail").value.trim(),password=$("#aPass").value;
  if(!email||password.length<6){toast("ใส่อีเมล และรหัสผ่านอย่างน้อย 6 ตัว");return;}
  if(kind==="up"&&$("#aNames").hidden){$("#aNames").hidden=false;$("#aSignup").textContent="ยืนยันสมัคร";$("#aNick").focus();return;}
  if(kind==="up"&&!$("#aNick").value.trim()){toast("ใส่ชื่อเล่น");$("#aNick").focus();return;}
  const b=$(kind==="up"?"#aSignup":"#aLogin");b.disabled=true;
  try{
    const r=kind==="up"?await sb.auth.signUp({email,password,options:{data:{nickname:$("#aNick").value.trim(),full_name:$("#aFull").value.trim()}}}):await sb.auth.signInWithPassword({email,password});
    if(r.error)throw r.error;
    if(kind==="up"&&!r.data.session)toast("สมัครแล้ว เปิดอีเมลเพื่อยืนยัน แล้วกลับมาเข้าสู่ระบบ");
  }catch(e){const m=e.message||"";toast(/Invalid login/i.test(m)?"อีเมลหรือรหัสผ่านไม่ถูกต้อง":/registered/i.test(m)?"อีเมลนี้สมัครแล้ว ให้กดเข้าสู่ระบบ":/confirm/i.test(m)?"ยังไม่ได้ยืนยันอีเมล":"ทำรายการไม่สำเร็จ: "+m);}
  b.disabled=false;
}
$("#aLogin").onclick=()=>authAction("in");
$("#aSignup").onclick=()=>authAction("up");
$("#aPass").addEventListener("keydown",e=>{if(e.key==="Enter")authAction("in");});
$("#pRecheck").onclick=async()=>{const{data}=await sb.auth.getSession();onSession(data.session);};
$("#pOut").onclick=()=>sb.auth.signOut();
$("#editName").onclick=()=>askName(true);
$("#signOut").onclick=async()=>{if(await confirmSheet("ออกจากระบบ?","","ออกจากระบบ",true)){await sb.auth.signOut();}};

/* ---------- helpers ---------- */
const job=()=>S.jobs.find(j=>j.id===S.activeJob)||S.jobs[0];
const jobItems=j=>j.itemIds?S.items.filter(i=>j.itemIds.includes(i.id)):S.items.slice();
// รหัสรายชิ้น เช่น EQ-001-02 สแกนแล้วนับเป็นอุปกรณ์ EQ-001
const byCode0=n=>{const it=S.items.find(i=>norm(i.code)===n);if(it)return it;const al=((S.settings||{}).codeAlias||{})[n];return al?S.items.find(i=>i.id===al):undefined;};
const byCode=c=>{const n=norm(c);return byCode0(n)||(/-\d{2,3}$/.test(n)?byCode0(n.replace(/-\d{2,3}$/,"")):undefined);};
const unitCode=(code,k)=>code+"-"+String(k).padStart(2,"0");
const cats=()=>Array.from(new Set(S.items.map(i=>i.cat||"อื่น ๆ"))).sort((a,b)=>a.localeCompare(b,"th"));
const catColor=c=>{let h=0;for(const ch of String(c))h=(h*31+ch.charCodeAt(0))>>>0;return TAPE[h%TAPE.length];};
const CAT_DICT=[[/ขาตั้งไฟ|ขาไฟ|light ?stand|c-?stand|ซีสแตนด์/i,"LST"],[/รีเฟล็?ก?เตอร์|รีเฟล|reflector|แผ่นสะท้อน/i,"RFL"],[/ซอฟต์?บ็?อกซ์|softbox|โคม|dome/i,"SBX"],[/ผ้า|diffus|scrim|flag|ธง|frame/i,"DIF"],[/กระสอบทราย|sandbag|ถุงทราย/i,"SBG"],[/ปลั๊ก|สายไฟ|power ?cable|extension/i,"PWR"],[/ขาตั้งกล้อง|tripod/i,"TRI"],[/ขาตั้งไมค์|บูม|boom/i,"BOM"],[/กล้อง|camera|body/i,"CAM"],[/เลนส์|lens/i,"LEN"],[/แบต|battery|ถ่าน|power|ไฟเลี้ยง/i,"BAT"],[/ไฟ|light|led/i,"LGT"],[/เสียง|ไมค์|mic|audio|sound/i,"SND"],[/ขาตั้ง|tripod|stand|ขา/i,"STD"],[/กริป|grip|rig|ริก/i,"GRP"],[/จอ|monitor/i,"MON"],[/การ์ด|card|memory|ssd|hdd|storage/i,"MEM"],[/^สาย|สายสัญญาณ|cable|hdmi|sdi/i,"CBL"],[/กิมบอล|gimbal|stab/i,"GIM"],[/ฟิลเตอร์|filter|nd/i,"FLT"],[/โดรน|drone/i,"DRN"],[/wireless|ไร้สาย|ส่งภาพ/i,"WLS"],[/โฟลว์|ฟอลโลว์|focus|follow/i,"FCS"],[/กระเป๋า|case|bag/i,"BAG"],[/อื่น|other|misc/i,"GEN"]];
function catPrefix(cat){const mp=catMap();return mp[cat]||catPrefix0(cat);}
function catMap(){const fixed=ST().catPrefix||{},out={},used=new Set();const all=cats();
  all.forEach(c=>{if(fixed[c]){out[c]=fixed[c];used.add(fixed[c]);}});
  all.forEach(c=>{if(out[c])return;let p=catPrefix0(c),k=0;const base=p;while(used.has(p)){k++;p=base.slice(0,2)+(k<10?k:String.fromCharCode(55+k));}out[c]=p;used.add(p);});return out;}
function catPrefix0(cat){const m=(ST().catPrefix||{})[cat];if(m)return m;const c=String(cat||"");for(const [re,p] of CAT_DICT)if(re.test(c))return p;
  const en=c.toUpperCase().replace(/[^A-Z]/g,"");if(en.length>=3)return(en[0]+en.slice(1).replace(/[AEIOU]/g,"")+en.slice(1)).slice(0,3);return "GEN";}
// เดาหมวดจากชื่อรุ่น: 1) จำจากของที่เคยจัดหมวดไว้ 2) รายชื่อยี่ห้อ/รุ่นในกองถ่าย
const GEAR_DICT=[
 [/c-?stand|light ?stand|ขาตั้งไฟ|ขาไฟ|combo stand|baby stand|avenger|matthews/i,"ขาตั้งไฟ"],
 [/reflector|รีเฟล|5-?in-?1|แผ่นสะท้อน/i,"รีเฟล็กเตอร์"],
 [/softbox|lantern|light ?dome|ซอฟต์บ็อกซ์|โคม|parabolic|fresnel attach|spotlight mount/i,"ซอฟต์บ็อกซ์"],
 [/sand ?bag|กระสอบทราย/i,"กระสอบทราย"],
 [/butterfly|scrim|flag|diffusion|ผ้า|silk|grid cloth|floppy/i,"ผ้า/ธง"],
 [/tripod|sachtler|manfrotto|miller|o'?connor|ขาตั้งกล้อง|fluid head/i,"ขาตั้งกล้อง"],
 [/gimbal|ronin|\brs ?[234]\b|crane|dji rs|zhiyun|กิมบอล/i,"กิมบอล"],
 [/mavic|inspire|avata|drone|โดรน|dji mini|dji air/i,"โดรน"],
 [/smallhd|atomos|ninja|shogun|monitor|จอ|feelworld|portkeys|cine ?7|ultra ?7/i,"จอ"],
 [/hollyland|teradek|cvw|accsoon|vaxis|wireless video|ส่งภาพ/i,"ส่งภาพไร้สาย"],
 [/nucleus|tilta.*focus|follow ?focus|dji focus|arri wcu|โฟกัส/i,"ฟอลโลว์โฟกัส"],
 [/cfexpress|sd ?card|sdxc|cfast|ssd|samsung t[579]|sandisk|การ์ด|memory|card reader/i,"การ์ด/สตอเรจ"],
 [/np-?f\d|np-?fz|fz-?100|fz100|v-?mount|gold ?mount|b-?mount|lp-?e6|bp-?u|battery|แบต|core ?swx|idx|anton|charger|ที่ชาร์จ/i,"แบต"],
 [/rode|sennheiser|deity|zoom h\d|zoom f\d|tascam|sound ?devices|lav|lavalier|boom|ไมค์|mic|shotgun|mke ?\d|ntg|wireless go|comtica|saramonic/i,"เสียง"],
 [/aputure|amaran|godox|nanlite|nanguang|astera|kino ?flo|arri sky|skypanel|litepanel|quasar|zhiyun molus|ls ?\d+|600d|300d|1200d|tube light|ไฟ|light|led panel|pavotube/i,"ไฟ"],
 [/\bgm\b|g master|zeiss|sigma|tamron|samyang|rokinon|cooke|laowa|xeen|dzofilm|sirui|atlas|canon rf ?\d|ef ?\d|\d+-\d+ ?mm|\d+ ?mm|f ?\/?\d\.\d|t ?\d\.\d|เลนส์|lens|anamorphic/i,"เลนส์"],
 [/nd ?filter|vnd|polar|black ?pro|mist|ฟิลเตอร์|filter|matte ?box/i,"ฟิลเตอร์"],
 [/cage|rig|tilta|smallrig|top handle|baseplate|easyrig|shoulder|กริป|ริก/i,"ริก/กริป"],
 [/hdmi|sdi|cable|สาย|usb-?c|xlr|d-?tap/i,"สาย"],
 [/a7 ?s|a7 ?r|a7 ?iv|a7 ?c|a7s3|a7siii|fx ?3|fx ?30|fx ?6|fx ?9|venice|burano|alexa|amira|arri|red |komodo|v-?raptor|raptor|canon c ?\d|eos r|r5|r6|bmpcc|pocket 6k|pocket 4k|blackmagic|ursa|gh[56]|s1h|lumix|fujifilm|x-?h2|x-?t[45]|z ?cam|zcam|gopro|osmo|pocket 3|camera|กล้อง|body/i,"กล้อง"],
 [/case|pelican|nanuk|bag|กระเป๋า|กล่อง/i,"กระเป๋า/เคส"],
 [/ปลั๊ก|power ?strip|extension|โรล|ปลั๊กพ่วง/i,"ปลั๊กไฟ"]];
const tok=n=>String(n||"").toLowerCase().replace(/[^a-z0-9ก-๙ ]+/g," ").split(/\s+/).filter(w=>w.length>=2);
function guessCat(name,skipId){const t=tok(name);if(!t.length)return "";
  const score={};S.items.forEach(i=>{if(i.id===skipId||!i.cat||i.cat==="อื่น ๆ")return;const it=tok(i.name);
    if(it[0]&&it[0]===t[0])score[i.cat]=(score[i.cat]||0)+3;if(it[1]&&t[1]&&it[0]===t[0]&&it[1]===t[1])score[i.cat]=(score[i.cat]||0)+3;
    t.forEach(w=>{if(w.length>=3&&it.includes(w))score[i.cat]=(score[i.cat]||0)+1;});});
  const best=Object.entries(score).sort((a,b)=>b[1]-a[1])[0];if(best&&best[1]>=3)return best[0];
  for(const [re,c] of GEAR_DICT)if(re.test(name)){const ex=cats().find(x=>x===c||x.split("/")[0]===c.split("/")[0]);return ex||c;}
  return "";}
const studioPrefix=()=>norm(ST().codePrefix||"BNS").replace(/[^A-Z0-9]/g,"")||"BNS";
const mkCode=(cat,n)=>studioPrefix()+"-"+catPrefix(cat)+"-"+String(n).padStart(3,"0");
function nextCode(cat){cat=cat||"อื่น ๆ";let n=1;const u=new Set(S.items.map(i=>norm(i.code)));while(u.has(mkCode(cat,n)))n++;return mkCode(cat,n);}
function openCodes(){const t=ST();const cs=cats();const pre=Object.assign({},t.catPrefix||{});
  const plan=()=>{const sp=(document.querySelector("#cdS")||{}).value;const save=Object.assign({},S.settings);S.settings=Object.assign({},S.settings||{},{codePrefix:sp||t.codePrefix||"BNS",catPrefix:pre});
    const cnt={},out=[];[...S.items].sort((a,b)=>(a.cat||"").localeCompare(b.cat||"","th")||String(a.code).localeCompare(String(b.code),undefined,{numeric:true})).forEach(i=>{const c=i.cat||"อื่น ๆ";cnt[c]=(cnt[c]||0)+1;out.push([i,mkCode(c,cnt[c])]);});S.settings=save;return out;};
  const unc=S.items.filter(i=>!i.cat||i.cat==="อื่น ๆ").map(i=>({i,g:guessCat(i.name,i.id)}));
  sheet({html:`<h3>รหัสอุปกรณ์</h3><p>รูปแบบ <b>สตูดิโอ-หมวด-ลำดับ</b> เช่น <code>BNS-CAM-001</code> ชิ้นย่อยต่อท้าย <code>-01</code></p>
    ${unc.length?`<div class="ac"><div class="ac-h"><span>✨</span><div><b>จัดหมวดอัตโนมัติ</b><small>${unc.length} ชิ้นยังไม่มีหมวด ระบบเดาจากชื่อรุ่นให้ ตรวจแล้วกดใช้</small></div></div>
      <div class="ac-l">${unc.map((x,k)=>`<label><span>${esc(x.i.name)}</span><input type="text" data-ac="${k}" list="acCats" value="${esc(x.g)}" placeholder="อื่น ๆ" class="${x.g?"g":""}"></label>`).join("")}</div>
      <datalist id="acCats">${[...new Set([...cats().filter(c=>c!=="อื่น ๆ"),...GEAR_DICT.map(d=>d[1])])].map(c=>`<option value="${esc(c)}">`).join("")}</datalist>
      <button type="button" class="btn sm" id="acGo">ใช้หมวดที่เสนอ</button></div>`:""}
    <label class="f">ตัวย่อสตูดิโอ (2–4 ตัว)<input type="text" id="cdS" maxlength="4" value="${esc(t.codePrefix||"BNS")}" style="text-transform:uppercase"></label>
    <h4>ตัวย่อแต่ละหมวด (3 ตัว)</h4><div class="cdgrid">${cs.map(c=>`<label class="cdc"><span><i class="swatch" style="background:${catColor(c)}"></i>${esc(c)}</span><input type="text" maxlength="3" data-cp="${esc(c)}" value="${esc(catPrefix(c))}"></label>`).join("")}</div>
    <h4>ตัวอย่างหลังเปลี่ยน</h4><div class="cdprev" id="cdPrev"></div>
    <p class="note">ป้ายเก่าที่ติดอยู่ยังสแกนเจอ ระบบจำรหัสเดิมไว้ ค่อย ๆ พิมพ์ป้ายใหม่เปลี่ยนทีหลังได้</p>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn" data-v="1">เปลี่ยนรหัสทั้งหมด</button></div>`,
  bind:(el,close)=>{const draw=()=>{const p=plan();el.querySelector("#cdPrev").innerHTML=p.slice(0,60).map(([i,c])=>`<div><span>${esc(i.name)}</span><code class="old">${esc(i.code)}</code><b>→</b><code class="new">${esc(c)}</code></div>`).join("")+(p.length>60?`<p class="note">และอีก ${p.length-60} รายการ</p>`:"");};
    el.addEventListener("input",e=>{const x=e.target;if(x.dataset.cp!=null){x.value=x.value.toUpperCase().replace(/[^A-Z0-9]/g,"");if(x.value)pre[x.dataset.cp]=x.value;else delete pre[x.dataset.cp];}if(x.id==="cdS")x.value=x.value.toUpperCase().replace(/[^A-Z0-9]/g,"");draw();});draw();
    el.querySelector('[data-v="0"]').onclick=close;
    const ag=el.querySelector("#acGo");if(ag)ag.onclick=()=>{let n=0;el.querySelectorAll("[data-ac]").forEach(x=>{const v=x.value.trim();if(v&&v!=="อื่น ๆ"){unc[+x.dataset.ac].i.cat=v;n++;}});save();render();close();toast("จัดหมวดแล้ว "+n+" ชิ้น");setTimeout(openCodes,250);};
    el.querySelector('[data-v="1"]').onclick=()=>{const p=plan(),nc=new Set(p.map(x=>x[1]));if(nc.size!==p.length){toast("รหัสซ้ำ ตรวจตัวย่อหมวดอีกครั้ง");return;}
      const al=Object.assign({},(S.settings||{}).codeAlias||{});p.forEach(([i,c])=>{if(norm(i.code)!==c)al[norm(i.code)]=i.id;i.code=c;});nc.forEach(c=>delete al[c]);
      setST({codePrefix:el.querySelector("#cdS").value||"BNS",catPrefix:pre,codeAlias:al});save();close();render();toast("เปลี่ยนรหัสแล้ว "+p.length+" รายการ");};}});}
const tm=ts=>new Date(ts).toLocaleTimeString("th-TH",{hour:"2-digit",minute:"2-digit"});
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2000);}
let actx;
function beep(good){try{actx=actx||new(window.AudioContext||window.webkitAudioContext)();const o=actx.createOscillator(),g=actx.createGain();o.frequency.value=good?1320:300;o.type=good?"sine":"square";const d=good?.12:.32;g.gain.setValueAtTime(.14,actx.currentTime);g.gain.exponentialRampToValueAtTime(.001,actx.currentTime+d);o.connect(g).connect(actx.destination);o.start();o.stop(actx.currentTime+d);}catch(e){}try{navigator.vibrate&&navigator.vibrate(good?50:[80,60,80]);}catch(e){}}

/* ---------- bottom sheet (replaces prompt/confirm) ---------- */
function sheet(build){
  return new Promise(res=>{
    const sc=document.createElement("div");sc.className="scrim";
    sc.innerHTML=`<div class="sheet${build.wide?" wide":""}" role="dialog" aria-modal="true">${build.html}</div>`;
    document.body.appendChild(sc);
    const previous=document.activeElement;
    const close=v=>{document.removeEventListener("keydown",keys);sc.remove();if(previous&&previous.isConnected)previous.focus();res(v);};
    const keys=e=>{if(sc!==Array.from(document.querySelectorAll(".scrim")).pop())return;if(e.key==="Escape"){e.preventDefault();close(null);}else if(e.key==="Tab"){const all=Array.from(sc.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')).filter(x=>x.getClientRects().length&&!x.classList.contains("pk-src"));const first=all[0],last=all[all.length-1];if(e.shiftKey&&(document.activeElement===first||!sc.contains(document.activeElement))){e.preventDefault();last&&last.focus();}else if(!e.shiftKey&&(document.activeElement===last||!sc.contains(document.activeElement))){e.preventDefault();first&&first.focus();}}};
    document.addEventListener("keydown",keys);
    sc.addEventListener("click",e=>{if(e.target===sc)close(null);});
    build.bind&&build.bind(sc.firstElementChild,close);
    const f=sc.querySelector("input,button");f&&f.focus();
  });
}
const confirmSheet=(title,body,yes,danger)=>sheet({html:`<h3>${esc(title)}</h3>${body?`<p>${esc(body)}</p>`:""}<div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn ${danger?"danger":"tape"}" data-v="1">${esc(yes)}</button></div>`,
  bind:(el,close)=>el.querySelectorAll("[data-v]").forEach(b=>b.onclick=()=>close(b.dataset.v==="1"))});

/* ---------- check logic ---------- */
function result(cls,ico,title,sub,acts){
  const r=$("#res");r.className="res "+cls;
  r.innerHTML=`<span class="ico">${ico}</span><span class="t"><b>${title}</b><small>${sub}</small>${acts?`<span class="acts">${acts}</span>`:""}</span>`;
  void r.offsetWidth;r.classList.add("flash");
}
/* ---------- repair status: it.repair = {"<ชิ้นที่>":{n:อาการ,at}} (ของชิ้นเดียวใช้ "1") ---------- */
const badOf=(it,k)=>((it&&it.repair)||{})[k||1]||null;
const badN=it=>{const q=Math.max(1,+it.qty||1);return Object.keys(it.repair||{}).filter(k=>+k>=1&&+k<=q).length;};
const okN=it=>Math.max(0,Math.max(1,+it.qty||1)-badN(it));
const okQty=id=>{const i=S.items.find(x=>x.id===id);return i?okN(i):0;};
// ชิ้นที่ต้องเช็กจริงในงานนี้: ตัดชิ้นที่ซ่อมอยู่ออก ยกเว้นออกกองไปแล้ว
const liveU=(j,u)=>!badOf(u.it,u.k)||!!uDone(j,"out",u)||!!uDone(j,"in",u);
const liveUnits=(j,items)=>unitsOf(items).filter(u=>liveU(j,u));
const itDone=(j,m,i)=>{if(j[m][i.id])return true;const l=liveUnits(j,[i]);return l.length>0&&l.every(u=>uDone(j,m,u));};
const liveItems=j=>jobItems(j).filter(i=>liveUnits(j,[i]).length);
function setBad(id,k,note){const it=S.items.find(i=>i.id===id);if(!it)return;const r=Object.assign({},it.repair||{});const lg=(r.log||[]).slice(-49),K=k||1,was=r[K];if(note===null&&was)lg.push({k:K,n:was.n||"",at:was.at||0,end:Date.now()});if(lg.length)r.log=lg;if(note===null)delete r[K];else r[K]={n:String(note||"").trim().slice(0,200),at:(r[k||1]||{}).at||Date.now()};if(Object.keys(r).length)it.repair=r;else delete it.repair;save();}
function repairSheet(id,focusK){
  if(ROLE!=="admin"){toast("เฉพาะ admin ตั้งสถานะซ่อม");return;}
  const it=S.items.find(i=>i.id===id);if(!it)return;const q=Math.max(1,+it.qty||1);
  const row=k=>{const b=badOf(it,k);return `<div class="rp${b?" on":""}" data-k="${k}"><div class="rp-h"><span><code>${esc(unitCode(it.code,k))}</code>${b&&b.at?`<small>ซ่อมตั้งแต่ ${fD(dstr(new Date(b.at)))}</small>`:""}</span><div class="mode"><button type="button" data-s="0" aria-pressed="${!b}">ใช้ได้</button><button type="button" data-s="1" aria-pressed="${!!b}">ส่งซ่อม</button></div></div><input type="text" maxlength="200" placeholder="อาการ เช่น ขาหัก ไฟไม่ติด (ไม่บังคับ)" aria-label="อาการของ ${esc(unitCode(it.code,k))}" value="${esc(b?b.n:"")}"></div>`;};
  sheet({html:`<h3>สถานะซ่อม</h3><p>${esc(it.name)} · ชิ้นที่ส่งซ่อมจะจองหรือยืมไม่ได้ และเตือนตอนสแกนออกกอง</p><div class="rps">${Array.from({length:q},(_,x)=>row(x+1)).join("")}</div><div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
  bind:(el,close)=>{
    const set=(r,on)=>{r.classList.toggle("on",on);r.querySelectorAll("[data-s]").forEach(b=>b.setAttribute("aria-pressed",String((b.dataset.s==="1")===on)));};
    el.querySelector(".rps").addEventListener("click",e=>{const b=e.target.closest("[data-s]");if(!b)return;const r=b.closest(".rp");set(r,b.dataset.s==="1");if(b.dataset.s==="1")r.querySelector("input").focus();});
    if(focusK){const r=el.querySelector(`.rp[data-k="${focusK}"]`);if(r){set(r,true);setTimeout(()=>{r.scrollIntoView({block:"center"});r.querySelector("input").focus();},0);}}
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector('[data-v="1"]').onclick=()=>{el.querySelectorAll(".rp").forEach(r=>setBad(id,+r.dataset.k,r.classList.contains("on")?r.querySelector("input").value:null));close();render();const I=S.items.find(i=>i.id===id),n=I?badN(I):0;toast(n?"ส่งซ่อม "+n+" ชิ้น":"ใช้ได้ทุกชิ้น");};
  }});
}
const unitsDone=(j,mode,it)=>{const q=Math.max(1,+it.qty||1);let n=0;for(let k=1;k<=q;k++)if(j[mode][it.id+"#"+k])n++;return n;};
function handleCode(raw,quiet,force){
  const code=norm(raw);if(!code)return false;
  const j=job(),it=byCode(code),mode=S.mode;
  if(!it){if(!quiet){beep(false);result("warn","?","ไม่พบรหัส "+esc(code),"ยังไม่มีอุปกรณ์ที่ใช้รหัสนี้",`<button class="btn sm" data-act="newcode" data-code="${esc(code)}">เพิ่มเป็นอุปกรณ์ใหม่</button>`);}return false;}
  if(j.itemIds&&!j.itemIds.includes(it.id)){if(!quiet){beep(false);result("warn","!",esc(it.name),"ไม่ได้อยู่ในรายการของงานนี้",`<button class="btn sm" data-act="addjob" data-id="${it.id}">เพิ่มเข้างานนี้แล้วเช็ก</button>`);}return false;}
  const q=Math.max(1,+it.qty||1);let uk=0,unitTxt="";
  const badWarn=k=>{const b=mode==="out"&&badOf(it,k);if(!b)return false;if(!quiet){beep(false);const c=unitCode(it.code,k||1);
    result("warn","!",esc(it.name)+" ส่งซ่อมอยู่",esc(c)+(b.n?" · "+esc(b.n):"")+" · ยังไม่ได้เช็กออก",`<button class="btn sm soft" data-act="forceout" data-code="${esc(k?c:it.code)}">เอาออกกองอยู่ดี</button>`+(ROLE==="admin"?`<button class="btn sm" data-act="fixed" data-id="${it.id}" data-k="${k||1}" data-code="${esc(k?c:it.code)}">ซ่อมเสร็จแล้ว</button>`:""));}return true;};
  if(q>1){const m=code.match(/-(\d{2,3})$/);if(m&&!byCode0(code))uk=parseInt(m[1],10);
    if(uk>q){if(!quiet){beep(false);result("warn","!",esc(it.name),"มีแค่ "+q+" ชิ้น แต่สแกนชิ้นที่ "+uk);}return false;}
    if(!uk){for(let k=1;k<=q;k++)if(!uDone(j,mode,{it,k,key:it.id+"#"+k})&&(mode!=="out"||!badOf(it,k))){uk=k;break;}
      if(!uk&&mode==="out")for(let k=1;k<=q;k++)if(!uDone(j,mode,{it,k,key:it.id+"#"+k})){uk=k;break;}}
    if(uk&&!force&&!j[mode][it.id+"#"+uk]&&badWarn(uk))return false;
    if(!uk||j[mode][it.id+"#"+uk]){if(!quiet){beep(false);result("warn","2×",esc(it.name),uk?"ชิ้นที่ "+uk+" สแกนไปแล้วเมื่อ "+tm(j[mode][it.id+"#"+uk])+" · "+esc(unitCode(it.code,uk)):"สแกนครบ "+q+" ชิ้นแล้ว");}return false;}
    j[mode][it.id+"#"+uk]=Date.now();const n=unitsDone(j,mode,it);if(n>=q)j[mode][it.id]=Date.now();unitTxt=" · ชิ้นที่ "+uk+" ("+n+"/"+q+")";
  }else{
  if(j[mode][it.id]){if(!quiet){beep(false);result("warn","2×",esc(it.name),"สแกนไปแล้วเมื่อ "+tm(j[mode][it.id])+" · "+esc(it.code));}return false;}
  if(!force&&badWarn(0))return false;
  j[mode][it.id]=Date.now();}
  save();
  recent.unshift({name:it.name,code:it.code,at:Date.now()});recent=recent.slice(0,6);
  if(!quiet){beep(true);const left=liveUnits(j,jobItems(j)).filter(u=>!uDone(j,mode,u)).length;
    result("ok",CHECK,esc(it.name),esc(it.cat||"")+" · "+esc(uk?unitCode(it.code,uk):it.code)+esc(unitTxt)+" — "+(left?"เหลืออีก "+left+" ชิ้น":"ครบทุกชิ้นแล้ว"),mode==="in"&&ROLE==="admin"?`<button class="btn sm soft" data-act="broken" data-id="${it.id}" data-k="${uk||1}">แจ้งเสีย</button>`:"");}
  renderHeader();renderRecent();return true;
}
$("#res").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.act==="newcode"){setTab("gear");gAddOpen(true);$("#gCode").value=b.dataset.code;$("#gName").focus();}
  if(b.dataset.act==="forceout")handleCode(b.dataset.code,false,true);
  if(b.dataset.act==="fixed"){setBad(b.dataset.id,+b.dataset.k,null);handleCode(b.dataset.code);}
  if(b.dataset.act==="broken")repairSheet(b.dataset.id,+b.dataset.k);
  if(b.dataset.act==="addjob"){const j=job();j.itemIds.push(b.dataset.id);save();handleCode(S.items.find(i=>i.id===b.dataset.id).code);}
});
$("#manualBtn").onclick=()=>{handleCode($("#manualCode").value);$("#manualCode").value="";};
$("#manualCode").addEventListener("keydown",e=>{if(e.key==="Enter")$("#manualBtn").click();});

/* ---------- decode from photo ---------- */
let fileQr=null,zxReady=null;
function zx(){
  if(zxReady)return zxReady;
  zxReady=(async()=>{
    if(!window.ZXingWASM||typeof WebAssembly!=="object")return null;
    try{
      const ov=window.ZX_WASM_B64?{wasmBinary:Uint8Array.from(atob(window.ZX_WASM_B64),c=>c.charCodeAt(0)).buffer}:undefined;
      await window.ZXingWASM.prepareZXingModule(ov?{overrides:ov,fireImmediately:true}:{fireImmediately:true});
      return window.ZXingWASM;
    }catch(e){return null;}
  })();
  return zxReady;
}
async function loadBitmap(file){try{return await createImageBitmap(file,{imageOrientation:"from-image"});}catch(e){return await createImageBitmap(file);}}
function rotCanvas(bmp,deg,max){
  const k=Math.min(1,max/Math.max(bmp.width,bmp.height)),w=bmp.width*k,h=bmp.height*k,r=deg*Math.PI/180;
  const W=Math.ceil(Math.abs(w*Math.cos(r))+Math.abs(h*Math.sin(r))),H=Math.ceil(Math.abs(w*Math.sin(r))+Math.abs(h*Math.cos(r)));
  const c=document.createElement("canvas");c.width=W;c.height=H;const x=c.getContext("2d",{willReadFrequently:true});
  x.fillStyle="#fff";x.fillRect(0,0,W,H);x.translate(W/2,H/2);x.rotate(r);x.drawImage(bmp,-w/2,-h/2,w,h);return c;
}
const canvasFile=c=>new Promise(r=>c.toBlob(b=>r(new File([b],"scan.jpg",{type:"image/jpeg"})),"image/jpeg",.92));
// QR codes read at any angle; 1D barcodes need their bars near upright, so a tilted photo is retried at several rotations.
const ANGLES=[0,30,-30,45,-45,15,-15,60,-60,75,-75];
async function decodeFile(file,progress){
  const out=new Set(),known=c=>!!byCode(c),done=()=>[...out].some(known);
  let bmp=null;try{bmp=await loadBitmap(file);}catch(e){}
  if(bmp&&"BarcodeDetector" in window){try{const bd=new BarcodeDetector();(await bd.detect(bmp)).forEach(c=>out.add(c.rawValue));}catch(e){}}
  if(done()||!bmp)return Array.from(out);
  const Z=await zx();
  if(Z){
    for(let k=0;k<ANGLES.length;k++){
      if(progress)progress(k,ANGLES.length);
      const c=rotCanvas(bmp,ANGLES[k],1600),id=c.getContext("2d").getImageData(0,0,c.width,c.height);
      try{(await Z.readBarcodes(id,{tryHarder:true,tryRotate:true,tryInvert:false,tryDownscale:true,maxNumberOfSymbols:16})).forEach(x=>{if(x.isValid&&x.text)out.add(x.text);});}catch(e){}
      if(done())return Array.from(out);
    }
    return Array.from(out);
  }
  if(!window.Html5Qrcode)return Array.from(out);
  if(!fileQr){const F=window.Html5QrcodeSupportedFormats;
    fileQr=new Html5Qrcode("reader-file",F?{verbose:false,formatsToSupport:[F.QR_CODE,F.CODE_128,F.CODE_39,F.EAN_13,F.EAN_8,F.UPC_A,F.UPC_E,F.CODE_93,F.ITF,F.DATA_MATRIX]}:{verbose:false});}
  for(let k=0;k<ANGLES.length;k++){
    if(progress)progress(k,ANGLES.length);
    try{const r=await fileQr.scanFile(await canvasFile(rotCanvas(bmp,ANGLES[k],1400)),false);if(r){out.add(r);if(known(r))break;}}catch(e){}
  }
  return Array.from(out);
}
async function onPhoto(input,cb){
  const f=input.files&&input.files[0];input.value="";if(!f)return;
  const sh=$("#shutter");sh.classList.add("busy");$("#shutterTxt").textContent="กำลังอ่าน…";
  const codes=await decodeFile(f,(k,n)=>{if(k>1)$("#shutterTxt").textContent="หมุนหาบาร์โค้ด "+Math.round(k/n*100)+"%";});
  sh.classList.remove("busy");$("#shutterTxt").textContent="ถ่ายป้าย";
  cb(codes);
}
$("#photoIn").addEventListener("change",e=>onPhoto(e.target,codes=>{
  if(!codes.length){beep(false);result("warn","?","อ่านป้ายไม่ออก","ถ่ายให้ป้ายเต็มกรอบ ไม่เบลอ ไม่สะท้อนแสง ถ้าเป็นบาร์โค้ดให้ถือกล้องตรงแนวแท่ง หรือใช้ป้าย QR ซึ่งอ่านง่ายกว่ามาก");return;}
  if(codes.length===1){handleCode(codes[0]);return;}
  let ok=0,bad=[];codes.forEach(c=>handleCode(c,true)?ok++:bad.push(norm(c)));
  beep(ok>0);
  result(ok&&!bad.length?"ok":"warn",ok?CHECK:"!","เช็ก "+ok+" จาก "+codes.length+" ป้าย",bad.length?"ข้ามไป: "+esc(bad.join(", ")):"ครบทุกป้ายในรูป");
}));
$("#codePhotoIn").addEventListener("change",e=>onPhoto(e.target,codes=>{
  if(!codes.length){toast("อ่านบาร์โค้ดไม่ออก ลองถ่ายใหม่");return;}
  $("#gCode").value=norm(codes[0]);toast("ได้รหัส "+norm(codes[0]));
}));

/* ---------- optional live camera ---------- */
let live=null,liveOn=false,last="",lastAt=0;
if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&window.Html5Qrcode)$("#liveBtn").hidden=false;
$("#liveBtn").onclick=async()=>{
  if(liveOn){await stopLive();return;}
  try{live=live||new Html5Qrcode("reader",{verbose:false});$("#camBox").hidden=false;
    await live.start({facingMode:"environment"},{fps:12,qrbox:(w,h)=>{const s=Math.floor(Math.min(w,h)*.7);return{width:s,height:s};}},
      t=>{const n=Date.now();if(t===last&&n-lastAt<2500)return;last=t;lastAt=n;handleCode(t);},()=>{});
    liveOn=true;$("#liveBtn").textContent="ปิดกล้องสด";
  }catch(e){$("#camBox").hidden=true;$("#liveBtn").hidden=true;toast("กล้องสดใช้ไม่ได้ในหน้านี้ ใช้ปุ่มถ่ายป้ายแทน");}
};
async function stopLive(){if(live&&liveOn){try{await live.stop();}catch(e){}}liveOn=false;$("#camBox").hidden=true;$("#liveBtn").textContent="สแกนต่อเนื่องด้วยกล้องสด";}

/* ---------- render ---------- */
// แตกของที่มีหลายชิ้นเป็นเลขย่อย: {it,k,key,code}
const unitsOf=items=>items.flatMap(i=>{const q=Math.max(1,+i.qty||1);return q>1?Array.from({length:q},(_,x)=>({it:i,k:x+1,key:i.id+"#"+(x+1),code:unitCode(i.code,x+1)})):[{it:i,k:0,key:i.id,code:i.code}];});
const uDone=(j,m,u)=>u.k?(j[m][u.key]||j[m][u.it.id]):j[m][u.key];
function renderHeader(){
  const j=job(),items=liveUnits(j,jobItems(j)),done=items.filter(u=>uDone(j,S.mode,u)).length,left=items.length-done;
  $("#jobName").textContent=j.name;
  $$("#jobbar .mode button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.mode===S.mode));
  $("#cnt").innerHTML=done+"<span>/"+items.length+"</span>";
  $("#cntLbl").textContent=S.mode==="out"?"ออกกองแล้ว":"เก็บกลับแล้ว";
  $("#leftLbl").textContent=!items.length?"ยังไม่มีอุปกรณ์":left?"ขาดอีก "+left+" ชิ้น":"ครบแล้ว";
  $("#barFill").style.width=items.length?(done/items.length*100)+"%":"0";
  const rf=$("#ringFg");if(rf){rf.style.strokeDashoffset=String(169.65*(1-(items.length?done/items.length:0)));rf.style.stroke=items.length&&!left?"var(--green)":"var(--blue)";}
  $("#bar").classList.toggle("full",items.length>0&&!left);
  renderDash();
}
function renderDash(){
  const k=$("#kpis");if(!k)return;
  try{
  const j=job(),items=liveItems(j),n=items.length,o=items.filter(i=>itDone(j,"out",i)).length,b=items.filter(i=>itDone(j,"in",i)).length;
  const L=loans(),act=L.filter(l=>l.status==="out"),over=act.filter(isOver),appr=L.filter(l=>l.status==="approved");
  const lent=new Set(act.flatMap(l=>l.items||[])).size,pc=x=>n?(x/n*100)+"%":"0";
  const IC={out:'<path d="M5 12h14M13 6l6 6-6 6"/>',in:'<path d="M19 12H5M11 6l-6 6 6 6"/>',lend:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',late:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};
  const ico=t=>`<i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${IC[t]}</svg></i>`;
  const left=x=>!n?"ยังไม่มีอุปกรณ์ในงานนี้":x===n?"ครบทุกชิ้นแล้ว":"ขาดอีก "+(n-x)+" ชิ้น";
  k.innerHTML=
   `<button type="button" class="kpi out${S.mode==="out"?" on":""}" data-k="out"><span class="kh">${ico("out")}ออกกอง${n&&o===n?"<em>ครบ</em>":""}</span><b>${o}<span>/${n}</span></b><span class="kbar"><i style="width:${pc(o)}"></i></span><small>${left(o)}</small></button>`+
   `<button type="button" class="kpi in${S.mode==="in"?" on":""}" data-k="in"><span class="kh">${ico("in")}เก็บกลับ${n&&b===n?"<em>ครบ</em>":""}</span><b>${b}<span>/${n}</span></b><span class="kbar"><i style="width:${pc(b)}"></i></span><small>${left(b)}</small></button>`+
   `<button type="button" class="kpi lend" data-k="cal"><span class="kh">${ico("lend")}ยืมอยู่</span><b>${act.length}<span> รายการ</span></b><small>${lent} ชิ้นอยู่ข้างนอก${appr.length?" · รอรับ "+appr.length:""}</small></button>`+
   `<button type="button" class="kpi late${over.length?" hot":""}" data-k="cal"><span class="kh">${ico("late")}เลยกำหนด${over.length?"<em>ต้องตาม</em>":""}</span><b>${over.length}<span> รายการ</span></b><small>${over.length?"คืนช้าสุด "+durTxt(Date.now()-Math.min(...over.map(lTo))):"ไม่มีของค้างคืน"}</small></button>`;
  const g={};items.forEach(i=>{const c=i.cat||"อื่น ๆ";(g[c]||=[0,0])[1]++;if(itDone(j,S.mode,i))g[c][0]++;});
  const cs=Object.keys(g).sort((a,b)=>a.localeCompare(b,"th"));
  $("#cats").innerHTML=`<h4>ตามหมวด<span>${S.mode==="out"?"ออกกอง":"เก็บกลับ"}</span></h4>`+(cs.length?cs.map(c=>{const[d,t]=g[c];return `<div class="crow${d===t?" full":""}"><span>${esc(c)}</span><span class="kbar" style="--kc:${d===t?"var(--green)":S.mode==="out"?"var(--blue)":"var(--green)"}"><i style="width:${d/t*100}%"></i></span><em>${d}/${t}</em></div>`;}).join(""):`<div class="none">ยังไม่มีอุปกรณ์</div>`);
  const due=L.filter(l=>(l.status==="out"||l.status==="approved")&&l.to).sort((a,b)=>lTo(a)-lTo(b)).slice(0,5);
  $("#dues").innerHTML=`<h4>กำหนดคืนที่ใกล้ถึง<span>${due.length?due.length+" รายการ":""}</span></h4>`+(due.length?`<div class="agenda">${due.map(agLoan).join("")}</div>`:`<div class="none">ไม่มีรายการยืมค้าง</div>`);
  const nj=$("#navJob");if(nj){const x=S.mode==="out"?o:b;nj.innerHTML=`<small>งานปัจจุบัน</small><b>${esc(j.name)}</b><span class="kbar" style="--kc:${n&&x===n?"var(--green)":"var(--blue)"}"><i style="width:${pc(x)}"></i></span><span class="nr"><span>${S.mode==="out"?"ออกกอง":"เก็บกลับ"}</span><span>${x}/${n}</span></span>`;}
  }catch(e){}
}
document.addEventListener("click",e=>{
  const kp=e.target.closest(".kpi");
  if(kp){const v=kp.dataset.k;if(v==="cal")setTab("cal");else{const mb=document.querySelector('#jobbar .mode button[data-mode="'+v+'"]');if(mb&&S.mode!==v)mb.click();}return;}
  const dl=e.target.closest("#dues [data-loan]");if(dl){loanDetail(loans().find(l=>l.id===dl.dataset.loan));return;}
  if(e.target.closest("#navJob")){setTab("scan");}
});

function renderRecent(){
  $("#recentBox").hidden=!recent.length;
  $("#recent").innerHTML=recent.map(r=>`<div class="rrow"><span class="n">${esc(r.name)}</span><code>${esc(r.code)}</code><time>${tm(r.at)}</time></div>`).join("");
}
function renderList(){
  $$(".chips button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.f===filter));
  $(".chips").hidden=picking;
  $("#pickBtn").textContent=picking?"เสร็จสิ้นการเลือก":"เลือกอุปกรณ์ของงานนี้";
  $("#resetBtn").hidden=picking;
  const j=job(),body=$("#listBody");
  if(!S.items.length){body.innerHTML=`<div class="empty"><p>ยังไม่มีอุปกรณ์ในระบบ</p><button class="btn tape" data-go="gear">เพิ่มอุปกรณ์</button><button class="btn soft sm" id="sample">ลองใช้ด้วยชุดตัวอย่างกองถ่าย</button></div>`;return;}
  let items=picking?S.items:jobItems(j);
  let units=picking?null:unitsOf(items);
  if(!picking){if(filter==="todo")units=units.filter(u=>!uDone(j,S.mode,u)&&liveU(j,u));if(filter==="done")units=units.filter(u=>uDone(j,S.mode,u));items=units;}
  if(!items.length){body.innerHTML=`<div class="empty"><p>${filter==="todo"?"เช็กครบทุกชิ้นแล้ว":"ยังไม่มีชิ้นที่เช็ก"}</p></div>`;return;}
  const g={};items.forEach(x=>{const i=x.it||x;(g[i.cat||"อื่น ๆ"]||=[]).push(x);});
  body.innerHTML=Object.keys(g).sort((a,b)=>a.localeCompare(b,"th")).map(c=>`<div class="sec"><h3><span><i class="swatch" style="background:${catColor(c)}"></i>${esc(c)}</span><span>${g[c].length}</span></h3><div class="items">${g[c].map(i=>{
    if(picking){const on=!j.itemIds||j.itemIds.includes(i.id);return `<button class="item ${on?"done":""}" data-pick="${i.id}" aria-pressed="${on}"><span class="box">${CHECK}</span><span class="t"><b>${esc(i.name)}</b><code>${esc(i.code)}</code></span></button>`;}
    const u=i,it=u.it,d=uDone(j,S.mode,u),dOut=uDone(j,"out",u);
    const pill=(u.k?`<span class="pill blue">ชิ้น ${u.k}/${Math.max(1,+it.qty||1)}</span>`:"")+(badOf(it,u.k)?`<span class="pill miss">ส่งซ่อม</span>`:"")+(S.mode==="in"&&!d&&liveU(j,u)?(dOut?`<span class="pill miss">ยังไม่กลับ</span>`:`<span class="pill">ไม่ได้ออกกอง</span>`):"");
    return `<button class="item ${d?"done":""}${liveU(j,u)?"":" broke"}" data-tog="${esc(u.key)}" aria-pressed="${!!d}"><span class="box">${CHECK}</span><span class="t"><b>${esc(it.name)}</b><code>${esc(u.code)}${d?" · "+tm(d):""}</code></span>${pill}</button>`;
  }).join("")}</div></div>`).join("");
}
function renderGear(){renderKits();
  $("#catList").innerHTML=cats().map(c=>`<option value="${esc(c)}">`).join("");
  $("#gCount").textContent=S.items.length||"";
  const q=$("#gSearch").value.trim().toLowerCase();
  const items=S.items.filter(i=>!q||i.name.toLowerCase().includes(q)||i.code.toLowerCase().includes(q));
  $("#gearBody").innerHTML=items.length?`<div class="items">${items.map(i=>`<div class="grow" role="button" tabindex="0" data-it="${esc(i.id)}"><div class="t"><b>${esc(i.name)}</b><code>${esc(i.code)}</code>${(+i.qty>1)?` <span class="pill" style="color:var(--blue)">มี ${+i.qty} ชิ้น</span>`:""}${badN(i)?` <span class="pill miss">ส่งซ่อม${(+i.qty>1)?" "+badN(i):""}</span>`:""} <span class="pill"><i class="swatch" style="background:${catColor(i.cat||"อื่น ๆ")}"></i>${esc(i.cat||"อื่น ๆ")}</span></div>
<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></div>`).join("")}</div>`
    :`<div class="empty"><p>${q?"ไม่พบอุปกรณ์ที่ค้นหา":"ยังไม่มีอุปกรณ์ เพิ่มชิ้นแรกด้านบน"}</p></div>`;
}
function qrData(text){const d=document.createElement("div");new QRCode(d,{text,width:256,height:256,correctLevel:QRCode.CorrectLevel.M});const c=d.querySelector("canvas");return c?c.toDataURL("image/png"):(d.querySelector("img")||{}).src;}
let lType="qr";
function barSvg(code){
  const s=document.createElementNS("http://www.w3.org/2000/svg","svg");
  try{JsBarcode(s,code,{format:"CODE128",displayValue:false,margin:0,height:50,width:2,background:"#ffffff",lineColor:"#000000"});}catch(e){return "";}
  s.setAttribute("class","b");s.setAttribute("preserveAspectRatio","none");
  const w=s.getAttribute("width"),h=s.getAttribute("height");s.setAttribute("viewBox","0 0 "+parseFloat(w)+" "+parseFloat(h));
  s.removeAttribute("width");s.removeAttribute("height");s.removeAttribute("style");
  return s.outerHTML;
}
function labelHtml(i){
  const c=i.cat||"อื่น ๆ";
  const mark=lType==="qr"?`<img alt="QR ${esc(i.code)}" src="${qrData(i.code)}">`:barSvg(i.code);
  return `<div class="lab"><div class="hd"><span>${esc(c)}</span><i style="background:${catColor(c)}"></i></div><div class="bd">${mark}<b>${esc(i.name)}</b><small>${esc(i.code)}</small></div></div>`;
}
function labAll(){const c=$("#lCat").value,out=[];S.items.filter(i=>!c||(i.cat||"อื่น ๆ")===c).forEach(i=>{const q=Math.max(1,+i.qty||1);if(q>1)for(let k=1;k<=q;k++)out.push(Object.assign({},i,{id:i.id+"#"+k,baseId:i.id,baseCode:i.code,code:unitCode(i.code,k),unit:k,of:q}));else out.push(Object.assign({},i,{baseId:i.id,baseCode:i.code,code:unitCode(i.code,1),unit:1,of:1}));});return out;}
/* ป้ายที่พิมพ์แล้ว: รหัส -> ชื่อตอนพิมพ์ (แก้ชื่อหรือรหัส = ต้องพิมพ์ใหม่) */
let PRN={},prnView="new",prnMiss=false;try{PRN=JSON.parse(localStorage.getItem("gc_prints")||"{}")||{};}catch(e){}
const prnSave=()=>{try{localStorage.setItem("gc_prints",JSON.stringify(PRN));}catch(e){}};
const isPrn=i=>PRN[i.code]!=null&&PRN[i.code]===i.name;
function labItems(){const a=labAll();return prnView==="new"?a.filter(i=>!isPrn(i)):a;}
async function loadPrints(){if(!sb||ROLE==="none")return;try{const{data,error}=await sb.from("label_prints").select("code,name");if(error)throw error;prnMiss=false;const m={};(data||[]).forEach(r=>m[r.code]=r.name);if(same(m,PRN))return;PRN=m;prnSave();if(tab==="labels")renderLabels();}catch(e){prnMiss=true;}}
async function markPrn(list,on){
  if(!list.length)return;list.forEach(i=>{if(on)PRN[i.code]=i.name;else delete PRN[i.code];});prnSave();renderLabels();
  if(!sb||prnMiss)return;
  try{const{error}=on?await sb.from("label_prints").upsert(list.map(i=>({code:i.code,name:i.name,at:Date.now()}))):await sb.from("label_prints").delete().in("code",list.map(i=>i.code));if(error)throw error;}catch(e){toast("จำไว้ในเครื่องนี้แล้ว แต่ยังไม่ได้ซิงก์");}
}
function renderLabels(){
  const sel=$("#lCat"),cur=sel.value;
  sel.innerHTML=`<option value="">ทุกหมวด</option>`+cats().map(c=>`<option ${c===cur?"selected":""}>${esc(c)}</option>`).join("");
  $$("#lType button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.lt===lType));
  $$("#lTarget button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.tg===lTarget));
  const st=ST();$$("#lStyle button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.st===st.lblStyle));
  $("#formalOpts").hidden=!["formal","unique","bold"].includes(st.lblStyle);$("#oCat").checked=st.showCat;$("#oFoot").checked=st.showFoot;
  sizeUi();paintSum();const z=getSz();const asImg=z.niim||["formal","unique","bold"].includes(st.lblStyle);
  const fz=formalSize(z),ar=asImg?(z.niim?z.wMM/z.hMM:fz.wMM/fz.hMM):1;
  const all=labAll(),items=labItems(),w=$("#labels"),nNew=all.filter(i=>!isPrn(i)).length;
  $("#prnSeg").innerHTML=`<button type="button" data-pv="new" aria-pressed="${prnView==="new"}">ยังไม่พิมพ์ ${nNew}</button><button type="button" data-pv="all" aria-pressed="${prnView==="all"}">ทั้งหมด ${all.length}</button>`;
  $("#prnAll").hidden=!nNew;$("#prnAll").textContent="ทำเครื่องหมายว่าพิมพ์แล้วทั้ง "+nNew+" ป้าย";
  w.className="labs"+(asImg?" nm"+(ar>2.2?" strip":""):(lType==="bar"?" bc":""));
  ["labDl","labImg","labEach"].forEach(id=>$("#"+id).disabled=!items.length);
  if(!items.length){prevTok++;w.innerHTML=`<div class="empty" style="grid-column:1/-1"><p>${all.length?"พิมพ์ครบทุกป้ายแล้ว ของที่เพิ่มใหม่จะขึ้นตรงนี้":"ยังไม่มีอุปกรณ์ให้ทำป้าย"}</p>${all.length?`<button class="btn soft sm" data-pv="all">ดูทั้งหมด</button>`:""}</div>`;return;}
  const cell=(i,h)=>`<div class="labcell${isPrn(i)?" prn":""}">${h}<button type="button" class="prnb" data-prn="${i.id}" aria-pressed="${isPrn(i)}">${isPrn(i)?"✓ พิมพ์แล้ว":"ยังไม่พิมพ์"}</button></div>`;
  if(lType==="qr"?!window.QRCode:!window.JsBarcode){w.innerHTML=`<div class="empty" style="grid-column:1/-1"><p>โหลดตัวสร้างป้ายไม่สำเร็จ ลองเปิดหน้านี้ใหม่</p></div>`;return;}
  if(asImg){
    const tok=++prevTok;
    w.innerHTML=items.map(i=>cell(i,`<button class="labbtn" data-lid="${i.id}" aria-label="บันทึกรูปป้าย ${esc(i.name)}"><img class="nimg" alt="ป้าย ${esc(i.code)}" style="aspect-ratio:${ar}"></button>`)).join("");
    (async()=>{for(const i of items){if(tok!==prevTok)return;try{const b=await labelPng(i,lType,z);if(tok!==prevTok)return;const im=w.querySelector(`[data-lid="${i.id}"] img`);if(im){im.onload=()=>URL.revokeObjectURL(im.src);im.src=URL.createObjectURL(b);}}catch(e){if(tok!==prevTok)return;const button=w.querySelector(`[data-lid="${i.id}"]`);if(button){button.textContent=i.name+": "+(e.message||"สร้างป้ายไม่สำเร็จ");button.classList.add("label-error");}}}})();
    return;
  }
  w.innerHTML=items.map(i=>cell(i,`<button class="labbtn" data-lid="${i.id}" aria-label="บันทึกรูปป้าย ${esc(i.name)}">${labelHtml(i)}</button>`)).join("");
}
let prevTok=0;
$$("#lType button").forEach(b=>b.onclick=()=>{lType=b.dataset.lt;renderLabels();});
function render(){applyBrand();renderHeader();renderRecent();updateAlerts();if(tab==="list")renderList();if(tab==="gear")renderGear();if(tab==="labels")renderLabels();if(tab==="cal")renderCal();renderJobTeam();if(tab==="crew")renderCrew();const mg=$("#mtGear");if(mg)mg.textContent=S.items.length+" รายการ";}
function movePill(t){const pl=$("nav.tabs .pill"),b=$(`nav.tabs button[data-tab="${t}"]`);if(!pl||!b||!b.offsetParent){if(pl)pl.style.opacity=0;return;}pl.style.opacity=1;const top=matchMedia("(min-width:1000px)").matches;pl.style.setProperty("--pw",b.offsetWidth+"px");pl.style.transform=top?`translateX(${b.offsetLeft}px)`:`translateY(${b.offsetTop}px)`;}
addEventListener("resize",()=>movePill(tab));
function setTab(t){
  tab=t;["scan","list","gear","labels","cal","crew","settings","menu"].forEach(x=>$("#tab-"+x).hidden=x!==t);
  const nt=(t==="gear"||t==="labels"||t==="settings")&&matchMedia("(max-width:999px)").matches?"menu":t;
  movePill(nt);$$("nav.tabs button").forEach(b=>b.dataset.tab===nt?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
  $("#jobbar").hidden=t==="settings"||t==="menu"||t==="gear"||t==="labels"||t==="cal"||t==="crew"||t==="borrow";
  if(t!=="scan"&&liveOn)stopLive();
  if(t!=="list")picking=false;
  render();window.scrollTo(0,0);
  if(t==="labels"&&ready)loadPrints();
  if(t==="crew"&&ready)loadCrew();
}

/* ---------- jobs sheet ---------- */
$("#jobBtn").onclick=()=>{
  const list=S.jobs.map(j=>{const it=liveItems(j);return `<button data-j="${j.id}" aria-current="${j.id===S.activeJob}"><span>${esc(j.name)}${j.day?`<small style="display:block">${tSpan(jFrom(j),jTo(j))}</small>`:""}</span><small>ออก ${it.filter(i=>itDone(j,"out",i)).length} · กลับ ${it.filter(i=>itDone(j,"in",i)).length}/${it.length}</small></button>`;}).join("");
  sheet({html:`<h3>งานทั้งหมด</h3><div class="joblist">${list}</div>
    <div class="gh">งานใหม่</div>
    <input type="text" id="newJob" placeholder="ชื่องาน เช่น MV วันที่ 21" aria-label="ชื่องานใหม่">
    <div class="form dates"><label><span>วันเริ่ม</span><input type="date" id="newDay"></label><label><span>วันจบ (ถ้ามี)</span><input type="date" id="newDayEnd"></label></div>
    <div class="form timesrow"><label><span>Call time</span><input type="time" id="newCall" value="06:00" step="900"></label><label><span>Wrap</span><input type="time" id="newWrap" value="20:00" step="900"></label></div>
    <button class="btn tape" id="mkJob">สร้างงาน</button>
    <div class="acts"><button class="btn soft sm" id="renJob">แก้ชื่อและวันงานนี้</button><button class="btn danger sm admin-only" id="delJob">ลบงานนี้</button></div>`,
  bind:(el,close)=>{
    el.querySelectorAll("[data-j]").forEach(b=>b.onclick=()=>{S.activeJob=b.dataset.j;save();render();close();});
    const mk=()=>{const v=el.querySelector("#newJob").value.trim();if(!v)return;const j={id:uid(),name:v,created:Date.now(),itemIds:null,out:{},in:{},day:el.querySelector("#newDay").value||"",dayEnd:el.querySelector("#newDayEnd").value||"",callT:el.querySelector("#newCall").value||"",wrapT:el.querySelector("#newWrap").value||""};S.jobs.unshift(j);S.activeJob=j.id;S.mode="out";save();render();close();toast("สร้างงาน "+v);};
    el.querySelector("#mkJob").onclick=mk;el.querySelector("#newJob").onkeydown=e=>{if(e.key==="Enter")mk();};
    el.querySelector("#renJob").onclick=()=>{close();const J=job();sheet({html:`<h3>แก้งาน</h3><input type="text" id="rn" value="${esc(J.name)}" aria-label="ชื่องาน"><div class="form dates"><label><span>วันเริ่ม</span><input type="date" id="rd" value="${esc(J.day||"")}"></label><label><span>วันจบ</span><input type="date" id="rde" value="${esc(J.dayEnd||"")}"></label></div><div class="form timesrow"><label><span>Call time</span><input type="time" id="rc" value="${esc(J.callT||"06:00")}" step="900"></label><label><span>Wrap</span><input type="time" id="rw" value="${esc(J.wrapT||"20:00")}" step="900"></label></div><div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
      bind:(e2,c2)=>{const go=()=>{const JJ=S.jobs.find(x=>x.id===J.id)||J;const v=e2.querySelector("#rn").value.trim();if(v)JJ.name=v;JJ.day=e2.querySelector("#rd").value||"";JJ.dayEnd=e2.querySelector("#rde").value||"";JJ.callT=e2.querySelector("#rc").value||"";JJ.wrapT=e2.querySelector("#rw").value||"";save();render();c2();};e2.querySelector('[data-v="1"]').onclick=go;e2.querySelector('[data-v="0"]').onclick=()=>c2();e2.querySelector("#rn").onkeydown=e=>{if(e.key==="Enter")go();};}});};
    el.querySelector("#delJob").onclick=async()=>{close();if(S.jobs.length===1){toast("ต้องมีอย่างน้อย 1 งาน");return;}
      if(await confirmSheet("ลบงาน "+job().name+"?","ประวัติการเช็กของงานนี้จะหายไป อุปกรณ์ยังอยู่ครบ","ลบงาน",true)){S.jobs=S.jobs.filter(j=>j.id!==S.activeJob);S.activeJob=S.jobs[0].id;save();render();}};
  }});
};

/* ---------- events ---------- */
$$("nav.tabs button").forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
$$("#jobbar .mode button").forEach(b=>b.onclick=()=>{S.mode=b.dataset.mode;save();render();});
$$(".chips button").forEach(b=>b.onclick=()=>{filter=b.dataset.f;renderList();});
$("#listBody").addEventListener("click",async e=>{
  if(e.target.id==="sample"){loadSample();return;}
  const go=e.target.closest("[data-go]");if(go){setTab(go.dataset.go);return;}
  const j=job(),tg=e.target.closest("[data-tog]");
  if(tg){const key=tg.dataset.tog,[id,ks]=key.split("#");let IT=S.items.find(x=>x.id===id);const bd=badOf(IT,+ks||0);
    if(S.mode==="out"&&bd&&!uDone(j,"out",{it:IT,k:+ks||0,key})&&!await confirmSheet(IT.name+" ส่งซ่อมอยู่",(ks?unitCode(IT.code,+ks):IT.code)+(bd.n?" · "+bd.n:""),"เอาออกกองอยู่ดี",true))return;
    IT=S.items.find(x=>x.id===id);const J0=S.jobs.find(x=>x.id===j.id);if(!IT||!J0)return;return togUnit(J0,key,id,ks,IT);}
  listPick(e,j);
});
function togUnit(j,key,id,ks,IT){{const M=j[S.mode],q=Math.max(1,+IT.qty||1);
    if(ks){if(M[key]||M[id]){if(M[id]&&!M[key]){const t=M[id];for(let k=1;k<=q;k++)M[id+"#"+k]=M[id+"#"+k]||t;}delete M[key];delete M[id];}else{M[key]=Date.now();if(IT&&unitsDone(j,S.mode,IT)>=q)M[id]=Date.now();}}
    else{if(M[id])delete M[id];else M[id]=Date.now();}save();renderHeader();renderList();return;}}
function listPick(e,j){
  const pk=e.target.closest("[data-pick]");
  if(pk){const id=pk.dataset.pick;if(!j.itemIds)j.itemIds=S.items.map(i=>i.id);j.itemIds=j.itemIds.includes(id)?j.itemIds.filter(x=>x!==id):j.itemIds.concat(id);if(j.itemIds.length===S.items.length)j.itemIds=null;save();renderHeader();renderList();}
}
$("#pickBtn").onclick=()=>{picking=!picking;renderList();};
$("#resetBtn").onclick=async()=>{if(await confirmSheet("ล้างการเช็ก"+(S.mode==="out"?"ออกกอง":"เก็บกลับ")+"?","ของงาน "+job().name+" ทั้งหมด","ล้างการเช็ก",true)){job()[S.mode]={};save();render();}};

document.addEventListener("input",e=>{if(e.target.id==="gName"){const gc=$("#gCat");if(gc&&(!gc.value||gc.dataset.auto==="1")){const g=guessCat(e.target.value);gc.value=g;gc.dataset.auto=g?"1":"";gc.classList.toggle("auto",!!g);}}
  if(e.target.id==="gCat"){e.target.dataset.auto="";e.target.classList.remove("auto");}
  if(e.target.id==="gCat"||e.target.id==="gName"){const g=$("#gCode");if(g)g.placeholder="รหัสอัตโนมัติ: "+nextCode($("#gCat").value.trim()||"อื่น ๆ");}});
function addItem(name,cat,code,qty){code=norm(code)||nextCode(cat);if(byCode(code)){toast("รหัส "+code+" ถูกใช้แล้ว");return false;}const it={id:uid(),name:name.trim(),cat:(cat||"").trim()||guessCat(name)||"อื่น ๆ",code};const q=Math.min(999,Math.max(1,parseInt(qty)||1));if(q>1)it.qty=q;S.items.push(it);return true;}
$("#gAdd").onclick=()=>{const n=$("#gName").value.trim();if(!n){$("#gName").focus();return;}
  if(addItem(n,$("#gCat").value,$("#gCode").value,$("#gQty").value)){save();toast("เพิ่ม "+n);$("#gName").value="";$("#gCode").value="";$("#gQty").value="";$("#gName").focus();renderGear();renderHeader();}};
$("#bulkAdd").onclick=()=>{let a=0;$("#bulk").value.split(/\n/).forEach(l=>{const[n,c,q]=l.split(",").map(s=>(s||"").trim());if(!n)return;const k=Math.min(Math.max(parseInt(q)||1,1),50);for(let x=1;x<=k;x++)if(addItem(k>1?n+" #"+x:n,c,""))a++;});
  if(a){save();$("#bulk").value="";toast("เพิ่ม "+a+" ชิ้น");renderGear();renderHeader();}};
$("#gSearch").oninput=renderGear;
function gAddOpen(on){const b=$("#gAddBox");b.classList.toggle("open",on);$("#gNew").setAttribute("aria-expanded",String(on));$("#gNew").classList.toggle("x",on);if(on)$("#gName").focus();}
$("#gNew").onclick=()=>{gAddOpen(matchMedia("(min-width:1000px)").matches?true:!$("#gAddBox").classList.contains("open"));};
/* ---------- รายละเอียด + ประวัติรายชิ้น ---------- */
function gearHist(it){
  const q=Math.max(1,+it.qty||1),ev=[],units=(m)=>{if(q===1)return m[it.id]?[[1,m[it.id]]]:[];const o=[];for(let k=1;k<=q;k++){const t=m[it.id+"#"+k]||m[it.id];if(t)o.push([k,t]);}return o;};
  S.jobs.forEach(j=>{const o=new Map(units(j.out||{})),n=new Map(units(j.in||{}));if(!o.size&&!n.size)return;const ks=[...new Set([...o.keys(),...n.keys()])].sort((a,b)=>a-b);
    ev.push({c:"job",at:Math.max(0,...o.values())||Math.max(...n.values()),ks,t:j.name,sub:f=>{const L=f?ks.filter(k=>k===f):ks,ot=L.map(k=>o.get(k)).filter(Boolean),nt=L.map(k=>n.get(k)).filter(Boolean),ms=L.filter(k=>o.has(k)&&!n.has(k)).length;return (ot.length?"ออก "+fDT(Math.min(...ot)):"")+(nt.length?(ot.length?" · ":"")+"กลับ "+fDT(Math.max(...nt)):"")+(ms?" · ยังไม่กลับ"+(q>1&&!f?" "+ms+" ชิ้น":""):"");},warn:f=>(f?ks.filter(k=>k===f):ks).some(k=>o.has(k)&&!n.has(k))});});
  loans().forEach(l=>{if(!(l.items||[]).includes(it.id)||!["out","returned"].includes(l.status))return;const n=+((l.qty||{})[it.id])||1;ev.push({c:"loan",at:l.outAt||lFrom(l),ks:null,t:"ยืม: "+l.name+(n>1?" ×"+n:""),sub:()=>(l.outAt?"รับ "+fDT(l.outAt):fD(l.from))+(l.status==="returned"?(l.returnedAt?" · คืน "+fDT(l.returnedAt):" · คืนแล้ว"):" · ยังไม่คืน"),warn:()=>l.status==="out"});});
  const R0=it.repair||{};(Array.isArray(R0.log)?R0.log:[]).forEach(r=>ev.push({c:"fix",at:r.at||r.end,ks:[+r.k],t:"ซ่อม"+(r.n?": "+r.n:""),sub:()=>(r.at?fD(dstr(new Date(r.at)))+" → ":"")+"เสร็จ "+fD(dstr(new Date(r.end))),warn:()=>false}));
  for(let k=1;k<=q;k++){const r=R0[k];if(r)ev.push({c:"fix",at:r.at||0,ks:[k],t:"ส่งซ่อม"+(r.n?": "+r.n:""),sub:()=>"ตั้งแต่ "+fD(dstr(new Date(r.at||Date.now())))+" · ยังไม่เสร็จ",warn:()=>true});}
  return ev.sort((a,b)=>b.at-a.at);
}
function gearSheet(id){
  const it=S.items.find(i=>i.id===id);if(!it)return;const q=Math.max(1,+it.qty||1),ev=gearHist(it),adm=ROLE==="admin";let f=0;
  const IC={job:'<path d="M4 8h12v10H4zM16 11l4-2v8l-4-2"/>',loan:'<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"/>',fix:'<path d="M20.5 7.2a5 5 0 0 1-6.700 6.100L7.200 19.900a2.200 2.200 0 0 1-3.100-3.100l6.600-6.600a5 5 0 0 1 6.100-6.700l-3 3 .6 2.900 2.900.6z"/>'};
  sheet({html:`<h3>${esc(it.name)}</h3><p class="gs-c"><code>${esc(it.code)}</code> · ${esc(it.cat||"อื่น ๆ")}${q>1?" · มี "+q+" ชิ้น":""}${badN(it)?` · <em>ส่งซ่อม ${badN(it)}</em>`:""}</p>
    ${adm?`<div class="gs-a"><button type="button" data-a="fix">สถานะซ่อม</button><button type="button" data-a="edit">แก้ไข</button><button type="button" class="d" data-a="del">ลบ</button></div>`:""}
    <div class="gs-k"></div>${q>1?`<div class="chips gs-f"><button type="button" data-u="0">ทุกชิ้น</button>${Array.from({length:q},(_,x)=>`<button type="button" data-u="${x+1}">${esc(unitCode("",x+1).replace(/^-?/,"-"))}</button>`).join("")}</div>`:""}
    <div class="gs-h"></div><div class="acts"><button class="btn soft" data-v="0">ปิด</button></div>`,
  bind:(el,close)=>{
    const draw=()=>{const L=ev.filter(e=>!f||!e.ks||e.ks.includes(f)),n=c=>L.filter(e=>e.c===c).length;
      el.querySelector(".gs-k").innerHTML=[["ออกกอง",n("job")],["ยืม",n("loan")],["ซ่อม",n("fix")]].map(([a,b])=>`<div><b>${b}</b><small>${a}</small></div>`).join("");
      el.querySelectorAll("[data-u]").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.u===f)));
      el.querySelector(".gs-h").innerHTML=L.length?L.slice(0,60).map(e=>`<div class="gh-r ${e.c}${e.warn(f)?" w":""}"><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[e.c]}</svg></i><span class="t"><b>${esc(e.t)}</b><small>${esc(e.sub(f))}</small>${q>1?`<small class="u">${e.ks?(e.ks.length===q?"ครบทุกชิ้น":"ชิ้น "+e.ks.map(k=>"-"+String(k).padStart(2,"0")).join(" ")):"ไม่ได้ระบุชิ้น"}</small>`:""}</span></div>`).join(""):`<p class="note" style="text-align:center;padding:18px 0">ยังไม่มีประวัติ</p>`;};
    draw();el.addEventListener("click",e=>{const u=e.target.closest("[data-u]");if(u){f=+u.dataset.u;draw();return;}
      const a=e.target.closest("[data-a]");if(a){close();if(a.dataset.a==="fix")repairSheet(id,f||0);else gearAct(a.dataset.a,id);}});
    el.querySelector('[data-v="0"]').onclick=()=>close();
  }});
}
$("#gearBody").addEventListener("click",e=>{const r=e.target.closest("[data-it]");if(r)gearSheet(r.dataset.it);});
$("#gearBody").addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-it]")){e.preventDefault();gearSheet(e.target.dataset.it);}});
async function gearAct(act,id){
  if(ROLE!=="admin")return;
  if(act==="del"){const it=S.items.find(i=>i.id===id);if(!it)return;
    if(!await confirmSheet("ลบ "+it.name+"?","ป้าย "+it.code+" จะสแกนไม่เจออีก","ลบอุปกรณ์",true))return;
    S.items=S.items.filter(i=>i.id!==it.id);S.jobs.forEach(j=>{if(j.itemIds)j.itemIds=j.itemIds.filter(x=>x!==it.id);delete j.out[it.id];delete j.in[it.id];});save();render();}
  if(act==="edit"){const it=S.items.find(i=>i.id===id);if(!it)return;
    sheet({html:`<h3>แก้อุปกรณ์</h3><input type="text" id="eN" value="${esc(it.name)}" aria-label="ชื่อ"><input type="text" id="eC" value="${esc(it.cat)}" list="catList" aria-label="หมวด"><input type="text" id="eK" value="${esc(it.code)}" aria-label="รหัส" style="font-family:var(--f-code)"><label class="f">จำนวนที่มี (ใช้ป้ายเดียวกัน)<input type="number" id="eQ" min="1" max="999" value="${Math.max(1,+it.qty||1)}" inputmode="numeric"></label><p class="note">เปลี่ยนรหัสแล้วต้องพิมพ์ป้ายใหม่</p><div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
      bind:(el,close)=>{const ec=el.querySelector("#eC"),en=el.querySelector("#eN");
        const fill=()=>{if(ec.value&&ec.value!=="อื่น ๆ"&&ec.dataset.auto!=="1")return;const g=guessCat(en.value,it.id);if(g){ec.value=g;ec.dataset.auto="1";ec.classList.add("auto");}};fill();
        en.addEventListener("input",fill);ec.addEventListener("input",()=>{ec.dataset.auto="";ec.classList.remove("auto");});
        el.querySelector('[data-v="0"]').onclick=()=>close();el.querySelector('[data-v="1"]').onclick=()=>{
        const k=norm(el.querySelector("#eK").value);if(!k)return;if(k!==norm(it.code)&&byCode(k)){toast("รหัส "+k+" ถูกใช้แล้ว");return;}
        const IT=S.items.find(x=>x.id===it.id)||it;IT.name=el.querySelector("#eN").value.trim()||IT.name;IT.cat=el.querySelector("#eC").value.trim()||"อื่น ๆ";IT.code=k;const q=Math.min(999,Math.max(1,parseInt(el.querySelector("#eQ").value)||1));if(q>1)IT.qty=q;else delete IT.qty;if(IT.repair){Object.keys(IT.repair).forEach(k=>{if(+k>q)delete IT.repair[k];});if(!Object.keys(IT.repair).length)delete IT.repair;}save();render();close();return;it.cat=el.querySelector("#eC").value.trim()||"อื่น ๆ";it.code=k;save();render();close();};}});}
}

/* ---------- files ---------- */
const MIME={png:"image/png",pdf:"application/pdf",zip:"application/zip",json:"application/json",html:"text/html"};
const isMobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
function toBlob(filename,data){return data instanceof Blob?data:new Blob([data],{type:MIME[filename.split(".").pop()]||"application/octet-stream"});}
function anchorSave(filename,blob){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},4000);}
async function saveFiles(list){
  const files=list.map(([n,d])=>new File([toBlob(n,d)],n,{type:toBlob(n,d).type}));
  if(isMobile&&navigator.canShare&&navigator.canShare({files})){
    try{await navigator.share({files});return "ok";}catch(e){if(e&&e.name==="AbortError")return "declined";}
  }
  for(let k=0;k<files.length;k++){anchorSave(files[k].name,files[k]);if(files.length>1)await new Promise(r=>setTimeout(r,350));}
  return "ok";
}
const saveFile=(filename,data)=>saveFiles([[filename,data]]);
$("#exportBtn").onclick=()=>saveFile("gear-checklist-"+new Date().toISOString().slice(0,10)+".json",JSON.stringify(S,null,1));
$("#importIn").addEventListener("change",async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
  try{const d=JSON.parse(await f.text());if(!d.items||!d.jobs||!d.jobs.length)throw 0;
    if(!await confirmSheet("นำเข้า "+d.items.length+" ชิ้น "+d.jobs.length+" งาน?","ข้อมูลปัจจุบันจะถูกแทนที่ทั้งหมด","นำเข้าและแทนที่",true))return;
    const keep={activeJob:S.activeJob,mode:S.mode,loans:S.loans,settings:S.settings};S=Object.assign({},d);if(!Array.isArray(S.loans))S.loans=keep.loans;if(!S.settings)S.settings=keep.settings;if(!S.jobs.find(j=>j.id===S.activeJob))S.activeJob=S.jobs[0].id;if(S.mode!=="out"&&S.mode!=="in")S.mode="out";save();render();toast("นำเข้าแล้ว กำลังอัปโหลดขึ้นเซิร์ฟเวอร์");}catch(err){toast("ไฟล์นี้ไม่ใช่ไฟล์สำรองของระบบนี้");}});
$("#lCat").onchange=renderLabels;

/* ---------- label → PNG ---------- */
let fontsReady=null;
function loadFonts(){
  if(!fontsReady)fontsReady=Promise.all(['700 40px "Chakra Petch"','700 40px "JetBrains Mono"'].map(f=>document.fonts?document.fonts.load(f,"กขAB01"):0)).catch(()=>{});
  return fontsReady;
}
function wrapLines(ctx,text,maxW,maxLines){
  const out=[];let line="";
  const parts=String(text).match(/\S+\s*|\s+/g)||[];
  const pushChars=w=>{for(const ch of w){if(ctx.measureText(line+ch).width>maxW&&line){out.push(line);line="";}line+=ch;}};
  for(const w of parts){
    if(ctx.measureText(line+w).width<=maxW){line+=w;continue;}
    if(line.trim()){out.push(line.trimEnd());line="";}
    if(ctx.measureText(w).width>maxW)pushChars(w);else line=w;
  }
  if(line.trim())out.push(line.trimEnd());
  if(out.length>maxLines){const keep=out.slice(0,maxLines);let l=keep[maxLines-1];while(l&&ctx.measureText(l+"…").width>maxW)l=l.slice(0,-1);keep[maxLines-1]=l+"…";return keep;}
  return out;
}
function rrect(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
let lTarget="print",nOrient="";
function orient(z){const big=Math.max(z.wMM,z.hMM),sm=Math.min(z.wMM,z.hMM);if(nOrient==="land"){z.wMM=big;z.hMM=sm;}else if(nOrient==="port"){z.wMM=sm;z.hMM=big;}return z;}
function naturalOrient(){const v=$("#nSize").value;if(v==="custom"){nOrient="";return;}const[a,b]=v.split("x").map(Number);nOrient=a>=b?"land":"port";}
const NIIM_DPMM=m=>m==="BP"?300/25.4:8;
const NIIM={
  BP:[["40x20","40 × 20 มม."],["50x80","50 × 80 มม."],["50x70","50 × 70 มม."],["50x50","50 × 50 มม."],["50x40","50 × 40 มม."],["40x60","40 × 60 มม."],["40x40","40 × 40 มม."],["50x30","50 × 30 มม."],["40x30","40 × 30 มม."],["50x20","50 × 20 มม."],["30x20","30 × 20 มม."],["40x15","40 × 15 มม."],["30x15","30 × 15 มม."],["25x15","25 × 15 มม."]],
  B:[["50x30","50 × 30 มม."],["50x80","50 × 80 มม."],["50x70","50 × 70 มม."],["50x50","50 × 50 มม."],["50x40","50 × 40 มม."],["40x60","40 × 60 มม."],["40x40","40 × 40 มม."],["40x30","40 × 30 มม."],["50x20","50 × 20 มม."],["40x20","40 × 20 มม."],["30x20","30 × 20 มม."],["40x15","40 × 15 มม."],["30x15","30 × 15 มม."],["25x15","25 × 15 มม."]],
  D:[["40x12","12 × 40 มม."],["30x12","12 × 30 มม."],["22x12","12 × 22 มม."],["40x14","14 × 40 มม."],["30x14","14 × 30 มม."],["50x15","15 × 50 มม."],["30x15","15 × 30 มม."]]
};
function fillNiimSizes(){
  const m=$("#nModel").value,cur=$("#nSize").value;
  $("#nSize").innerHTML=NIIM[m].map(([v,t])=>`<option value="${v}">${t}</option>`).join("")+`<option value="custom">กำหนดขนาดเอง (ซม.)</option>`;
  if([...$("#nSize").options].some(o=>o.value===cur))$("#nSize").value=cur;
}
function getSz(){
  if(lTarget==="niim"){
    const m=$("#nModel").value,v=$("#nSize").value;
    if(v==="custom"){
      let w=parseFloat($("#cW").value),h=parseFloat($("#cH").value);
      w=isFinite(w)?Math.min(Math.max(w,1),15):4;h=isFinite(h)&&h>0?Math.min(Math.max(h,.8),15):(m==="D"?1.2:3);
      return orient({wMM:Math.round(w*10),hMM:Math.round(h*10),niim:m});
    }
    const [a,b]=v.split("x").map(Number);return orient({wMM:a,hMM:b,niim:m});
  }
  const v=$("#lSize").value;
  if(v==="custom"){
    let w=parseFloat($("#cW").value),h=parseFloat($("#cH").value);
    w=isFinite(w)?Math.min(Math.max(w,1.5),19):5;
    h=isFinite(h)&&h>0?Math.min(Math.max(h,1),27):null;
    return{wMM:w*10,hMM:h?h*10:null};
  }
  const b=+v;return{wMM:lType==="bar"?Math.round(b*1.5):b,hMM:null};
}
function sizeUi(){
  const ni=lTarget==="niim";
  $("#niimBox").hidden=!ni;$("#lSize").hidden=ni;$("#labDl").hidden=ni;
  if(ni&&!$("#nSize").options.length)fillNiimSizes();
  const cu=ni?$("#nSize").value==="custom":$("#lSize").value==="custom";$("#custBox").hidden=!cu;
  $("#cH").placeholder=ni?"เช่น 3":"อัตโนมัติ";
  const z=getSz();
  if(ni){
    const dp=NIIM_DPMM(z.niim);$$("#nOrient button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.o===(z.wMM>=z.hMM?"land":"port")));$("#nOrient").hidden=z.wMM===z.hMM;
    const warn=z.niim!=="D"&&Math.min(z.wMM,z.hMM)>50?" — กว้างเกิน 5 ซม. เครื่องพิมพ์ไม่ครบ":z.niim==="D"&&Math.min(z.wMM,z.hMM)>15?" — สูงเกิน 1.5 ซม. เครื่องพิมพ์ไม่ครบ":"";
    $("#sizeNote").textContent="รูปขนาด "+z.wMM+" × "+z.hMM+" มม. ที่ "+(z.niim==="BP"?300:203)+" dpi ("+Math.round(z.wMM*dp)+" × "+Math.round(z.hMM*dp)+" px) ขาวดำล้วน"+warn;
    $("#labHelp").textContent="ในแอป NIIMBOT: สร้างป้ายขนาดเดียวกับม้วน → เพิ่ม รูปภาพ → เลือกรูปที่บันทึก → ปรับให้รูปพอดีขอบป้ายพอดี ห้ามล้นขอบ (บาร์โค้ดที่ขาดหายจะสแกนไม่ติด) ปิดตัวเลือกปรับภาพ/dither ถ้ามี · ถ้าสแกนด้วยการถ่ายรูปมือถือ แนะนำป้าย QR";
  }else{
    $("#sizeNote").textContent="ขนาดป้าย: กว้าง "+(z.wMM/10).toFixed(1)+" ซม. × สูง "+(z.hMM?(z.hMM/10).toFixed(1)+" ซม.":"อัตโนมัติตามเนื้อหา");
    $("#labHelp").textContent="แตะที่ป้ายด้านล่างเพื่อบันทึกเฉพาะป้ายนั้น รูปทุกแบบเป็น PNG 300 dpi ตามขนาดที่เลือก สั่งพิมพ์ที่สเกล 100% จะได้ขนาดจริง";
  }
}
let sizeT;const sizeChanged=()=>{sizeUi();if(lTarget==="niim"||["formal","unique","bold"].includes(ST().lblStyle)){clearTimeout(sizeT);sizeT=setTimeout(renderLabels,300);}};
$("#lSize").addEventListener("change",sizeChanged);
["cW","cH"].forEach(id=>$("#"+id).addEventListener("input",sizeChanged));
try{const pm=localStorage.getItem("gear-niim-model");if(pm&&NIIM[pm])$("#nModel").value=pm;}catch(e){}
$("#nModel").addEventListener("change",()=>{try{localStorage.setItem("gear-niim-model",$("#nModel").value);}catch(e){}fillNiimSizes();naturalOrient();renderLabels();});
$("#nSize").addEventListener("change",()=>{naturalOrient();sizeChanged();});
$$("#nOrient button").forEach(b=>b.onclick=()=>{nOrient=b.dataset.o;sizeUi();renderLabels();});
$$("#lTarget button").forEach(b=>b.onclick=()=>{lTarget=b.dataset.tg;if(lTarget==="niim"){const m=$("#nModel").value;if(!$("#cH").value)$("#cH").value=m==="D"?"1.2":"3";}renderLabels();});
/* จำค่าป้ายที่ใช้ล่าสุดในเครื่องนี้ */
const LCK="gear-lbl-cfg";let lCfgOn=false;
(()=>{try{const c=JSON.parse(localStorage.getItem(LCK)||"null");if(!c){lCfgOn=true;return;}
  if(c.type==="qr"||c.type==="bar")lType=c.type;if(c.w)$("#cW").value=c.w;if(c.h)$("#cH").value=c.h;
  const pick=(sel,v)=>{if([...sel.options].some(o=>o.value===v))sel.value=v;};pick($("#lSize"),c.size);
  if(c.target==="niim"){lTarget="niim";fillNiimSizes();pick($("#nSize"),c.nsize);naturalOrient();if(c.orient)nOrient=c.orient;}}catch(e){lCfgOn=true;}})();
const saveLcfg=()=>{try{localStorage.setItem(LCK,JSON.stringify({type:lType,target:lTarget,size:$("#lSize").value,nsize:$("#nSize").value,orient:nOrient,w:$("#cW").value,h:$("#cH").value}));}catch(e){}};
function paintSum(){
  const z=getSz(),st={bold:"ตัวหนา",unique:"สตูดิโอ",crew:"สไตล์กอง",formal:"ทางการ"}[ST().lblStyle]||"";
  $("#lSumT").textContent=(lTarget==="niim"?"Niimbot ":"พิมพ์ทั่วไป ")+(z.hMM?z.wMM+"×"+z.hMM+" มม.":"กว้าง "+z.wMM+" มม.")+(lblPair.on?" · 2 ดวง":"");
  $("#lSumS").textContent=[lType==="qr"?"QR":"บาร์โค้ด",st,lblRot?"หมุน 90°":""].filter(Boolean).join(" · ");
  $("#lCfg").hidden=!lCfgOn;$("#lSum").setAttribute("aria-expanded",String(lCfgOn));$("#lSumE").textContent=lCfgOn?"เสร็จ":"เปลี่ยน";
}
$("#lSum").onclick=()=>{lCfgOn=!lCfgOn;saveLcfg();paintSum();};
["click","change","input"].forEach(t=>$("#lCfg").addEventListener(t,()=>setTimeout(()=>{saveLcfg();paintSum();},0)));
const PX=mm=>Math.round(mm*300/25.4);
/* ---------- Niimbot: 203 dpi, pure black/white, pixel-snapped codes ---------- */
const NF=(px,mono)=>`700 ${px}px ${mono?'"JetBrains Mono",ui-monospace,monospace':'"Chakra Petch","Noto Sans Thai",Tahoma,sans-serif'}`;
function drawQR(ctx,text,x,y,box){
  const d=document.createElement("div");const q=new QRCode(d,{text,width:64,height:64,correctLevel:QRCode.CorrectLevel.M});
  const m=q._oQRCode,n=m.getModuleCount(),s=Math.max(1,Math.floor(box/n)),sz=s*n,ox=Math.round(x+(box-sz)/2),oy=Math.round(y+(box-sz)/2);
  ctx.fillStyle="#000";for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(m.isDark(r,c))ctx.fillRect(ox+c*s,oy+r*s,s,s);
  return sz;
}
function drawBar(ctx,text,x,y,w,h){
  const t=document.createElement("canvas");JsBarcode(t,text,{format:"CODE128",width:1,height:1,margin:0,displayValue:false});
  const mods=t.width,mw=Math.max(1,Math.floor(w/mods));
  const b=document.createElement("canvas");JsBarcode(b,text,{format:"CODE128",width:mw,height:Math.max(8,Math.round(h)),margin:0,displayValue:false,background:"#ffffff",lineColor:"#000000"});
  ctx.imageSmoothingEnabled=false;ctx.drawImage(b,Math.round(x+(w-b.width)/2),Math.round(y));
  return b.width<=w;
}
function fitFont(ctx,text,maxW,size,mono,min){let s=size;ctx.font=NF(s,mono);while(s>min&&ctx.measureText(text).width>maxW){s--;ctx.font=NF(s,mono);}return s;}
async function niimbotPng(item,type,sz){
  await loadFonts();
  const D=NIIM_DPMM(sz.niim),W=Math.round(sz.wMM*D),H=Math.round(sz.hMM*D),cat=item.cat||"อื่น ๆ";
  const c=document.createElement("canvas");c.width=W;c.height=H;const ctx=c.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);ctx.textBaseline="top";
  const pad=Math.max(8,Math.round(Math.min(W,H)*.06));
  const sideQR=type==="qr"&&W/H>=1.3,stripBar=type==="bar"&&W/H>2.2;
  if(sideQR||stripBar){
    if(type==="qr"){
      const box=H-pad*2;drawQR(ctx,item.code,pad,pad,box);
      const tx=Math.round(pad+box+pad*.8),tw=W-tx-pad/2;
      let cs=fitFont(ctx,item.code,tw,Math.round(H*.24),true,10);
      let ns=Math.round(H*.26);ctx.font=NF(ns);let lines=wrapLines(ctx,item.name,tw,2);
      const showCat=H>=150,ps=Math.round(H*.13),pH=showCat?Math.round(ps*1.5):0;
      if(H>=150){ns=Math.round(H*.13);cs=fitFont(ctx,item.code,tw,Math.round(H*.12),true,10);ctx.font=NF(ns);lines=wrapLines(ctx,item.name,tw,3);}
      const tot=()=>pH+lines.length*Math.round(ns*1.12)+cs*1.15;
      while(tot()>H-pad&&ns>10){ns--;ctx.font=NF(ns);lines=wrapLines(ctx,item.name,tw,2);}
      if(tot()>H-pad){lines=wrapLines(ctx,item.name,tw,1);}
      let y=Math.round((H-tot())/2);
      if(showCat){ctx.font=NF(ps);const cw=Math.min(tw,ctx.measureText(cat).width+ps*.8);ctx.fillStyle="#000";ctx.fillRect(tx,y,cw,Math.round(ps*1.3));ctx.fillStyle="#fff";ctx.fillText(cat,tx+ps*.4,y+Math.round(ps*.1));y+=pH;}
      ctx.fillStyle="#000";ctx.font=NF(ns);
      lines.forEach(l=>{ctx.fillText(l,tx,y);y+=Math.round(ns*1.12);});
      ctx.font=NF(cs,true);ctx.fillText(item.code,tx,y+Math.round(cs*.1));
    }else{
      const ts=Math.max(10,Math.round(H*.2));const line=item.code+"  "+item.name;
      ctx.font=NF(ts);let t=line;while(t.length>4&&ctx.measureText(t+"…").width>W-pad*1.4)t=t.slice(0,-1);if(t!==line)t+="…";
      const bh=H-pad-ts-Math.round(ts*.2);
      drawBar(ctx,item.code,pad*1.5,pad/2,W-pad*3,bh);
      ctx.fillStyle="#000";ctx.textAlign="center";ctx.fillText(t,W/2,H-pad/2-ts);ctx.textAlign="left";
    }
  }else if(H/W>1.15){
    // portrait (e.g. 50x80): header bar, big code centered, text below
    const hd=Math.max(20,Math.round(W*.13));ctx.fillStyle="#000";ctx.fillRect(0,0,W,hd);
    ctx.fillStyle="#fff";ctx.textBaseline="middle";ctx.font=NF(Math.round(hd*.6));ctx.fillText(clip1(ctx,cat,W-pad*2),pad,hd/2+1);
    ctx.textBaseline="top";ctx.fillStyle="#000";
    let ns=Math.round(W*.085);ctx.font=NF(ns);let lines=wrapLines(ctx,item.name,W-pad*2,3);
    const cs=fitFont(ctx,item.code,W-pad*2,Math.round(W*.1),true,10);
    const textH=lines.length*Math.round(ns*1.15)+Math.round(cs*1.3);
    const top=hd+pad,avail=H-top-textH-pad*1.6;
    if(type==="qr"){const box=Math.min(W-pad*2,avail);drawQR(ctx,item.code,(W-box)/2,top+(avail-box)/2,box);}
    else{const bh=Math.min(avail,W*.55);drawBar(ctx,item.code,pad,top+(avail-bh)/2,W-pad*2,bh);}
    let y=H-pad-textH;ctx.font=NF(ns);ctx.textAlign="center";
    lines.forEach(l=>{ctx.fillText(l,W/2,y);y+=Math.round(ns*1.15);});
    ctx.font=NF(cs,true);ctx.fillText(item.code,W/2,y+Math.round(cs*.15));ctx.textAlign="left";
  }else{
    const hd=Math.max(18,Math.round(H*.15));
    ctx.fillStyle="#000";ctx.fillRect(0,0,W,hd);
    ctx.fillStyle="#fff";ctx.textBaseline="middle";ctx.font=NF(Math.round(hd*.62));ctx.fillText(cat,pad,hd/2+1);
    const cs=fitFont(ctx,item.code,W-pad*2,Math.max(12,Math.round(H*.085)),true,10);
    const ns0=Math.max(12,Math.round(H*.095));ctx.font=NF(ns0);let ns=ns0;
    let nm=item.name;while(nm.length>2&&ctx.measureText(nm).width>W-pad*2&&ns>11){ns--;ctx.font=NF(ns);}
    ctx.font=NF(ns);let lines=wrapLines(ctx,item.name,W-pad*2,1);
    const textH=Math.round(ns*1.15)+Math.round(cs*1.15);
    const top=hd+Math.round(pad*.6),bot=H-pad*.6-textH,ah=bot-top-Math.round(pad*.4);
    if(type==="qr"){drawQR(ctx,item.code,(W-ah)/2,top,ah);}
    else{drawBar(ctx,item.code,pad*1.5,top,W-pad*3,ah);}
    ctx.textBaseline="top";ctx.fillStyle="#000";ctx.font=NF(ns);
    const ny=Math.round(H-pad*.6-textH);lines.forEach(l=>ctx.fillText(l,pad,ny));
    ctx.font=NF(cs,true);ctx.fillText(item.code,pad,ny+Math.round(ns*1.15));
  }
  // threshold to pure black/white for thermal head
  const im=ctx.getImageData(0,0,W,H),d=im.data;
  for(let k=0;k<d.length;k+=4){const v=(d[k]*299+d[k+1]*587+d[k+2]*114)/1000<150?0:255;d[k]=d[k+1]=d[k+2]=v;d[k+3]=255;}
  ctx.putImageData(im,0,0);
  return await new Promise(r=>c.toBlob(r,"image/png"));
}
let lblRot=(()=>{try{return +localStorage.getItem("gear-lbl-rot")||0;}catch(e){return 0;}})();
async function rotPng(blob,deg){if(!deg)return blob;const bmp=await createImageBitmap(blob);const c=document.createElement("canvas");c.width=bmp.height;c.height=bmp.width;const x=c.getContext("2d");
  x.translate(c.width/2,c.height/2);x.rotate(deg*Math.PI/180);x.drawImage(bmp,-bmp.width/2,-bmp.height/2);return await new Promise(r=>c.toBlob(r,"image/png"));}
async function printPng(item,type,sz){return rotPng(await labelPng(item,type,sz),lblRot);}
let lblPair=(()=>{try{return JSON.parse(localStorage.getItem("gear-lbl-pair")||"null")||{on:false,dir:"h",gap:2};}catch(e){return{on:false,dir:"h",gap:2};}})();
async function pairPng(a,b,sz){const A=await createImageBitmap(await labelPng(a,lType,sz)),B=b?await createImageBitmap(await labelPng(b,lType,sz)):null;
  const pxmm=A.width/Math.max(1,sz.wMM||40),g=Math.round((+lblPair.gap||0)*pxmm),h=lblPair.dir==="h";
  const c=document.createElement("canvas");c.width=h?A.width*2+g:A.width;c.height=h?A.height:A.height*2+g;const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);
  x.drawImage(A,0,0);if(B)x.drawImage(B,h?A.width+g:0,h?0:A.height+g);
  return rotPng(await new Promise(r=>c.toBlob(r,"image/png")),lblRot);}
const lname=it=>(lType==="qr"?"QR":"BAR")+"_"+fname(it.code)+"_"+fname(it.name);
async function printJobs(items,z,prog){const out=[];
  if(!lblPair.on){for(let k=0;k<items.length;k++){prog&&prog(k+1,items.length);out.push([lname(items[k])+"_"+sizeTag(z)+".png",await printPng(items[k],lType,z)]);}return out;}
  for(let k=0;k<items.length;k+=2){prog&&prog(k/2+1,Math.ceil(items.length/2));const a=items[k],b=items[k+1];out.push([lname(a)+(b?"+"+fname(b.code):"")+"_x2_"+sizeTag(z)+".png",await pairPng(a,b,z)]);}return out;}
const paintRot=()=>{$$("#lRot [data-r]").forEach(b=>b.setAttribute("aria-pressed",+b.dataset.r===lblRot));const w=$("#labels");if(w)w.dataset.rot=lblRot||"";};
$("#lRot").addEventListener("click",e=>{const b=e.target.closest("[data-r]");if(!b)return;lblRot=+b.dataset.r;try{localStorage.setItem("gear-lbl-rot",lblRot);}catch(err){}paintRot();toast(lblRot?"ไฟล์ที่พิมพ์จะหมุน "+(lblRot===90?"ตามเข็ม":"ทวนเข็ม")+" 90°":"พิมพ์ตามแนวที่เห็น");});
paintRot();
const paintPair=()=>{const P=$("#lPair");if(!P)return;P.querySelector("#lpOn").checked=lblPair.on;P.querySelectorAll("[data-pd]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.pd===lblPair.dir));P.querySelector("#lpGap").value=lblPair.gap;P.querySelector(".lpx").hidden=!lblPair.on;
  const z=(()=>{try{return getSz();}catch(e){return null;}})();const t=P.querySelector("#lpTip");if(t&&z)t.textContent=lblPair.on?`พิมพ์ครั้งละ 2 ดวง · ไฟล์ละ ${lblPair.dir==="h"?(z.wMM*2+ +lblPair.gap)+"×"+z.hMM:z.wMM+"×"+(z.hMM*2+ +lblPair.gap)} มม.`:"";};
const savePair=()=>{try{localStorage.setItem("gear-lbl-pair",JSON.stringify(lblPair));}catch(e){}paintPair();};
$("#lPair").addEventListener("change",e=>{if(e.target.id==="lpOn")lblPair.on=e.target.checked;if(e.target.id==="lpGap")lblPair.gap=Math.max(0,Math.min(10,parseFloat(e.target.value)||0));savePair();});
$("#lPair").addEventListener("click",e=>{const b=e.target.closest("[data-pd]");if(b){lblPair.dir=b.dataset.pd;savePair();}});
paintPair();
async function labelPng(item,type,sz){
  sz=sz||getSz();
  if(ST().lblStyle==="bold")return window.GearBoldLabel(item,type,sz,ST());
  if(ST().lblStyle==="unique")return window.GearUniqueLabel(item,type,sz,ST());
  if(ST().lblStyle==="formal")return formalPng(item,type,sz);
  if(sz.niim)return niimbotPng(item,type,sz);
  await loadFonts();
  sz=sz||getSz();
  const k=Math.max(1,800/PX(sz.wMM));
  const W=Math.round(PX(sz.wMM)*k),fixedH=sz.hMM?Math.round(PX(sz.hMM)*k):0;
  let u=type==="bar"?W/1.5:W;if(fixedH)u=Math.min(u,fixedH/(type==="bar"?.8:1.25));
  const pad=Math.round(u*.05),cat=item.cat||"อื่น ๆ";
  let mark;
  if(type==="qr"){const d=document.createElement("div"),q=new QRCode(d,{text:item.code,width:64,height:64,correctLevel:QRCode.CorrectLevel.M}),m=q._oQRCode,n=m.getModuleCount(),k=Math.ceil(512/n);mark=document.createElement("canvas");mark.width=mark.height=n*k;const mx=mark.getContext("2d");mx.fillStyle="#fff";mx.fillRect(0,0,n*k,n*k);mx.fillStyle="#000";for(let r=0;r<n;r++)for(let cc=0;cc<n;cc++)if(m.isDark(r,cc))mx.fillRect(cc*k,r*k,k,k);}
  else{mark=document.createElement("canvas");JsBarcode(mark,item.code,{format:"CODE128",width:4,height:240,margin:0,displayValue:false,background:"#ffffff",lineColor:"#000000"});}
  const hdH=Math.round(u*.1),nameSize=Math.round(u*.068),codeSize=Math.round(u*.058),lh=Math.round(nameSize*1.18);
  const g1=Math.round(u*.06),g2=Math.round(u*.05),gc=Math.round(nameSize*.25),codeH=Math.round(codeSize*1.2);
  const c=document.createElement("canvas"),ctx=c.getContext("2d");
  ctx.font=`700 ${nameSize}px "Chakra Petch","Noto Sans Thai",Tahoma,sans-serif`;
  let lines=wrapLines(ctx,item.name,W-pad*2,2);
  const textH=()=>g2+lines.length*lh+gc+codeH+pad;
  let H,mw,mh,markTop;
  if(!fixedH){
    if(type==="qr"){mw=mh=Math.round(W*.78);}else{mw=Math.round(W*.82);mh=Math.round(u*.39);}
    markTop=hdH+g1;H=markTop+mh+textH();
  }else{
    H=fixedH;
    let avail=H-hdH-g1-textH();
    if(avail<u*.3&&lines.length>1){lines=wrapLines(ctx,item.name,W-pad*2,1);avail=H-hdH-g1-textH();}
    avail=Math.max(avail,Math.round(u*.12));
    if(type==="qr"){mw=mh=Math.min(Math.round(W*.82),avail);}else{mw=Math.round(W*.82);mh=avail;}
    markTop=hdH+g1+Math.round((avail-mh)/2);
  }
  const nameTop=H-pad-codeH-gc-lines.length*lh,codeTop=H-pad-codeH;
  c.width=W;c.height=H;
  const R=Math.round(u*.025),bw=Math.max(3,Math.round(u*.006));
  ctx.fillStyle="#fff";rrect(ctx,0,0,W,H,R);ctx.fill();
  ctx.save();rrect(ctx,0,0,W,H,R);ctx.clip();
  ctx.fillStyle="#000";ctx.fillRect(0,0,W,hdH);
  ctx.fillStyle="#fff";ctx.textBaseline="middle";
  ctx.font=`700 ${Math.round(hdH*.5)}px "Chakra Petch","Noto Sans Thai",Tahoma,sans-serif`;
  ctx.fillText(cat,pad,hdH/2+1);
  const sw=Math.round(hdH*.34);ctx.fillStyle=catColor(cat);ctx.fillRect(W-pad-sw,(hdH-sw)/2,sw,sw);
  ctx.imageSmoothingEnabled=false;
  ctx.imageSmoothingEnabled=false,ctx.drawImage(mark,(W-mw)/2,markTop,mw,mh);
  ctx.fillStyle="#000";ctx.textBaseline="top";
  ctx.font=`700 ${nameSize}px "Chakra Petch","Noto Sans Thai",Tahoma,sans-serif`;
  lines.forEach((l,n)=>ctx.fillText(l,pad,nameTop+n*lh));
  ctx.font=`700 ${codeSize}px "JetBrains Mono",ui-monospace,monospace`;
  if("letterSpacing" in ctx)ctx.letterSpacing=Math.round(codeSize*.08)+"px";
  ctx.fillText(item.code,pad,codeTop);
  ctx.restore();
  ctx.lineWidth=bw;ctx.strokeStyle="#000";rrect(ctx,bw/2,bw/2,W-bw,H-bw,R);ctx.stroke();
  return await new Promise(r=>c.toBlob(r,"image/png"));
}
const sizeTag=z=>z.niim?"niimbot-"+z.wMM+"x"+z.hMM+"mm":(z.wMM/10)+"x"+(z.hMM?(z.hMM/10):"auto")+"cm";
const fname=s=>String(s).replace(/[\\/:*?"<>|#%]+/g,"-").replace(/\s+/g,"_").slice(0,60);
document.addEventListener("click",e=>{const v=e.target.closest("[data-pv]");if(v){prnView=v.dataset.pv;renderLabels();}});
$("#prnAll").onclick=async()=>{const l=labAll().filter(i=>!isPrn(i));if(l.length&&await confirmSheet("ทำเครื่องหมายว่าพิมพ์แล้ว "+l.length+" ป้าย?","ป้ายจะย้ายไปอยู่ใน ทั้งหมด และพิมพ์ซ้ำได้เสมอ","พิมพ์แล้ว"))markPrn(l,true);};
const savedPrn=(r,list)=>{if(r==="declined")return false;markPrn(list,true);return true;};
$("#labels").addEventListener("click",async e=>{
  const pb=e.target.closest("[data-prn]");if(pb){const i=labAll().find(x=>x.id===pb.dataset.prn);if(i)markPrn([i],!isPrn(i));return;}
  const b=e.target.closest("[data-lid]");if(!b||b.classList.contains("busy"))return;
  const it=labItems().find(i=>i.id===b.dataset.lid);if(!it)return;
  b.classList.add("busy");
  try{const z=getSz();if(lblPair.on){const L=labItems(),ix=L.findIndex(x=>x.id===it.id),a0=ix>=0?L[ix-(ix%2)]:it,b0=ix>=0?L[ix-(ix%2)+1]:null;if(savedPrn(await saveFile(lname(a0)+(b0?"+"+fname(b0.code):"")+"_x2_"+sizeTag(z)+".png",await pairPng(a0,b0,z)),[a0,b0].filter(Boolean)))toast("บันทึก "+(b0?2:1)+" ป้ายแล้ว");}else{const blob=await printPng(it,lType,z);if(savedPrn(await saveFile((lType==="qr"?"QR":"BAR")+"_"+fname(it.code)+"_"+fname(it.name)+"_"+sizeTag(z)+".png",blob),[it]))toast("บันทึกป้ายแล้ว");}}
  catch(err){toast(err.message||"สร้างรูปไม่สำเร็จ");}
  b.classList.remove("busy");
});
$("#labEach").onclick=async()=>{
  const items=labItems();if(!items.length)return;
  const btn=$("#labEach"),txt=btn.textContent;btn.disabled=true;const z=getSz();
  try{
    const list=await printJobs(items,z,(a,n)=>btn.textContent="สร้างรูป "+a+"/"+n);
    btn.textContent=txt;
    const r=await saveFiles(list);if(savedPrn(r,items))toast("บันทึก "+list.length+" รูป");
  }catch(err){toast("สร้างรูปไม่สำเร็จ");}
  btn.textContent=txt;btn.disabled=!labItems().length;
};
$("#labImg").onclick=async()=>{
  const items=labItems();if(!items.length)return;
  if(!window.JSZip){toast("โหลดตัวทำไฟล์ zip ไม่สำเร็จ แตะป้ายเพื่อบันทึกทีละรูปแทน");return;}
  const btn=$("#labImg"),txt=btn.textContent;btn.disabled=true;
  try{
    const zip=new JSZip(),used=new Set(),z=getSz();
    const list=await printJobs(items,z,(a,n)=>btn.textContent="กำลังสร้างรูป "+a+"/"+n);
    list.forEach(([n0,b])=>{let n=n0.replace(/\.png$/,"");while(used.has(n))n+="_";used.add(n);zip.file(n+".png",b);});
    btn.textContent="กำลังรวมไฟล์…";
    const blob=await zip.generateAsync({type:"blob"});
    const c=$("#lCat").value;
    savedPrn(await saveFile((lType==="qr"?"qr":"barcode")+"-labels-"+sizeTag(z)+(c?"-"+fname(c):"")+".zip",blob),items);
  }catch(err){toast("สร้างไฟล์ไม่สำเร็จ");}
  btn.textContent=txt;btn.disabled=!labItems().length;
};
$("#labDl").onclick=async()=>{
  const items=labItems();if(!items.length)return;
  if(lType==="qr"?!window.QRCode:!window.JsBarcode)return;
  const btn=$("#labDl"),txt=btn.textContent;btn.disabled=true;
  try{
    const px=PX,z=getSz();
    const PW=px(210),PH=px(297),M=px(8),G=px(2),LW=px(z.wMM);
    const cols=Math.max(1,Math.floor((PW-2*M+G)/(LW+G)));
    const pages=[];let pg=null,x=0,y=0,rowH=0;
    const newPage=()=>{const c=document.createElement("canvas");c.width=PW;c.height=PH;const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,PW,PH);pg={c,g};pages.push(pg);x=0;y=M;rowH=0;};
    newPage();
    for(let k=0;k<items.length;k++){
      btn.textContent="กำลังจัดหน้า "+(k+1)+"/"+items.length;
      const blob=await printPng(items[k],lType,z),bmp=await createImageBitmap(blob);
      const LH=Math.round(bmp.height*LW/bmp.width);
      if(x>=cols){x=0;y+=rowH+G;rowH=0;}
      if(y+LH>PH-M){newPage();}
      pg.g.imageSmoothingQuality="high";
      pg.g.drawImage(bmp,M+x*(LW+G),y,LW,LH);
      rowH=Math.max(rowH,LH);x++;
    }
    const toBlob=c=>new Promise(r=>c.toBlob(r,"image/png"));
    const tag=(lType==="qr"?"qr":"barcode")+"-A4-"+sizeTag(z);
    if(pages.length===1){savedPrn(await saveFile(tag+".png",await toBlob(pages[0].c)),items);}
    else if(window.JSZip){
      btn.textContent="กำลังรวมไฟล์…";
      const zip=new JSZip();for(let k=0;k<pages.length;k++)zip.file(tag+"-page"+(k+1)+".png",await toBlob(pages[k].c));
      savedPrn(await saveFile(tag+"-"+pages.length+"pages.zip",await zip.generateAsync({type:"blob"})),items);
    }else{await saveFile(tag+"-page1.png",await toBlob(pages[0].c));toast("บันทึกได้เฉพาะหน้าแรก");}
  }catch(err){toast("สร้างแผ่นป้ายไม่สำเร็จ");}
  btn.textContent=txt;btn.disabled=!labItems().length;
};

function loadSample(){
  [["Sony FX6 Body","กล้อง"],["Sony 24-70 GM II","เลนส์"],["Sony 70-200 GM II","เลนส์"],["Sigma 35 Art","เลนส์"],["แบต BP-U70 #1","แบต"],["แบต BP-U70 #2","แบต"],["แบต BP-U70 #3","แบต"],["แท่นชาร์จ BP-U","แบต"],["CFexpress A 160GB #1","การ์ด"],["CFexpress A 160GB #2","การ์ด"],["SmallHD Ultra 7","มอนิเตอร์"],["Aputure 600d","ไฟ"],["Aputure 300x","ไฟ"],["C-stand #1","ขาตั้ง"],["C-stand #2","ขาตั้ง"],["ขากล้อง Sachtler","ขาตั้ง"],["DJI RS4 Pro","กริป"],["Sennheiser MKE600","เสียง"],["Rode Wireless Pro","เสียง"]].forEach(([n,c])=>addItem(n,c,""));
  save();render();toast("ใส่ชุดตัวอย่างแล้ว แก้หรือลบได้ในแท็บอุปกรณ์");
}

/* ---------- settings (customizable text, logo, columns) ---------- */
const DEF={org:"",dept:"ฝ่ายอุปกรณ์ถ่ายทำ",phone:"",logo:"",tagHead:"ทรัพย์สินบริษัท",tagFoot:"หากพบ โปรดติดต่อ {phone}",tagNote:"ห้ามแกะ",
  docTitle:"ใบเบิก–คืนอุปกรณ์ถ่ายทำ",docSub:"Equipment Check-out / Check-in Form",docPrefix:"EQ",sig:["ผู้เบิก","ผู้ตรวจสอบ","ผู้คืน","ผู้รับคืน"],
  colTime:true,colNote:true,colCat:true,lblStyle:"unique",showCat:true,showFoot:true};
const PREFK="gear-prefs",LOCAL_KEYS=["lblStyle","showCat","showFoot"];
function prefs(){try{return JSON.parse(localStorage.getItem(PREFK)||"{}");}catch(e){return{};}}
function ST(){const o=Object.assign({},DEF,S.settings||{},prefs());if(!Array.isArray(o.sig)||o.sig.length!==4)o.sig=DEF.sig.slice();return o;}
function setST(p){
  const loc={},rem={};Object.keys(p).forEach(k=>(LOCAL_KEYS.includes(k)?loc:rem)[k]=p[k]);
  if(Object.keys(loc).length){try{localStorage.setItem(PREFK,JSON.stringify(Object.assign(prefs(),loc)));}catch(e){}}
  if(Object.keys(rem).length){const base=Object.assign({},S.settings||{});LOCAL_KEYS.forEach(k=>delete base[k]);S.settings=Object.assign(base,rem);save();}
}
const orgName=()=>ST().org||"[ชื่อบริษัท]";
const fillVars=t=>String(t||"").replace(/\{phone\}/g,ST().phone||"08X-XXX-XXXX").replace(/\{org\}/g,orgName());
let logoImg=null,logoSrc="";
function getLogo(){const src=ST().logo;if(!src)return Promise.resolve(null);if(src===logoSrc&&logoImg)return Promise.resolve(logoImg);
  return new Promise(r=>{const i=new Image();i.onload=()=>{logoImg=i;logoSrc=src;r(i);};i.onerror=()=>r(null);i.src=src;});}
function shrinkImage(file,max){return new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>{const i=new Image();i.onload=()=>{const k=Math.min(1,max/Math.max(i.width,i.height));const c=document.createElement("canvas");c.width=Math.round(i.width*k);c.height=Math.round(i.height*k);c.getContext("2d").drawImage(i,0,0,c.width,c.height);res(c.toDataURL("image/png"));};i.onerror=rej;i.src=fr.result;};fr.onerror=rej;fr.readAsDataURL(file);});}

const ctRow=c=>`<div class="row ctrow" style="gap:6px;margin-bottom:6px"><input type="text" class="ctt" list="ctTypes" value="${esc(c.t)}" placeholder="ช่องทาง" aria-label="ชื่อช่องทาง" style="flex:0 0 34%"><input type="text" class="ctv" value="${esc(c.v)}" placeholder="เบอร์ / ไอดี / ลิงก์" aria-label="รายละเอียด"><button type="button" class="iconbtn" data-ctdel aria-label="ลบช่องทาง">×</button></div>`;
const BRANDS=["#007AFF","#E0563B","#F2A900","#34C759","#0FA3A3","#5856D6","#AF52DE","#FF2D55","#1C1C1E"];
function applyBrand(){
  const t=ST(),a=/^#[0-9A-Fa-f]{6}$/.test(t.accent||"")?t.accent:"";
  if(a)document.documentElement.style.setProperty("--blue",a);else document.documentElement.style.removeProperty("--blue");
  const br=$("nav.tabs .brand");if(!br)return;
  br.querySelector("b").textContent=t.org||"Gear Check";br.querySelector("small").textContent=t.org?(t.dept||"ระบบอุปกรณ์และทีมงาน"):"เช็กอุปกรณ์กอง";
  const ic=br.querySelector("i");
  if(t.logo){if(!ic.querySelector("img")||ic.querySelector("img").src!==t.logo){ic.innerHTML="";const im=new Image();im.src=t.logo;im.alt="";ic.appendChild(im);}ic.classList.add("img");}
  else if(ic.classList.contains("img")){ic.classList.remove("img");ic.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 12h8"/></svg>';}
}
const SECT={brand:"แบรนด์และโลโก้",contact:"ช่องทางติดต่อ",line:"LINE OA",tag:"ข้อความบนป้ายทางการ",doc:"ใบเบิก–คืน"};
function openSettings(sec){
  const t=ST();if(typeof sec!=="string"||!SECT[sec])sec="";
  sheet({html:`<h3>${sec?SECT[sec]:"ตั้งค่าเอกสารและป้าย"}</h3>
    <div class="ssec" data-sec="brand"><h4>หน่วยงาน</h4>
    <label class="f">ชื่อบริษัท / ทีม<input type="text" id="sOrg" value="${esc(t.org)}" placeholder="เช่น Prem Studio"></label>
    <label class="f">ฝ่าย / บรรทัดรอง<input type="text" id="sDept" value="${esc(t.dept)}"></label>
    <label class="f">เบอร์ติดต่อ<input type="text" id="sPhone" value="${esc(t.phone)}" inputmode="tel"></label>
    <div class="logoPrev"><img id="sLogoImg" alt="โลโก้" ${t.logo?`src="${t.logo}"`:"hidden"}><label class="btn soft sm" for="sLogo">${t.logo?"เปลี่ยนโลโก้":"เพิ่มโลโก้"}</label><input type="file" id="sLogo" accept="image/*" class="vh"><button class="btn danger sm" id="sLogoDel" ${t.logo?"":"hidden"}>ลบโลโก้</button></div>
    <h4>สีประจำแบรนด์</h4>
    <div class="cpal" id="sAcc">${BRANDS.map(x=>`<button type="button" data-acc="${x}" style="background:${x}" aria-pressed="${x===(t.accent||BRANDS[0])}" aria-label="สี ${x}"></button>`).join("")}<label class="cpick-own" title="เลือกสีเอง"><input type="color" id="sAccIn" value="${esc(t.accent||BRANDS[0])}"></label></div>
    <p class="note">ใช้กับปุ่ม เมนู และหน้าที่ส่งให้คนนอก (ขอยืม จ้างงาน ลิงก์ทีม) โลโก้และชื่อบริษัทจะขึ้นแทนคำว่า Gear Check</p>
    </div><div class="ssec" data-sec="contact"><h4>ช่องทางติดต่อ (แสดงในหน้าขอยืม)</h4>
    <div id="sCts">${(Array.isArray(t.contacts)&&t.contacts.length?t.contacts:[{t:"โทร",v:t.phone||""}]).map(c=>ctRow(c)).join("")}</div>
    <datalist id="ctTypes"><option value="โทร"><option value="LINE"><option value="อีเมล"><option value="Facebook"><option value="Instagram"><option value="เว็บไซต์"><option value="ที่อยู่รับของ"></datalist>
    <button type="button" class="btn soft sm" id="sCtAdd" style="margin-top:6px">+ เพิ่มช่องทาง</button>
    <label class="f">ข้อความถึงคนยืม<input type="text" id="sCtNote" value="${esc(t.contactNote||"")}" placeholder="เช่น รับของได้ จ–ส 10:00–19:00"></label>
    </div><div class="ssec" data-sec="line"><h4>แจ้งเตือน LINE</h4>
    <label class="f">LINE OA Basic ID<input type="text" id="sLineOA" value="${esc(t.lineOA||"")}" placeholder="@123abcde" autocapitalize="off"></label>
    <label class="f">จำกัดข้อความต่อเดือน<input type="number" id="sLineCap" value="${esc(t.lineCap||280)}" inputmode="numeric"></label>
    <p class="note">แพ็กเกจฟรีส่งได้ 300 ข้อความ/เดือน ตั้งไว้ต่ำกว่าเล็กน้อย เกินแล้วระบบจะหยุดส่งจนถึงเดือนหน้า</p>
    </div><div class="ssec" data-sec="tag"><h4>ข้อความบนป้ายทางการ</h4>
    <label class="f">หัวป้ายด้านขวา<input type="text" id="sHead" value="${esc(t.tagHead)}"></label>
    <label class="f">ท้ายป้าย (ใส่ {phone} แทนเบอร์)<input type="text" id="sFoot" value="${esc(t.tagFoot)}"></label>
    <label class="f">มุมขวาล่าง<input type="text" id="sNote" value="${esc(t.tagNote)}"></label>
    </div><div class="ssec" data-sec="doc"><h4>ใบเบิก–คืน</h4>
    <label class="f">ชื่อเอกสาร<input type="text" id="sTitle" value="${esc(t.docTitle)}"></label>
    <label class="f">ชื่อรอง (อังกฤษ)<input type="text" id="sSub" value="${esc(t.docSub)}"></label>
    <label class="f">อักษรนำเลขที่เอกสาร<input type="text" id="sPre" value="${esc(t.docPrefix)}"></label>
    <div class="g2">${t.sig.map((v,k)=>`<label class="f">ผู้เซ็นช่อง ${k+1}<input type="text" id="sSig${k}" value="${esc(v)}"></label>`).join("")}</div>
    <div class="chk"><label><input type="checkbox" id="sCT" ${t.colTime?"checked":""}> แสดงเวลา</label><label><input type="checkbox" id="sCN" ${t.colNote?"checked":""}> ช่องหมายเหตุ</label><label><input type="checkbox" id="sCC" ${t.colCat?"checked":""}> แบ่งตามหมวด</label></div>
    </div>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึกการตั้งค่า</button></div>`,
  bind:(el,close)=>{
    if(sec)el.querySelectorAll(".ssec").forEach(x=>{x.hidden=x.dataset.sec!==sec;const h=x.querySelector("h4");if(h&&x.dataset.sec===sec&&x.dataset.sec!=="brand")h.hidden=true;});
    let logo=t.logo,accent=t.accent||"";
    const setAcc=x=>{accent=x;el.querySelectorAll("[data-acc]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.acc===x));el.querySelector("#sAccIn").value=x;document.documentElement.style.setProperty("--blue",x);};
    el.querySelectorAll("[data-acc]").forEach(b=>b.onclick=()=>setAcc(b.dataset.acc));
    el.querySelector("#sAccIn").addEventListener("input",e=>setAcc(e.target.value));
    el.querySelector("#sLogo").addEventListener("change",async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
      try{logo=await shrinkImage(f,360);const im=el.querySelector("#sLogoImg");im.src=logo;im.hidden=false;el.querySelector("#sLogoDel").hidden=false;}catch(err){toast("เปิดรูปนี้ไม่ได้");}});
    el.querySelector("#sLogoDel").onclick=()=>{logo="";el.querySelector("#sLogoImg").hidden=true;el.querySelector("#sLogoDel").hidden=true;};
    el.querySelector("#sCtAdd").onclick=()=>{el.querySelector("#sCts").insertAdjacentHTML("beforeend",ctRow({t:"",v:""}));};
    el.querySelector("#sCts").addEventListener("click",e=>{const x=e.target.closest("[data-ctdel]");if(x)x.parentElement.remove();});
    el.querySelector('[data-v="0"]').onclick=()=>{applyBrand();close();};
    el.querySelector('[data-v="1"]').onclick=()=>{
      const v=id=>el.querySelector(id).value.trim();
      const contacts=[...el.querySelectorAll("#sCts .ctrow")].map(r=>({t:r.querySelector(".ctt").value.trim(),v:r.querySelector(".ctv").value.trim()})).filter(c=>c.v).slice(0,12);
      setST({lineOA:v("#sLineOA").replace(/^@?/,v("#sLineOA")?"@":""),lineCap:Math.max(0,parseInt(v("#sLineCap"),10)||280),org:v("#sOrg"),dept:v("#sDept"),phone:v("#sPhone"),logo,tagHead:v("#sHead"),tagFoot:v("#sFoot"),tagNote:v("#sNote"),
        docTitle:v("#sTitle")||DEF.docTitle,docSub:v("#sSub"),docPrefix:v("#sPre")||"EQ",sig:[0,1,2,3].map(k=>v("#sSig"+k)||DEF.sig[k]),
        contacts,contactNote:v("#sCtNote"),accent,colTime:el.querySelector("#sCT").checked,colNote:el.querySelector("#sCN").checked,colCat:el.querySelector("#sCC").checked});
      close();render();if(lineUI)lineUI.reload();toast("บันทึกการตั้งค่าแล้ว");};
  }});
}
document.addEventListener("click",e=>{const x=e.target.closest("[data-set],[data-go],[data-copy]");if(!x||x.closest(".sheet"))return;
  if(x.dataset.set){if(x.dataset.set==="codes")openCodes();else openSettings(x.dataset.set);return;}
  if(x.dataset.go){setTab(x.dataset.go);return;}
  if(x.dataset.copy){const u=location.origin+location.pathname.replace(/\/[^/]*$/,"/")+x.dataset.copy;
    const ok=()=>toast("คัดลอกลิงก์แล้ว ส่งให้ลูกค้าได้เลย");
    (navigator.clipboard?navigator.clipboard.writeText(u):Promise.reject()).then(ok,()=>{if(navigator.share)navigator.share({url:u}).catch(()=>{});else toast(u);});}
});
const THK="gear-theme";
function applyTheme(v){v=v||(()=>{try{return localStorage.getItem(THK)||"auto";}catch(e){return"auto";}})();
  if(v==="auto")document.documentElement.removeAttribute("data-theme");else document.documentElement.setAttribute("data-theme",v);
  $$("#themeSeg [data-th]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.th===v));}
$("#themeSeg").addEventListener("click",e=>{const b=e.target.closest("[data-th]");if(!b)return;try{localStorage.setItem(THK,b.dataset.th);}catch(err){}applyTheme(b.dataset.th);});
applyTheme();
$("#pCard").onclick=()=>askName(true);
$$("#lStyle button").forEach(b=>b.onclick=()=>{setST({lblStyle:b.dataset.st});renderLabels();});
$("#oCat").onchange=e=>{setST({showCat:e.target.checked});renderLabels();};
$("#oFoot").onchange=e=>{setST({showFoot:e.target.checked});renderLabels();};

/* ---------- formal label ---------- */
const SF=(px,w)=>`${w||700} ${Math.max(6,Math.round(px))}px "Sarabun","Noto Sans Thai",Tahoma,sans-serif`;
const MF=px=>`700 ${Math.max(6,Math.round(px))}px "JetBrains Mono",ui-monospace,monospace`;
function fitText(ctx,text,maxW,size,fontFn,min){let s=size;ctx.font=fontFn(s);while(s>min&&ctx.measureText(text).width>maxW){s-=1;ctx.font=fontFn(s);}return s;}
function clip1(ctx,t,maxW){t=String(t);if(ctx.measureText(t).width<=maxW)return t;while(t.length>1&&ctx.measureText(t+"…").width>maxW)t=t.slice(0,-1);return t+"…";}
function formalSize(z){if(z.niim||z.hMM)return z;return{wMM:z.wMM,hMM:Math.round(z.wMM*(lType==="bar"?.62:.6))};}
async function formalPng(item,type,sz){
  await loadFonts();try{await document.fonts.load('700 20px "Sarabun"',"กA");await document.fonts.load('800 20px "Sarabun"',"กA");}catch(e){}
  const t=ST(),logo=await getLogo(),f=formalSize(sz);
  let dpmm=sz.niim?NIIM_DPMM(sz.niim):300/25.4;if(!sz.niim&&f.wMM*dpmm<800)dpmm=800/f.wMM;
  const W=Math.round(f.wMM*dpmm),H=Math.round(f.hMM*dpmm);
  const c=document.createElement("canvas");c.width=W;c.height=H;const ctx=c.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,W,H);ctx.fillStyle="#000";ctx.textBaseline="alphabetic";
  const pad=Math.max(6,Math.round(Math.min(W,H)*.05)),org=orgName(),cat=item.cat||"อื่น ๆ";
  const rule=(y,th)=>ctx.fillRect(pad,Math.round(y),W-pad*2,Math.max(1,Math.round(th)));
  if(W/H>2.2){
    if(type==="qr"){
      const box=H-pad*2;drawQR(ctx,item.code,pad,pad,box);
      const tx=Math.round(pad+box+pad*.8),tw=W-tx-pad/2;
      const os=fitText(ctx,org,tw,H*.17,s=>SF(s,800),8);
      const cs=fitText(ctx,item.code,tw,H*.27,MF,8);
      const ns=fitText(ctx,item.name,tw,H*.19,s=>SF(s,700),8);
      const tot=os*1.15+cs*1.1+ns*1.15;let y=(H-tot)/2;
      ctx.font=SF(os,800);ctx.fillText(org,tx,y+os);y+=os*1.15;
      ctx.font=MF(cs);ctx.fillText(item.code,tx,y+cs*.95);y+=cs*1.1;
      ctx.font=SF(ns,700);ctx.fillText(clip1(ctx,item.name,tw),tx,y+ns);
    }else{
      const ts=Math.max(9,Math.round(H*.19));
      drawBar(ctx,item.code,pad*1.5,pad/2,W-pad*3,H-pad-ts*1.25);
      ctx.font=MF(ts);ctx.textAlign="left";ctx.fillText(item.code,pad,H-pad/2-ts*.15);
      const cw=ctx.measureText(item.code).width;ctx.font=SF(ts*.9,700);ctx.textAlign="right";
      ctx.fillText(clip1(ctx,org,W-pad*3-cw),W-pad,H-pad/2-ts*.15);ctx.textAlign="left";
    }
  }else if(H/W>1.15){
    // portrait formal (e.g. 50x80)
    const u=W;let y=pad*.8;
    if(logo){const lh=Math.round(u*.14),lw=Math.min(Math.round(logo.width*lh/logo.height),W-pad*2);ctx.drawImage(logo,(W-lw)/2,y,lw,lh);y+=lh+u*.03;}
    const os=fitText(ctx,org,W-pad*2,u*.085,s=>SF(s,800),8);ctx.font=SF(os,800);ctx.textAlign="center";ctx.fillText(org,W/2,y+os);y+=os*1.25;
    if(t.tagHead){const hs=fitText(ctx,t.tagHead,W-pad*2,u*.058,s=>SF(s,700),7);ctx.font=SF(hs,700);ctx.fillText(t.tagHead,W/2,y+hs);y+=hs*1.3;}
    rule(y,Math.max(2,u*.012));y+=u*.04;
    let fy=H;
    if(t.showFoot&&(t.tagFoot||t.tagNote)){
      const fs=Math.round(u*.05);ctx.font=SF(fs,600);const ft=fillVars(t.tagFoot);const fl=ft?wrapLines(ctx,ft,W-pad*2,2):[];
      const fh=(fl.length+(t.tagNote?1:0))*fs*1.25+u*.03;fy=H-pad*.6-fh;rule(fy,Math.max(1,u*.006));
      let yy=fy+u*.03;fl.forEach(l=>{ctx.fillText(l,W/2,yy+fs);yy+=fs*1.25;});
      if(t.tagNote){ctx.font=SF(fs,700);ctx.fillText(t.tagNote,W/2,yy+fs);}
    }
    const ls=fitText(ctx,"เลขทรัพย์สิน / ASSET NO.",W-pad*2,u*.05,s=>SF(s,600),7);
    const cs=fitText(ctx,item.code,W-pad*2,u*.12,MF,8);
    let ns=Math.round(u*.075);ctx.font=SF(ns,700);const lines=wrapLines(ctx,item.name,W-pad*2,2);
    const ks=t.showCat?Math.round(u*.05):0;
    const textH=ls*1.25+cs*1.15+lines.length*ns*1.18+(ks?ks*1.35:0);
    const avail=fy-u*.04-textH-y;
    if(type==="qr"){const box=Math.max(40,Math.min(W-pad*2.4,avail));drawQR(ctx,item.code,(W-box)/2,y+(avail-box)/2,box);}
    else{const bh=Math.max(30,Math.min(avail,u*.5));drawBar(ctx,item.code,pad*1.2,y+(avail-bh)/2,W-pad*2.4,bh);}
    y+=avail+u*.02;
    ctx.font=SF(ls,600);ctx.fillText("เลขทรัพย์สิน / ASSET NO.",W/2,y+ls);y+=ls*1.25;
    ctx.font=MF(cs);ctx.fillText(item.code,W/2,y+cs*.92);y+=cs*1.15;
    ctx.font=SF(ns,700);lines.forEach(l=>{ctx.fillText(l,W/2,y+ns);y+=ns*1.18;});
    if(ks){ctx.font=SF(ks,600);ctx.fillText(clip1(ctx,"หมวด: "+cat,W-pad*2),W/2,y+ks*1.1);}
    ctx.textAlign="left";
  }else{
    // header
    const hh=Math.round(H*.17);let x=pad;
    if(logo){const lh=Math.round(hh*.85),lw=Math.min(Math.round(logo.width*lh/logo.height),W*.3);ctx.drawImage(logo,pad,Math.round(pad*.6+(hh-lh)/2),lw,lh);x+=lw+pad*.6;}
    const ubw=item.unit?Math.round(hh*1.05+pad*.5):0;const headR=t.tagHead||"";ctx.font=SF(hh*.42,700);const hrw=(headR?ctx.measureText(headR).width:0)+ubw;
    const os=fitText(ctx,org,W-x-pad-hrw-pad,hh*.68,s=>SF(s,800),8);
    const by=pad*.6+hh*.8;ctx.font=SF(os,800);ctx.fillText(org,x,by);
    if(headR){ctx.font=SF(hh*.42,700);ctx.textAlign="right";ctx.fillText(headR,W-pad-ubw,by);ctx.textAlign="left";}
    const ry=pad*.6+hh+H*.01;rule(ry,Math.max(2,H*.014));
    // footer
    let fy=H;
    if(t.showFoot&&(t.tagFoot||t.tagNote)){
      const fh=Math.round(H*.12);fy=H-pad*.6-fh;rule(fy,Math.max(1,H*.006));
      const fs=Math.round(fh*.62),note=t.tagNote||"";ctx.font=SF(fs,600);const nw=note?ctx.measureText(note).width:0;
      const ft=fillVars(t.tagFoot);const fs2=fitText(ctx,ft,W-pad*2-nw-pad,fs,s=>SF(s,600),7);
      ctx.font=SF(fs2,600);ctx.fillText(ft,pad,fy+fh*.85);
      if(note){ctx.font=SF(fs,600);ctx.textAlign="right";ctx.fillText(note,W-pad,fy+fh*.85);ctx.textAlign="left";}
    }
    const top=ry+H*.04,bot=fy-H*.03,mh=bot-top;
    if(type==="qr"){
      const box=Math.min(mh,W*.45);const q=drawQR(ctx,item.code,pad,top+(mh-box)/2,box);
      const tx=Math.round(pad+box+pad*1.2),tw=W-tx-pad;
      const ls=fitText(ctx,"เลขทรัพย์สิน / ASSET NO.",tw,H*.058,s=>SF(s,600),7);
      const cs=fitText(ctx,item.code,tw,H*.15,MF,8);
      let ns=Math.round(H*.085);ctx.font=SF(ns,700);let lines=wrapLines(ctx,item.name,tw,2);
      const ks=Math.round(H*.058);
      const tot=ls*1.2+cs*1.1+lines.length*ns*1.15+(t.showCat?ks*1.3:0);
      let y=top+(mh-tot)/2;
      ctx.font=SF(ls,600);ctx.fillText("เลขทรัพย์สิน / ASSET NO.",tx,y+ls);y+=ls*1.2;
      ctx.font=MF(cs);ctx.fillText(item.code,tx,y+cs*.9);y+=cs*1.1;
      ctx.font=SF(ns,700);lines.forEach(l=>{ctx.fillText(l,tx,y+ns);y+=ns*1.15;});
      if(t.showCat){ctx.font=SF(ks,600);ctx.fillText(clip1(ctx,"หมวด: "+cat,tw),tx,y+ks*1.1);}
    }else{
      const ks=t.showCat?Math.round(H*.058):0,cs=Math.round(H*.12);
      const bh=mh-cs*1.25-(ks?ks*1.4:0);
      drawBar(ctx,item.code,pad*1.5,top,W-pad*3,bh);
      let y=top+bh+cs*1.1;ctx.font=MF(cs);ctx.fillText(item.code,pad,y);
      const cw=ctx.measureText(item.code).width;
      const ns=fitText(ctx,item.name,W-pad*3-cw,H*.08,s=>SF(s,700),7);ctx.font=SF(ns,700);ctx.textAlign="right";ctx.fillText(clip1(ctx,item.name,W-pad*3-cw),W-pad,y);ctx.textAlign="left";
      if(ks){ctx.font=SF(ks,600);ctx.fillText("หมวด: "+cat,pad,y+ks*1.35);}
    }
  }
  if(item.unit){// เลขชิ้น: กล่องดำมุมขวาบน
    const bs=W/H>2.2?Math.round(H*.42):W/H>1.15?Math.round(H*.17*1.05):Math.round(W*.2),bx=W-bs-Math.round(pad*.5),by=Math.round(pad*.5),r=Math.round(bs*.18);
    ctx.fillStyle="#000";ctx.beginPath();ctx.moveTo(bx+r,by);ctx.arcTo(bx+bs,by,bx+bs,by+bs,r);ctx.arcTo(bx+bs,by+bs,bx,by+bs,r);ctx.arcTo(bx,by+bs,bx,by,r);ctx.arcTo(bx,by,bx+bs,by,r);ctx.fill();
    ctx.fillStyle="#fff";ctx.textAlign="center";ctx.textBaseline="middle";ctx.font=MF(Math.round(bs*(String(item.unit).length>1?.55:.72)));ctx.fillText(String(item.unit),bx+bs/2,by+bs/2+bs*.04);ctx.textAlign="left";ctx.textBaseline="alphabetic";ctx.fillStyle="#000";}
  if(sz.niim){const im=ctx.getImageData(0,0,W,H),d=im.data;for(let k=0;k<d.length;k+=4){const v=(d[k]*299+d[k+1]*587+d[k+2]*114)/1000<150?0:255;d[k]=d[k+1]=d[k+2]=v;d[k+3]=255;}ctx.putImageData(im,0,0);}
  return await new Promise(r=>c.toBlob(r,"image/png"));
}

/* ---------- formal check-out / check-in document ---------- */
const thDate=ts=>new Date(ts).toLocaleDateString("th-TH",{day:"numeric",month:"short",year:"numeric"});
function docRows(j,t){
  const items=liveItems(j),rows=[];let n=0;
  if(t.colCat){const g={};items.forEach(i=>(g[i.cat||"อื่น ๆ"]||=[]).push(i));
    Object.keys(g).sort((a,b)=>a.localeCompare(b,"th")).forEach(c=>{rows.push({cat:c,count:g[c].length});g[c].forEach(i=>rows.push({i,n:++n}));});}
  else items.forEach(i=>rows.push({i,n:++n}));
  return{rows,items};
}
function buildDocPages(meta){
  const t=ST(),j=job(),{rows,items}=docRows(j,t);
  const out=items.filter(i=>itDone(j,"out",i)).length,inn=items.filter(i=>itDone(j,"in",i)).length,miss=items.filter(i=>itDone(j,"out",i)&&!itDone(j,"in",i)).length;
  const RH=27,CH=21,PAGE=1123,TOP=50,BOTTOM=48,HEAD1=250,HEAD2=78,THEAD=42,SIG=250;
  const pages=[];let cur=[],used=0,cap=PAGE-TOP-BOTTOM-HEAD1-THEAD;
  rows.forEach((r,k)=>{const h=r.cat?CH:RH;const needNext=r.cat?RH:0;
    if(used+h+needNext>cap){pages.push(cur);cur=[];used=0;cap=PAGE-TOP-BOTTOM-HEAD2-THEAD;}
    cur.push(r);used+=h;});
  if(used+SIG>cap&&cur.length){let move=[],k=Math.min(4,cur.length-1);
    while(k-->0){const r=cur.pop();move.unshift(r);}
    while(cur.length&&cur[cur.length-1].cat)move.unshift(cur.pop());
    pages.push(cur);cur=move;}
  pages.push(cur);
  const docNo=(t.docPrefix||"EQ")+"-"+new Date().toISOString().slice(2,10).replace(/-/g,"")+"-"+String(S.jobs.length-S.jobs.indexOf(j)).padStart(2,"0");
  const tm=ts=>t.colTime&&ts?" "+new Date(ts).toLocaleTimeString("th-TH",{hour:"2-digit",minute:"2-digit"}):"";
  const box=on=>`<span class="d-bx">${on?"✓":""}</span>`;
  const nCols=4+1+(t.colNote?1:0);
  const head=(first,p)=>`<div class="d-top"><div class="d-org">${t.logo?`<img src="${t.logo}" alt="">`:""}<div><b>${esc(orgName())}</b><span>${esc(t.dept)}</span></div></div>
    <div class="d-doc"><b>เลขที่เอกสาร ${esc(docNo)}</b><br>วันที่พิมพ์ ${thDate(Date.now())}<br>หน้า ${p}/${pages.length}</div></div>
    ${first?`<h1>${esc(t.docTitle)}</h1>${t.docSub?`<div class="d-sub">${esc(t.docSub)}</div>`:""}
    <div class="d-meta"><div><b>ชื่องาน</b><span>${esc(j.name)}</span></div><div><b>วันที่ถ่ายทำ</b><span>${esc(meta.date)}</span></div>
    <div><b>สถานที่</b><span>${esc(meta.place)}</span></div><div><b>ผู้รับผิดชอบ</b><span>${esc(meta.owner)}</span></div></div>`:`<div class="d-cont">${esc(t.docTitle)} (ต่อ) — ${esc(j.name)}</div>`}`;
  const table=rs=>rs.length?`<table><thead><tr><th style="width:9mm">ลำดับ</th><th style="width:23mm">รหัส</th><th>รายการอุปกรณ์</th><th style="width:${t.colTime?22:15}mm">ออกกอง${t.colTime?"<br><small>เวลา</small>":""}</th><th style="width:${t.colTime?22:15}mm">เก็บกลับ${t.colTime?"<br><small>เวลา</small>":""}</th>${t.colNote?`<th style="width:30mm">หมายเหตุ / สภาพ</th>`:""}</tr></thead><tbody>${
    rs.map(r=>r.cat?`<tr class="d-cat"><td colspan="${nCols}">${esc(r.cat)} (${r.count})</td></tr>`:
    `<tr><td class="d-c">${r.n}</td><td class="d-code">${esc(r.i.code)}</td><td>${esc(r.i.name)}</td><td class="d-c">${box(j.out[r.i.id])}${tm(j.out[r.i.id])}</td><td class="d-c">${box(j.in[r.i.id])}${tm(j.in[r.i.id])}</td>${t.colNote?`<td>${j.out[r.i.id]&&!j.in[r.i.id]?"ยังไม่คืน":""}</td>`:""}</tr>`).join("")}</tbody></table>`:"";
  const sig=`<div class="d-sum"><span><b>รวม</b> ${items.length} รายการ</span><span><b>ออกกอง</b> ${out} / ${items.length}</span><span><b>เก็บกลับ</b> ${inn} / ${items.length}</span><span><b>ยังไม่กลับ</b> ${miss} รายการ</span></div>
    <div class="d-sig"><div><h3>ตอนออกกอง</h3>${[0,1].map(k=>`<div class="d-sl"><i></i><span>${esc(t.sig[k])} (.................................)</span></div>`).join("")}<div class="d-dt">วันที่ ......../......../........ เวลา ............</div></div>
    <div><h3>ตอนเก็บกลับ</h3>${[2,3].map(k=>`<div class="d-sl"><i></i><span>${esc(t.sig[k])} (.................................)</span></div>`).join("")}<div class="d-dt">วันที่ ......../......../........ เวลา ............</div></div></div>`;
  const css=`<style>.d-pg{width:794px;height:1123px;padding:${TOP}px 53px ${BOTTOM}px;box-sizing:border-box;display:flex;flex-direction:column;background:#fff;color:#000;font-family:Sarabun,sans-serif;font-size:14px;line-height:1.35}
  .d-top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:10px}
  .d-org{display:flex;gap:10px;align-items:center}.d-org img{height:44px;max-width:120px;object-fit:contain}.d-org b{font-size:17px;display:block;font-weight:700}.d-org span{font-size:13px;color:#333}
  .d-doc{text-align:right;font-size:12.5px;line-height:1.5}.d-doc b{font-size:13px}
  h1{text-align:center;font-size:21px;margin:12px 0 0;font-weight:700}.d-sub{text-align:center;font-size:13px;color:#333;margin-bottom:12px}
  .d-cont{font-size:14px;font-weight:600;margin:10px 0 8px}
  .d-meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px;font-size:14px;margin-bottom:12px}.d-meta div{display:flex;gap:8px}.d-meta b{white-space:nowrap}.d-meta span{flex:1;border-bottom:1px dotted #000;min-height:19px}
  table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:0.8px solid #000;padding:0 7px;vertical-align:middle}
  th{background:#e9e9e9;font-weight:700;text-align:center;height:40px;line-height:1.15}th small{font-weight:400;font-size:11px}
  tbody tr{height:${RH}px}tr.cat{height:${CH}px}.d-cat td{background:#f3f3f3;font-weight:700;font-size:12px}
  td.c{text-align:center;white-space:nowrap}td.code{font-family:"JetBrains Mono",monospace;font-size:11.5px;white-space:nowrap}
  .d-bx{display:inline-block;width:13px;height:13px;border:1.2px solid #000;vertical-align:-2px;text-align:center;line-height:12px;font-size:11px;font-weight:700}
  .d-sum{display:flex;gap:28px;font-size:14px;margin:12px 0 0}
  .d-sig{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:20px 44px;font-size:13.5px}.d-sig h3{font-size:14px;margin:0;border-bottom:1px solid #000;padding-bottom:3px}
  .d-sl{display:flex;flex-direction:column;align-items:center;margin-top:30px}.d-sl i{display:block;width:220px;border-bottom:1px dotted #000}.d-sl span{margin-top:4px}.d-dt{text-align:center;margin-top:8px}
  .d-ft{display:flex;justify-content:space-between;font-size:11px;color:#555;margin-top:14px;border-top:1px solid #aaa;padding-top:5px}</style>`;
  return{docNo,css,html:pages.map((rs,k)=>`<div class="d-pg">${head(k===0,k+1)}${table(rs)}${k===pages.length-1?sig:""}<div class="d-ft" style="${k===pages.length-1?"":"margin-top:auto"}"><span>${esc(orgName())}</span><span>${esc(docNo)} · หน้า ${k+1}/${pages.length}</span></div></div>`)};
}
async function renderDoc(meta,fmt,btn,preview){
  if(!window.html2canvas){toast("โหลดตัวสร้างเอกสารไม่สำเร็จ ลองเปิดหน้านี้ใหม่");return;}
  try{await Promise.all(['400 14px "Sarabun"','700 14px "Sarabun"','700 12px "JetBrains Mono"'].map(f=>document.fonts.load(f,"กA1")));}catch(e){}
  const d=buildDocPages(meta);
  const stage=document.createElement("div");stage.id="docStage";stage.innerHTML=d.css+d.html.join("");document.body.appendChild(stage);
  const canvases=[];
  try{
    const pgs=stage.querySelectorAll(".d-pg");
    for(let k=0;k<pgs.length;k++){if(btn)btn.textContent="กำลังสร้างหน้า "+(k+1)+"/"+pgs.length;
      canvases.push(await html2canvas(pgs[k],{scale:preview?1.5:3,backgroundColor:"#ffffff",logging:false,useCORS:true}));}
  }finally{stage.remove();}
  if(preview)return canvases.map(cv=>cv.toDataURL("image/jpeg",.85));
  const name=(d.docNo+"_"+fname(job().name));
  if(fmt==="pdf"&&window.jspdf){
    const pdf=new window.jspdf.jsPDF({unit:"mm",format:"a4",compress:true});
    canvases.forEach((cv,k)=>{if(k)pdf.addPage();pdf.addImage(cv.toDataURL("image/jpeg",.92),"JPEG",0,0,210,297);});
    await saveFile(name+".pdf",pdf.output("blob"));
  }else{
    const blobs=await Promise.all(canvases.map(cv=>new Promise(r=>cv.toBlob(r,"image/png"))));
    if(blobs.length===1)await saveFile(name+".png",blobs[0]);
    else if(window.JSZip){const z=new JSZip();blobs.forEach((b,k)=>z.file(name+"_p"+(k+1)+".png",b));await saveFile(name+".zip",await z.generateAsync({type:"blob"}));}
    else await saveFile(name+"_p1.png",blobs[0]);
  }
}
$("#docBtn").onclick=()=>{
  const j=job(),m=j.meta||{};
  sheet({html:`<h3>พิมพ์ใบเบิก–คืน</h3><p>งาน ${esc(j.name)} · ${jobItems(j).length} รายการ</p>
    <label class="f">วันที่ถ่ายทำ<input type="text" id="dDate" value="${esc(m.date||(j.day?(j.dayEnd&&j.dayEnd>j.day?thDate(tsOf(j.day,"12:00"))+" – "+thDate(tsOf(j.dayEnd,"12:00")):thDate(tsOf(j.day,"12:00"))):thDate(j.created||Date.now())))}"></label>
    <label class="f">สถานที่<input type="text" id="dPlace" value="${esc(m.place||"")}" placeholder="เว้นว่างไว้เขียนเองได้"></label>
    <label class="f">ผู้รับผิดชอบ<input type="text" id="dOwner" value="${esc(m.owner||"")}" placeholder="เว้นว่างไว้เขียนเองได้"></label>
    <div class="mode" id="dFmt"><button data-f="pdf" aria-pressed="true">PDF</button><button data-f="png" aria-pressed="false">รูป PNG</button></div>
    <button class="btn line sm admin-only" id="dSet">ตั้งค่าหัวกระดาษ โลโก้ ช่องเซ็น</button>
    <button class="btn soft" id="dPv">ดูตัวอย่างก่อนบันทึก</button>
    <div class="docprev" id="dPrev" hidden></div>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึกเอกสาร</button></div>`,
  bind:(el,close)=>{
    let fmt="pdf";el.querySelectorAll("#dFmt button").forEach(b=>b.onclick=()=>{fmt=b.dataset.f;el.querySelectorAll("#dFmt button").forEach(x=>x.setAttribute("aria-pressed",x===b));});
    el.querySelector("#dSet").onclick=()=>{close();openSettings();};
    const metaOf=()=>{const v=id=>el.querySelector(id).value.trim();return{date:v("#dDate"),place:v("#dPlace"),owner:v("#dOwner")};};
    el.querySelector("#dPv").onclick=async e=>{const b=e.currentTarget,t=b.textContent;b.disabled=true;
      try{const imgs=await renderDoc(metaOf(),fmt,b,true);const pv=el.querySelector("#dPrev");pv.hidden=false;
        pv.innerHTML=imgs.map((u,k)=>`<figure><img src="${u}" alt="หน้า ${k+1}"><figcaption>หน้า ${k+1}/${imgs.length}</figcaption></figure>`).join("");
        pv.scrollIntoView({behavior:"smooth",block:"start"});}
      catch(err){toast("สร้างตัวอย่างไม่สำเร็จ");}
      b.textContent="อัปเดตตัวอย่าง";b.disabled=false;};
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector('[data-v="1"]').onclick=async e=>{
      const v=id=>el.querySelector(id).value.trim(),meta={date:v("#dDate"),place:v("#dPlace"),owner:v("#dOwner")};
      j.meta=meta;save();const b=e.currentTarget;b.disabled=true;
      try{await renderDoc(meta,fmt,b);}catch(err){toast("สร้างเอกสารไม่สำเร็จ");}
      close();
    };
  }});
};

/* ================= LOANS, CALENDAR, BORROWER FORM ================= */
let borrowerMode=false;
if(!Array.isArray(S.loans))S.loans=[];
const pad2=n=>String(n).padStart(2,"0");
const dstr=d=>d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
const today=()=>dstr(new Date());
const pd=s=>{const[a,b,c]=String(s).split("-").map(Number);return new Date(a,b-1,c);};
const addD=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return dstr(d);};
const fD=s=>s?pd(s).toLocaleDateString("th-TH",{day:"numeric",month:"short"}):"";
const dRange=(a,b)=>!a?"":(!b||b===a?fD(a):fD(a)+" – "+fD(b));
const ovl=(a1,a2,b1,b2)=>a1<=b2&&b1<=a2;
const loans=()=>(S.loans||(S.loans=[]));
const ACTIVE=["approved","out"];
const LSTAT={pending:["รออนุมัติ","wait"],approved:["อนุมัติแล้ว รอรับของ","blue"],out:["ยืมอยู่","wait"],returned:["คืนแล้ว","ok"],rejected:["ไม่อนุมัติ","miss"]};
const tsOf=(d,t)=>{if(!d)return NaN;const[a,b,c]=String(d).slice(0,10).split("-").map(Number);const[h,m]=String(t||"00:00").split(":").map(Number);return new Date(a,b-1,c,h||0,m||0).getTime();};
const lFrom=l=>tsOf(l.from,l.fromT||"00:00"),lTo=l=>tsOf(l.to,l.toT||"23:59");
const jEnd=j=>j.dayEnd&&j.dayEnd>=j.day?j.dayEnd:j.day;
const jFrom=j=>tsOf(j.day,j.callT||"00:00"),jTo=j=>tsOf(jEnd(j),j.wrapT||"23:59");
const isOver=l=>l.status==="out"&&!!l.to&&Date.now()>lTo(l);
const jobRange=j=>j.day?[j.day,jEnd(j)]:null;
const jobGear=j=>j.itemIds?j.itemIds.slice():Object.keys(j.out||{});
const itemName=id=>(S.items.find(i=>i.id===id)||{}).name||"(ลบแล้ว)";
const qtyOf=id=>Math.max(1,+((S.items.find(i=>i.id===id)||{}).qty)||1);
const xq=(m,id)=>{const n=+((m||{})[id])||1;return n>1?" ×"+n:"";};
const PREF={line:"LINE",email:"อีเมล",phone:"โทร"};
function contactKv(c){c=c||{};return (c.line?`<div><span>LINE</span><b>${esc(c.line)}</b></div>`:"")+(c.email?`<div><span>อีเมล</span><b>${esc(c.email)}</b></div>`:"")+(c.pref?`<div><span>สะดวกให้ติดต่อทาง</span><b>${esc(PREF[c.pref]||c.pref)}</b></div>`:"");}
const fT=ts=>{const d=new Date(ts);return pad2(d.getHours())+":"+pad2(d.getMinutes());};
const fDT=ts=>fD(dstr(new Date(ts)))+" "+fT(ts);
const tSpan=(a,b)=>dstr(new Date(a))===dstr(new Date(b))?fD(dstr(new Date(a)))+" "+fT(a)+"–"+fT(b):fDT(a)+" → "+fDT(b);
const durTxt=ms=>{let m=Math.round(Math.abs(ms)/60000);const d=Math.floor(m/1440);m-=d*1440;const h=Math.floor(m/60);m-=h*60;return [d?d+" วัน":"",h?h+" ชม.":"",(!d&&m)?m+" น.":""].filter(Boolean).join(" ")||"ไม่ถึง 1 นาที";};
const nowHM=()=>fT(Date.now());
function logE(l,k,extra){(l.log||(l.log=[])).push(Object.assign({k,at:Date.now(),by:(ME_NAME||ME_EMAIL||"")},extra||{}));}
function conflicts(itemId,a,b,skipLoan,skipCrew){
  if(typeof a==="string")a=tsOf(a,"00:00");if(typeof b==="string")b=tsOf(b,"23:59");
  const out=[],I0=S.items.find(i=>i.id===itemId);if(I0&&!okN(I0))out.push("ส่งซ่อมอยู่");if(!isFinite(a)||!isFinite(b))return out;
  loans().forEach(l=>{if(l.id!==skipLoan&&ACTIVE.includes(l.status)&&(l.items||[]).includes(itemId)){const x=lFrom(l),y=isOver(l)?Math.max(lTo(l),Date.now()):lTo(l);if(a<y&&x<b)out.push(tSpan(x,y)+" · ยืม: "+l.name);}});
  S.jobs.forEach(j=>{if(j.day&&jobGear(j).includes(itemId)){const x=jFrom(j),y=jTo(j);if(a<y&&x<b)out.push(tSpan(x,y)+" · งาน "+j.name);}});
  if(typeof CR!=="undefined"&&CR.jobs)crewGearConflicts(itemId,a,b,skipCrew).forEach(x=>out.push(x));
  return out;
}
function pendingReqs(){
  return reqRows.filter(r=>r.status==="pending").map(r=>({uid:r.id,rid:"",who:{name:r.name,phone:r.phone,org:r.org},req:{from:r.from_day,fromT:r.from_time||"09:00",to:r.to_day,toT:r.to_time||"18:00",items:r.items||[],note:r.note,org:r.org,createdAt:Date.parse(r.created_at)||0}}));
}
function updateAlerts(){
  const od=loans().filter(isOver),pr=pendingReqs().length,n=od.length+pr;
  const b=$("#calBadge");if(b){b.hidden=!n;b.textContent=n;}
  const cb=$("#crewBadge");if(cb&&typeof CR!=="undefined"){const m=CR.hires.length;cb.hidden=!m;cb.textContent=m;}
  const bn=$("#overdueBanner");if(bn){bn.hidden=!od.length;bn.textContent="เลยกำหนดคืน "+od.length+" รายการ";}
}
$("#overdueBanner").onclick=()=>setTab("cal");

/* ----- calendar ----- */
let calMonth=null,calSel=null;
function loanSpan(l){const a=lFrom(l);let b=lTo(l);if(l.status==="returned"&&l.returnedAt)b=l.returnedAt;else if(isOver(l))b=Math.max(b,Date.now());return[a,b];}
function dayEvents(ds){
  const d0=tsOf(ds,"00:00"),d1=d0+86400000,ev=[];
  S.jobs.forEach(j=>{if(!j.day)return;const a=jFrom(j),b=jTo(j);if(a<d1&&b>d0)ev.push({k:"job",j,a,b});});
  loans().forEach(l=>{if(l.status==="rejected"||!l.from)return;const[a,b]=loanSpan(l);if(a<d1&&b>d0)ev.push({k:"loan",l,a,b});});
  return ev.sort((x,y)=>x.a-y.a);
}
function renderCal(){
  const td=today();calSel=calSel||td;calMonth=calMonth||td.slice(0,7)+"-01";
  const od=loans().filter(isOver),pr=pendingReqs();let h="";
  if(od.length)h+=`<div class="alertgrp"><div class="gh">เลยกำหนดคืน</div><div class="agenda">${od.map(l=>agLoan(l)).join("")}</div></div>`;
  if(pr.length)h+=`<div class="alertgrp req"><div class="gh">คำขอรอตอบ</div><div class="agenda">${pr.map(p=>`<button class="ag" data-req="${esc(p.uid)}|${esc(p.rid)}"><i class="stripe" style="background:var(--orange)"></i><span class="t"><b>${esc(p.who.name||"ผู้ขอยืม")}</b><small>${p.req.fromT?tSpan(tsOf(p.req.from,p.req.fromT),tsOf(p.req.to,p.req.toT)):dRange(p.req.from,p.req.to)} · ${(p.req.items||[]).length} ชิ้น</small></span><span class="pill wait">รออนุมัติ</span></button>`).join("")}</div></div>`;
  $("#calAlerts").innerHTML=h;
  const m0=pd(calMonth);$("#calMonth").textContent=m0.toLocaleDateString("th-TH",{month:"long",year:"numeric"});
  const start=new Date(m0);start.setDate(1-m0.getDay());
  let g=["อา","จ","อ","พ","พฤ","ศ","ส"].map(w=>`<span class="wd">${w}</span>`).join("");
  for(let k=0;k<42;k++){const d=new Date(start);d.setDate(start.getDate()+k);const ds=dstr(d);
    const ev=dayEvents(ds),dots=[];
    if(ev.some(e=>e.k==="job"))dots.push("var(--blue)");
    if(ev.some(e=>e.k==="loan"&&!isOver(e.l)))dots.push("var(--orange)");
    if(ev.some(e=>e.k==="loan"&&isOver(e.l)))dots.push("var(--red)");
    g+=`<button class="cd${d.getMonth()!==m0.getMonth()?" out":""}${ds===td?" today":""}${ds===calSel?" sel":""}" data-d="${ds}"><span class="n">${d.getDate()}</span><span class="dots">${dots.map(c=>`<i style="background:${c}"></i>`).join("")}</span></button>`;}
  $("#calGrid").innerHTML=g;
  const ev=dayEvents(calSel);
  $("#calDayTitle").innerHTML=`<span>${pd(calSel).toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"long"})}</span><span>${ev.length?ev.length+" รายการ":""}</span>`;
  $("#calDay").innerHTML=ev.length?timelineHtml(calSel,ev):`<div class="empty"><p>ไม่มีงานหรือการยืมในวันนี้</p><button class="btn soft sm" id="emptyNew">บันทึกการยืมวันนี้</button></div>`;
  const tl=$("#calDay .tl2");if(tl&&tl.dataset.scroll)tl.scrollTop=+tl.dataset.scroll;
}
function timelineHtml(ds,ev){
  const d0=tsOf(ds,"00:00"),HP=46;
  const hrs=ev.map(e=>[(Math.max(e.a,d0)-d0)/3600000,(Math.min(e.b,d0+86400000)-d0)/3600000]);
  let h0=Math.max(0,Math.min(7,Math.floor(Math.min(...hrs.map(x=>x[0]))))),h1=Math.min(24,Math.max(20,Math.ceil(Math.max(...hrs.map(x=>x[1])))));
  // lanes
  const lanes=[];const pos=ev.map((e,k)=>{const s=hrs[k][0],t=Math.max(hrs[k][1],s+.5);let ln=lanes.findIndex(x=>x<=s);if(ln<0){ln=lanes.length;lanes.push(t);}else lanes[ln]=t;return{ln,s,t};});
  const n=Math.max(1,lanes.length);
  let g="";for(let h=h0;h<=h1;h++)g+=`<div class="hl" style="top:${(h-h0)*HP}px"><span>${pad2(h)}:00</span></div>`;
  const blocks=ev.map((e,k)=>{const p=pos[k],top=(p.s-h0)*HP,hgt=Math.max(30,(p.t-p.s)*HP-3);
    const cls=e.k==="job"?"job":isOver(e.l)?"over":e.l.status==="returned"?"done":"loan";
    const title=e.k==="job"?e.j.name:(e.l.name||"ผู้ยืม")+(isOver(e.l)?" · เลยกำหนด":"");
    const sub=e.k==="job"?`Call ${fT(e.a)} · Wrap ${fT(jTo(e.j))} · ${jobGear(e.j).length} ชิ้น`:`${tSpan(lFrom(e.l),lTo(e.l))} · ${(e.l.items||[]).length} ชิ้น`;
    return `<button class="tev ${cls}" ${e.k==="job"?`data-job="${e.j.id}"`:`data-loan="${e.l.id}"`} style="top:${top+1}px;height:${hgt}px;left:calc(52px + (100% - 58px) * ${p.ln}/${n});width:calc((100% - 58px) / ${n} - 3px)"><span class="tx"><b>${esc(title)}</b><small>${esc(sub)}</small></span></button>`;}).join("");
  const nowL=ds===today()?`<div class="nowl" style="top:${((Date.now()-d0)/3600000-h0)*HP}px"></div>`:"";
  const H=(h1-h0)*HP+12,scroll=ds===today()?Math.max(0,((Date.now()-d0)/3600000-h0-2)*HP):Math.max(0,(hrs[0][0]-h0-.5)*HP);
  return `<div class="tl2" data-scroll="${Math.round(scroll)}"><div class="tlin" style="height:${H}px">${g}${blocks}${nowL}</div></div>`;
}
function agJob(j){return `<button class="ag" data-job="${j.id}"><i class="stripe" style="background:var(--blue)"></i><span class="t"><b>${esc(j.name)}</b><small>งานถ่าย · ${tSpan(jFrom(j),jTo(j))} · ${jobGear(j).length} ชิ้น</small></span></button>`;}
function agLoan(l){const over=isOver(l),st=over?["เลย "+durTxt(Date.now()-lTo(l)),"miss"]:(LSTAT[l.status]||["",""]);
  return `<button class="ag" data-loan="${l.id}"><i class="stripe" style="background:${over?"var(--red)":l.status==="returned"?"var(--green)":"var(--orange)"}"></i><span class="t"><b>${esc(l.name||"ผู้ยืม")}</b><small>${tSpan(lFrom(l),lTo(l))} · ${(l.items||[]).length} ชิ้น${l.org?" · "+esc(l.org):""}</small></span><span class="pill ${st[1]}">${st[0]}</span></button>`;}
$("#calPrev").onclick=()=>{const d=pd(calMonth);d.setMonth(d.getMonth()-1);calMonth=dstr(d);renderCal();};
$("#calNext").onclick=()=>{const d=pd(calMonth);d.setMonth(d.getMonth()+1);calMonth=dstr(d);renderCal();};
$("#tab-cal").addEventListener("click",e=>{
  const cd=e.target.closest(".cd");if(cd){calSel=cd.dataset.d;if(cd.classList.contains("out"))calMonth=calSel.slice(0,7)+"-01";renderCal();return;}
  const lj=e.target.closest("[data-loan]");if(lj){loanDetail(loans().find(l=>l.id===lj.dataset.loan));return;}
  const jb=e.target.closest("[data-job]");if(jb){S.activeJob=jb.dataset.job;save();setTab("list");return;}
  const rq=e.target.closest("[data-req]");if(rq){reqDetail(rq.dataset.req.split("|")[0]);return;}
  if(e.target.id==="emptyNew"){newLoan(calSel);}
});
$("#newLoanBtn").onclick=()=>newLoan(calSel||today());

/* ----- item picker (shared by owner + borrower) ----- */
function pickerHtml(items,sel,from,to,skip,showWho){
  return items.map(i=>{const c=conflictsFor(i.id,from,to,skip);const on=sel.has(i.id);
    return `<button type="button" class="item${on?" done":""}${c.length?" busy":""}" data-pi="${i.id}" aria-pressed="${on}"><span class="box">${CHECK}</span><span class="t"><b>${esc(i.name)}</b><small${c.length?' class="warn"':""}>${c.length?(showWho?"ไม่ว่าง — "+esc(c[0]):"ไม่ว่างช่วงนี้"):esc(i.code)}</small></span></button>`;}).join("");
}
let conflictsFor=conflicts;

/* ----- signature pad ----- */
function sigPad(host){
  host.innerHTML=`<div class="sigpad"><canvas></canvas><span></span><button type="button" class="btn soft sm">ล้าง</button></div>`;
  const cv=host.querySelector("canvas"),ctx=cv.getContext("2d");let drawn=false,last=null;
  const fit=()=>{const r=cv.getBoundingClientRect();cv.width=Math.round(r.width*2);cv.height=Math.round(r.height*2);ctx.lineWidth=4.5;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#000";};
  requestAnimationFrame(fit);
  const pos=e=>{const r=cv.getBoundingClientRect();return[(e.clientX-r.left)*2,(e.clientY-r.top)*2];};
  cv.addEventListener("pointerdown",e=>{cv.setPointerCapture(e.pointerId);last=pos(e);drawn=true;ctx.beginPath();ctx.arc(last[0],last[1],2,0,7);ctx.fill();});
  cv.addEventListener("pointermove",e=>{if(!last)return;const p=pos(e);ctx.beginPath();ctx.moveTo(last[0],last[1]);ctx.lineTo(p[0],p[1]);ctx.stroke();last=p;});
  const up=()=>{last=null;};cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);
  host.querySelector("button").onclick=()=>{ctx.clearRect(0,0,cv.width,cv.height);drawn=false;};
  return{has:()=>drawn,png:()=>{const o=document.createElement("canvas");o.width=360;o.height=Math.round(360*cv.height/cv.width);const x=o.getContext("2d");x.drawImage(cv,0,0,o.width,o.height);return o.toDataURL("image/png");}};
}
async function saveSig(id,png){
  if(sb&&ready){try{await must(sb.from("signatures").upsert({loan_id:id,png}));return;}catch(e){toast("บันทึกลายเซ็นไม่สำเร็จ");}}
}
async function loadSig(id){
  if(!sb)return null;try{const{data}=await sb.from("signatures").select("png").eq("loan_id",id).maybeSingle();return data?data.png:null;}catch(e){return null;}
}

/* ----- new loan at the counter ----- */
function roundHM(ts){const d=new Date(ts);d.setMinutes(Math.ceil(d.getMinutes()/15)*15,0,0);return d;}
function dtFields(pfx,fromD,fromT,toD,toT){
  return `<div class="form dt2"><div class="r"><span>รับของ</span><span class="dtv"><input type="date" id="${pfx}F" value="${fromD}" aria-label="วันรับของ"><input type="time" id="${pfx}FT" value="${fromT}" step="900" aria-label="เวลารับของ"></span></div>
    <div class="r"><span>คืนของ</span><span class="dtv"><input type="date" id="${pfx}T" value="${toD}" aria-label="วันคืนของ"><input type="time" id="${pfx}TT" value="${toT}" step="900" aria-label="เวลาคืนของ"></span></div></div>
    <div class="quick" id="${pfx}Q"><button type="button" data-q="4h">ครึ่งวัน 4 ชม.</button><button type="button" data-q="10h">เต็มวัน 10 ชม.</button><button type="button" data-q="on">ข้ามคืน</button><button type="button" data-q="3d">3 วัน</button></div>
    <div class="dur" id="${pfx}D"><span>ระยะเวลายืม</span><span></span></div>`;
}
function bindDT(el,pfx,onChange){
  const g=id=>el.querySelector("#"+pfx+id);
  const upd=()=>{const a=tsOf(g("F").value,g("FT").value),b=tsOf(g("T").value,g("TT").value);const d=g("D");
    const ok=isFinite(a)&&isFinite(b)&&b>a;d.classList.toggle("bad",!ok);d.lastElementChild.textContent=ok?durTxt(b-a):"เวลาคืนต้องหลังเวลารับ";
    el.querySelectorAll("#"+pfx+"Q [data-q]").forEach(x=>x.classList.remove("on"));onChange&&onChange();};
  const setTo=ts=>{const d=new Date(ts);g("T").value=dstr(d);g("TT").value=fT(ts);};
  g("Q").onclick=e=>{const b=e.target.closest("[data-q]");if(!b)return;const a=tsOf(g("F").value,g("FT").value);if(!isFinite(a))return;
    const q=b.dataset.q;if(q==="4h")setTo(a+4*3600000);if(q==="10h")setTo(a+10*3600000);
    if(q==="on"){const d=new Date(a);d.setDate(d.getDate()+1);d.setHours(18,0,0,0);setTo(d.getTime());}
    if(q==="3d")setTo(a+3*86400000);upd();b.classList.add("on");};
  ["F","FT","T","TT"].forEach(k=>g(k).addEventListener("input",upd));upd();
  return()=>({from:g("F").value,fromT:g("FT").value,to:g("T").value,toT:g("TT").value,a:tsOf(g("F").value,g("FT").value),b:tsOf(g("T").value,g("TT").value)});
}
function newLoan(day){
  const now=roundHM(Date.now());const useToday=!day||day<=today();
  const fromD=useToday?dstr(now):day,fromT=useToday?fT(now.getTime()):"09:00";
  const end=new Date(tsOf(fromD,fromT)+86400000);
  let sel=new Set(),pad,getDT;
  sheet({html:`<h3>บันทึกการยืม</h3><p>ให้ผู้ยืมกรอกและเซ็นบนเครื่องนี้</p>
    <div class="gh">ผู้ยืม</div>
    <div class="form"><input type="text" id="lN" placeholder="ชื่อ–นามสกุล" aria-label="ชื่อผู้ยืม"><input type="text" id="lP" placeholder="เบอร์โทร" inputmode="tel" aria-label="เบอร์โทร"><input type="text" id="lO" placeholder="สังกัด / โปรเจกต์" aria-label="สังกัด"></div>
    <div class="gh">เวลา</div>
    ${dtFields("l",fromD,fromT,dstr(end),"18:00")}
    <div class="gh"><span>อุปกรณ์</span> <span id="lC"></span></div>
    <div class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="text" id="lS" placeholder="ค้นหาอุปกรณ์" aria-label="ค้นหาอุปกรณ์"></div>
    <div class="pick items" id="lI"></div>
    <div class="form"><input type="text" id="lNote" placeholder="หมายเหตุ (ไม่บังคับ)" aria-label="หมายเหตุ"></div>
    <div class="gh">ลายเซ็นผู้ยืม</div><div id="lSig"></div>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">ส่งมอบของ</button></div>`,
  bind:(el,close)=>{
    pad=sigPad(el.querySelector("#lSig"));
    const draw=()=>{if(!getDT)return;const q=el.querySelector("#lS").value.trim().toLowerCase();const t=getDT();
      el.querySelector("#lI").innerHTML=pickerHtml(S.items.filter(i=>!q||i.name.toLowerCase().includes(q)||i.code.toLowerCase().includes(q)),sel,t.a,t.b,null,true)||`<div class="empty"><p>ยังไม่มีอุปกรณ์</p></div>`;
      el.querySelector("#lC").textContent=sel.size?"เลือก "+sel.size+" ชิ้น":"";};
    getDT=bindDT(el,"l",draw);draw();
    el.querySelector("#lS").addEventListener("input",draw);
    el.querySelector("#lI").onclick=e=>{const b=e.target.closest("[data-pi]");if(!b)return;const id=b.dataset.pi;sel.has(id)?sel.delete(id):sel.add(id);draw();};
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector('[data-v="1"]').onclick=async()=>{
      const v=id=>el.querySelector(id).value.trim();const t=getDT();
      if(!v("#lN")){toast("ใส่ชื่อผู้ยืม");el.querySelector("#lN").focus();return;}
      if(!sel.size){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");return;}
      if(!isFinite(t.a)||!isFinite(t.b)||t.b<=t.a){toast("เวลาคืนต้องหลังเวลารับ");return;}
      const busy=[...sel].filter(i=>conflicts(i,t.a,t.b).length);
      if(busy.length&&!await confirmSheet(busy.length+" ชิ้นไม่ว่างช่วงนี้","ยืนยันจะให้ยืมซ้อนหรือไม่","ให้ยืมต่อ",false))return;
      const l={id:uid(),name:v("#lN"),phone:v("#lP"),org:v("#lO"),note:v("#lNote"),from:t.from,fromT:t.fromT,to:t.to,toT:t.toT,items:[...sel],status:"out",src:"counter",createdAt:Date.now(),outAt:Date.now(),hasSig:pad.has()};
      logE(l,"out",{sig:l.hasSig});
      if(l.hasSig)await saveSig(l.id,pad.png());
      loans().unshift(l);save();close();calSel=t.from;render();toast("บันทึกการยืมแล้ว");
    };
  }});
}

/* ----- loan detail ----- */
const LOGTH={request:"ส่งคำขอผ่านลิงก์",approve:"อนุมัติ",out:"ส่งมอบของ",ret:"รับคืนครบ",extend:"ขยายเวลา"};
function loanSteps(l){
  const log=(l.log||[]).slice();
  if(!log.length){if(l.src==="link")log.push({k:"request",at:l.createdAt});if(l.outAt)log.push({k:"out",at:l.outAt});if(l.returnedAt)log.push({k:"ret",at:l.returnedAt});}
  const rows=log.filter(x=>x.at).sort((a,b)=>a.at-b.at).map(x=>({cls:"",t:LOGTH[x.k]+(x.k==="out"&&(x.sig||l.hasSig)?" + เซ็นรับ":""),sub:x.k==="extend"?"กำหนดใหม่ "+fDT(tsOf(x.to,x.toT)):x.by?"โดย "+(NAMES[String(x.by).toLowerCase()]||x.by):"",at:fDT(x.at)}));
  if(l.status!=="returned"&&l.status!=="rejected"){
    const due=lTo(l),over=Date.now()>due;
    rows.push({cls:over&&l.status==="out"?"x":"p",t:"ครบกำหนดคืน",sub:over&&l.status==="out"?"ยังไม่คืน":"อีก "+durTxt(due-Date.now()),at:fDT(due)});
    rows.push({cls:"p",t:"รับคืน",sub:"รอดำเนินการ",at:"–"});
  }
  return rows.map(r=>`<div class="st ${r.cls}"><i></i><span class="t"><b>${esc(r.t)}</b>${r.sub?`<small>${esc(r.sub)}</small>`:""}</span><time>${r.at}</time></div>`).join("");
}
async function loanDetail(l){
  if(!l)return;
  const sig=l.hasSig?await loadSig(l.id):null;
  const due=lTo(l),now=Date.now();
  const cnt=l.status==="returned"?`<div class="count ok"><span>คืนแล้ว${l.returnedAt?" "+(l.returnedAt<=due?"ตรงเวลา":"ช้า "+durTxt(l.returnedAt-due)):""}</span><b>${l.returnedAt?fT(l.returnedAt):"✓"}</b></div>`
    :l.status==="rejected"?"":(now>due&&l.status==="out")?`<div class="count"><span>เลยกำหนดคืนมาแล้ว</span><b>${durTxt(now-due)}</b></div>`
    :`<div class="count soon"><span>${l.status==="approved"?"รอรับของ · เหลือเวลาถึงกำหนดคืน":"เหลือเวลาถึงกำหนดคืน"}</span><b>${durTxt(due-now)}</b></div>`;
  sheet({html:`<h3>${esc(l.name||"ผู้ยืม")}${l.org?` · ${esc(l.org)}`:""}</h3>
    ${cnt}
    <div class="kv"><div><span>เบอร์</span><b>${esc(l.phone||"–")}</b></div>${contactKv(l.contact)}<div><span>รับของ</span><b>${fDT(lFrom(l))}</b></div><div><span>กำหนดคืน</span><b>${fDT(due)}</b></div><div><span>ระยะเวลา</span><b>${durTxt(due-lFrom(l))}</b></div>${l.note?`<div><span>หมายเหตุ</span><b>${esc(l.note)}</b></div>`:""}</div>
    <div class="gh">ไทม์ไลน์</div><div class="steps">${loanSteps(l)}</div>
    <div class="gh">อุปกรณ์ ${(l.items||[]).length} ชิ้น</div>
    <div class="ilist">${(l.items||[]).map(id=>{const it=S.items.find(i=>i.id===id);return `<div><span>${esc(it?it.name:"(ลบแล้ว)")}${xq(l.qty,id)}</span><code>${esc(it?it.code:"")}</code></div>`;}).join("")}</div>
    ${l.reply?`<div class="gh">ข้อความถึงผู้ยืม</div><div class="kv"><div><b style="text-align:left">${esc(l.reply)}</b></div></div>`:""}
    ${sig?`<div class="gh">ลายเซ็นผู้ยืม</div><div class="sigimg"><img src="${sig}" alt="ลายเซ็น"></div>`:""}
    <div id="ldSig"></div>
    <div class="acts">${["approved","out"].includes(l.status)?`<button class="btn soft" data-a="ext">ขยายเวลา</button>`:""}${l.status==="approved"?`<button class="btn tape" data-a="out">ส่งมอบของแล้ว</button>`:""}${l.status==="out"?`<button class="btn tape" data-a="ret">รับคืนแล้ว</button>`:""}</div>
    <button class="btn soft wide" data-a="ck" style="margin-top:10px">สร้างเช็กลิสต์จากรายการนี้</button>
    <div class="acts"><button class="btn danger sm admin-only" data-a="del">ลบรายการนี้</button><button class="btn soft sm" data-a="close">ปิด</button></div>`,
  bind:(el,close)=>{
    let pad=null;
    if(l.status==="approved"&&!l.hasSig){const h=el.querySelector("#ldSig");h.insertAdjacentHTML("beforebegin",`<div class="gh">ให้ผู้ยืมเซ็นรับของ</div>`);pad=sigPad(h);}
    el.querySelectorAll("[data-a]").forEach(b=>b.onclick=async()=>{
      const a=b.dataset.a;l=loans().find(x=>x.id===l.id)||l;
      if(a==="close"){close();return;}
      if(a==="ck"){close();jobFromLoan(l);return;}
      if(a==="ext"){close();extendLoan(l);return;}
      if(a==="out"){l.status="out";l.outAt=Date.now();const s=!!(pad&&pad.has());if(s){l.hasSig=true;await saveSig(l.id,pad.png());}logE(l,"out",{sig:s});syncReq(l);}
      if(a==="ret"){l.status="returned";l.returnedOn=today();l.returnedAt=Date.now();logE(l,"ret");syncReq(l);}
      if(a==="del"){close();if(!await confirmSheet("ลบการยืมของ "+l.name+"?","","ลบ",true))return;S.loans=loans().filter(x=>x.id!==l.id);if(l.ref)syncReq(Object.assign({},l,{status:"rejected"}));save();render();return;}
      save();close();render();toast(a==="ret"?"รับคืนแล้ว":"ส่งมอบแล้ว");
    });
  }});
}
function extendLoan(l){
  const cur=lTo(l),base=Math.max(cur,Date.now()),nd=new Date(base+86400000);
  sheet({html:`<h3>ขยายเวลาคืน</h3><p>${esc(l.name)} · กำหนดเดิม ${fDT(cur)}</p>
    <div class="form dt2"><div class="r"><span>คืนใหม่</span><span class="dtv"><input type="date" id="xD" value="${dstr(nd)}" aria-label="วันคืนใหม่"><input type="time" id="xT" value="${l.toT||"18:00"}" step="900" aria-label="เวลาคืนใหม่"></span></div></div>
    <div class="quick" id="xQ"><button type="button" data-h="2">+2 ชม.</button><button type="button" data-h="4">+4 ชม.</button><button type="button" data-h="24">+1 วัน</button><button type="button" data-h="72">+3 วัน</button></div>
    <div class="dur" id="xInfo"><span>ยืมรวม</span><span></span></div>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึกเวลาใหม่</button></div>`,
  bind:(el,close)=>{
    const g=id=>el.querySelector(id),upd=()=>{const b=tsOf(g("#xD").value,g("#xT").value);const ok=isFinite(b)&&b>lFrom(l);g("#xInfo").classList.toggle("bad",!ok);g("#xInfo").lastElementChild.textContent=ok?durTxt(b-lFrom(l)):"เวลาไม่ถูกต้อง";};
    g("#xQ").onclick=e=>{const b=e.target.closest("[data-h]");if(!b)return;const t=base+(+b.dataset.h)*3600000;g("#xD").value=dstr(new Date(t));g("#xT").value=fT(t);upd();};
    ["#xD","#xT"].forEach(k=>g(k).addEventListener("input",upd));upd();
    g('[data-v="0"]').onclick=()=>close();
    g('[data-v="1"]').onclick=()=>{const b=tsOf(g("#xD").value,g("#xT").value);if(!isFinite(b)||b<=lFrom(l)){toast("เวลาไม่ถูกต้อง");return;}
      const L=loans().find(x=>x.id===l.id)||l;L.to=g("#xD").value;L.toT=g("#xT").value;logE(L,"extend",{to:L.to,toT:L.toT});save();close();render();toast("ขยายเวลาถึง "+fDT(b));};
  }});
}

/* ----- requests from the public borrow page ----- */
function startOwnerShared(){}
function scheduleCatalog(){}
async function syncReq(l){if(!l.ref||!l.ref.reqId||!sb)return;try{await must(sb.from("requests").update({status:l.status==="returned"?"returned":l.status,updated_at:new Date().toISOString()}).eq("id",l.ref.reqId));}catch(e){}}
function reqDetail(id){
  const d=reqRows.find(x=>x.id===id);if(!d)return;
  const items=d.items||[],qm=d.qty||{};const ra=tsOf(d.from_day,d.from_time||"09:00"),rb=tsOf(d.to_day,d.to_time||"18:00");const busy=items.filter(i=>conflicts(i,ra,rb).length);
  const alts=S.items.filter(i=>!items.includes(i.id)&&!conflicts(i.id,ra,rb).length);
  const altSel=new Set();
  sheet({html:`<h3>คำขอยืมจาก ${esc(d.name)}</h3>
    <div class="kv"><div><span>เบอร์</span><b>${esc(d.phone||"–")}</b></div>${contactKv(d.contact)}<div><span>สังกัด</span><b>${esc(d.org||"–")}</b></div><div><span>รับของ</span><b>${fDT(ra)}</b></div><div><span>คืนของ</span><b>${fDT(rb)}</b></div>${d.note?`<div><span>หมายเหตุ</span><b>${esc(d.note)}</b></div>`:""}</div>
    <div class="gh">อุปกรณ์ ${items.length} รายการ${busy.length?` · <span style="color:var(--orange)">ไม่ว่าง ${busy.length} รายการ</span>`:""}</div>
    <div class="ilist">${items.map(i=>{const c=conflicts(i,ra,rb);return `<div><span>${esc(itemName(i))}${xq(qm,i)}${qtyOf(i)>1?` <small style="color:var(--label2)">(${okQty(i)<qtyOf(i)?"ใช้ได้ "+okQty(i)+" จาก "+qtyOf(i):"มี "+qtyOf(i)})</small>`:""}</span>${c.length?`<small style="color:var(--orange)">${esc(c[0])}</small>`:""}</div>`;}).join("")}</div>
    <div class="gh">เหตุผล / ข้อความถึงผู้ยืม</div>
    <div class="qreply">${["พร้อมให้ยืม มารับตามเวลาได้เลย","ของไม่ว่างช่วงนี้","ติดงานถ่ายของทีม","ขอเอกสาร/มัดจำก่อนรับของ"].map(q=>`<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <textarea id="rqReply" placeholder="ผู้ยืมจะเห็นข้อความนี้ในหน้าขอยืม" style="min-height:70px"></textarea>
    ${alts.length?`<div class="gh">เสนอของที่ยืมได้แทน <span>ว่างช่วงนี้ ${alts.length} รายการ</span></div><div class="altpick">${alts.map(i=>`<button type="button" data-alt="${i.id}" aria-pressed="false">${esc(i.name)}</button>`).join("")}</div>`:""}
    <div class="acts"><button class="btn danger" data-a="no">ไม่อนุมัติ</button><button class="btn tape" data-a="ok">อนุมัติ</button></div>`,
  bind:(el,close)=>{
    const ta=el.querySelector("#rqReply");
    el.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>{ta.value=ta.value?ta.value.replace(/\s*$/,"")+" "+b.dataset.q:b.dataset.q;ta.focus();});
    el.querySelectorAll("[data-alt]").forEach(b=>b.onclick=()=>{const k=b.dataset.alt;altSel.has(k)?altSel.delete(k):altSel.add(k);b.setAttribute("aria-pressed",altSel.has(k));});
    el.querySelectorAll("[data-a]").forEach(b=>b.onclick=async()=>{
    const ok=b.dataset.a==="ok";const reply=ta.value.trim().slice(0,500),alt=[...altSel];
    if(!ok&&!reply&&!alt.length){toast("ใส่เหตุผลหรือเสนอของแทน ให้ผู้ยืมรู้");ta.focus();return;}
    b.disabled=true;
    try{await must(sb.from("requests").update({status:ok?"approved":"rejected",reply,alt,updated_at:new Date().toISOString()}).eq("id",id));}catch(e){toast(/reply|alt|column/i.test(e.message||"")?"ต้องรันไฟล์อัปเดตฐานข้อมูลก่อน (update-2)":"ตอบคำขอไม่สำเร็จ");b.disabled=false;return;}
    d.status=ok?"approved":"rejected";
    if(ok){const its=items.filter(i=>S.items.some(x=>x.id===i)),q={};its.forEach(i=>{if(+qm[i]>1)q[i]=+qm[i];});
      loans().unshift({id:"r_"+id,name:d.name,phone:d.phone,org:d.org||"",note:d.note||"",contact:d.contact||{},reply,qty:q,from:d.from_day,fromT:d.from_time||"09:00",to:d.to_day,toT:d.to_time||"18:00",log:[{k:"request",at:Date.parse(d.created_at)||Date.now()},{k:"approve",at:Date.now(),by:ME_NAME||ME_EMAIL}],items:its,status:"approved",src:"link",ref:{reqId:id},createdAt:Date.parse(d.created_at)||Date.now()});save();}
    close();render();toast(ok?"อนุมัติแล้ว":"แจ้งไม่อนุมัติแล้ว");
  });}});
}
try{$("#borrowLink").value=new URL("borrow.html",location.href).href.split("#")[0];}catch(e){}
$("#copyLink").onclick=async()=>{const v=$("#borrowLink").value;try{await navigator.clipboard.writeText(v);toast("คัดลอกลิงก์แล้ว");}catch(e){$("#borrowLink").select();toast("เลือกข้อความแล้ว กดคัดลอกเอง");}};

/* ----- team management (admin) ----- */
async function openTeam(){
  const[m,p]=await Promise.all([sb.from("members").select("*").order("email"),sb.from("profiles").select("*").order("email")]);
  if(m.error){toast("โหลดรายชื่อทีมไม่สำเร็จ");return;}
  const members=m.data||[],pend=(p.data||[]).filter(x=>x.role==="none");const PN={};(p.data||[]).forEach(x=>PN[x.email]=x);const who=x=>{const q=PN[x.email]||x;return q.nickname?`<b style="font-weight:600">${esc(q.nickname)}</b>${q.full_name?" "+esc(q.full_name):""}<small style="display:block;color:var(--label2);font-size:12px">${esc(x.email)}</small>`:esc(x.email);};
  const signed=new Set((p.data||[]).map(x=>x.email));
  sheet({html:`<h3>ทีมงานและสิทธิ์</h3>
    <p>Admin จัดการได้ทุกอย่าง · ทีมงานสแกน ยืม–คืน และสร้างงานได้ แต่แก้รายการอุปกรณ์ ตั้งค่า และลบข้อมูลไม่ได้</p>
    ${pend.length?`<div class="gh" style="color:var(--orange)">สมัครแล้ว รอให้สิทธิ์</div><div class="team">${pend.map(x=>`<div class="row" style="margin-bottom:6px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${who(x)}</span><button class="btn sm" data-grant="${esc(x.email)}">ให้สิทธิ์ทีมงาน</button></div>`).join("")}</div>`:""}
    <div class="gh">สมาชิก</div>
    <div class="team">${members.map(x=>`<div class="row" style="margin-bottom:6px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${who(x)}${signed.has(x.email)?"":`<small style="display:block;color:var(--label2);font-size:12px">ยังไม่ได้สมัคร</small>`}</span>
      <select data-role="${esc(x.email)}" aria-label="สิทธิ์ของ ${esc(x.email)}"><option value="staff" ${x.role==="staff"?"selected":""}>ทีมงาน</option><option value="admin" ${x.role==="admin"?"selected":""}>Admin</option></select>
      ${x.email===ME_EMAIL.toLowerCase()?"":`<button class="iconbtn" data-rm="${esc(x.email)}" aria-label="ลบ ${esc(x.email)}" style="color:var(--red)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`}</div>`).join("")}</div>
    <div class="gh">เพิ่มคนเข้าทีม</div>
    <div class="row" style="margin-bottom:8px"><input type="text" id="tNick" placeholder="ชื่อเล่น" aria-label="ชื่อเล่นสมาชิกใหม่"><input type="text" id="tFull" placeholder="ชื่อจริง (ไม่บังคับ)" aria-label="ชื่อจริงสมาชิกใหม่"></div><div class="row"><input type="text" id="tEmail" placeholder="อีเมล" inputmode="email" autocapitalize="off" aria-label="อีเมลสมาชิกใหม่"><select id="tRole" aria-label="สิทธิ์" style="width:auto;flex:none"><option value="staff">ทีมงาน</option><option value="admin">Admin</option></select></div>
    <button class="btn tape" id="tAdd">เพิ่มสมาชิก</button>
    <p style="font-size:13px">ให้เขาเปิดแอปแล้วกด "สมัครบัญชีใหม่" ด้วยอีเมลนี้ ระบบจะให้สิทธิ์อัตโนมัติ</p>
    <div class="acts"><button class="btn soft" data-v="0">ปิด</button></div>`,
  bind:(el,close)=>{
    const done=async(q,msg)=>{const{error}=await q;if(error){toast(error.message.includes("admin")?error.message:"ทำรายการไม่สำเร็จ");return;}toast(msg);close();openTeam();};
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector("#tAdd").onclick=()=>{const e=el.querySelector("#tEmail").value.trim().toLowerCase();if(!/^\S+@\S+\.\S+$/.test(e)){toast("อีเมลไม่ถูกต้อง");return;}const nk=el.querySelector("#tNick").value.trim(),fn=el.querySelector("#tFull").value.trim();done(sb.from("members").upsert(Object.assign({email:e,role:el.querySelector("#tRole").value},nk?{nickname:nk}:{},fn?{full_name:fn}:{})),"เพิ่ม "+(nk||e)+" แล้ว");};
    el.querySelectorAll("[data-grant]").forEach(b=>b.onclick=()=>done(sb.from("members").upsert({email:b.dataset.grant,role:"staff"}),"ให้สิทธิ์แล้ว"));
    el.querySelectorAll("[data-role]").forEach(s=>s.onchange=()=>done(sb.from("members").update({role:s.value}).eq("email",s.dataset.role),"เปลี่ยนสิทธิ์แล้ว"));
    el.querySelectorAll("[data-rm]").forEach(b=>b.onclick=async()=>{close();if(await confirmSheet("เอา "+b.dataset.rm+" ออกจากทีม?","เขาจะใช้แอปไม่ได้จนกว่าจะเพิ่มกลับ","เอาออก",true))done(sb.from("members").delete().eq("email",b.dataset.rm),"เอาออกแล้ว");else openTeam();});
  }});
}
$("#teamBtn").onclick=openTeam;

/* ----- PWA ----- */
if("serviceWorker" in navigator&&location.protocol==="https:"){const hadCtl=!!navigator.serviceWorker.controller;let rl=false;navigator.serviceWorker.addEventListener("controllerchange",()=>{if(hadCtl&&!rl){rl=true;location.reload();}});navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r=>{setInterval(()=>r.update().catch(()=>{}),30*60e3);document.addEventListener("visibilitychange",()=>{if(!document.hidden)r.update().catch(()=>{});});}).catch(()=>{});}

/* ----- boot ----- */
(async()=>{
  if(!sb){gate("config");return;}
  sb.auth.onAuthStateChange((ev,session)=>{if(ev==="SIGNED_IN"||ev==="SIGNED_OUT"||ev==="INITIAL_SESSION")onSession(session);});
})();

/* ---------- crew queue (หัวหน้างานจัดคิวทีม) ---------- */
var CR={crew:[],jobs:[],asg:[],hires:[],kits:[],loaded:false,missing:false};
let cwStart=null;const CW_DAYS=14;
const CPAL=["#007AFF","#34C759","#FF9500","#AF52DE","#FF2D55","#5AC8FA","#FFCC00","#8E8E93","#30B0C7","#A2845E"];
const ASG={pending:["รอตอบรับ","wait"],accepted:["รับงานแล้ว","ok"],declined:["ปฏิเสธ","miss"]};
const crewById=id=>CR.crew.find(c=>c.id===id);
function cjSpan(j){const a=tsOf(j.day,j.start_time||"00:00");let b=tsOf(j.day_end&&j.day_end>j.day?j.day_end:j.day,j.end_time||"23:59");if(b<=a)b+=86400000;return[a,b];}
const cjTeam=id=>CR.asg.filter(a=>a.job_id===id);
function crewBusy(cid,a,b,skip){return CR.jobs.filter(j=>j.id!==skip&&j.status!=="cancelled"&&CR.asg.some(x=>x.job_id===j.id&&x.crew_id===cid&&x.status!=="declined")).filter(j=>{const[x,y]=cjSpan(j);return a<y&&x<b;});}
const crewLink=c=>{try{return new URL("crew.html?t="+c.token,location.href).href;}catch(e){return "crew.html?t="+c.token;}};
async function loadCrew(){
  if(!sb||!ready)return;
  const since=addD(dstr(new Date()),-120);
  const[c,j,a,h,kk]=await Promise.all([sb.from("crew").select("*").order("sort").order("name"),sb.from("crew_jobs").select("*").or("day.gte."+since+",stage.neq.done").order("day"),sb.from("crew_assign").select("*"),sb.from("hire_requests").select("*").eq("status","pending").order("created_at"),sb.from("kits").select("*").order("sort").order("name")]);
  if(c.error){CR.missing=/crew|relation|schema cache|does not exist/i.test(c.error.message||"");CR.loaded=true;if(tab==="crew")renderCrew();return;}
  CR.missing=false;CR.crew=c.data||[];CR.jobs=j.data||[];CR.asg=a.data||[];CR.hires=h.error?[]:h.data||[];CR.kits=kk.error?[]:kk.data||[];CR.loaded=true;renderJobTeam();if(tab==="gear")renderKits();
  updateAlerts();if(tab==="crew")renderCrew();
}
let crewT=null;const scheduleCrew=()=>{clearTimeout(crewT);crewT=setTimeout(loadCrew,400);};
function renderCrew(){
  $("#crewNeedSql").hidden=!CR.missing;
  $$("#cwView [data-cv]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.cv===cwView));
  $("#cwQueue").hidden=cwView!=="queue";$("#crewBoard").hidden=cwView!=="board";if(cwView==="board"&&CR.loaded&&!CR.missing)renderBoard();
  try{$("#hireLink").value=new URL("hire.html",location.href).href.split("#")[0];}catch(e){}
  if(CR.missing||!CR.loaded){$("#crewGrid").innerHTML="";$("#crewUpcoming").innerHTML="";$("#crewList").innerHTML="";$("#hireBox").innerHTML="";return;}
  // pending hire requests
  $("#hireBox").innerHTML=CR.hires.length?`<div class="gh" style="color:var(--orange)"><span>คำขอจ้างงานรอตอบ</span><span>${CR.hires.length}</span></div><div class="agenda">${CR.hires.map(h=>`<button class="ag" data-hire="${h.id}"><i class="stripe" style="background:var(--orange)"></i><span class="t"><b>${esc(h.title||"งานจ้าง")} · ${esc(h.name)}</b><small>${tSpan(tsOf(h.day,h.start_time),tsOf(h.day_end,h.end_time))} · ${[(h.crew||[]).map(id=>esc((crewById(id)||{}).name||"?")).join(", "),Object.keys(h.items||{}).length?"อุปกรณ์ "+Object.keys(h.items).length+" รายการ":""].filter(Boolean).join(" · ")}</small></span><span class="pill wait">รอตอบ</span></button>`).join("")}</div>`:"";
  // timeline
  if(!cwStart)cwStart=dstr(new Date());
  const days=Array.from({length:CW_DAYS},(_,k)=>addD(cwStart,k)),today=dstr(new Date());
  $("#cwRange").textContent=fD(days[0])+" – "+fD(days[CW_DAYS-1]);
  const crew=CR.crew.filter(c=>c.active);
  if(!crew.length){$("#crewGrid").innerHTML=`<div class="empty" style="grid-column:1/-1"><p>ยังไม่มีรายชื่อทีมงาน</p>${ROLE==="admin"?`<button class="btn soft sm" data-cadd>+ เพิ่มทีมงานคนแรก</button>`:""}</div>`;}
  else{
    const wd=d=>pd(d).toLocaleDateString("th-TH",{weekday:"short"});
    let h=`<div class="cg-h cg-name">ทีมงาน</div>`+days.map(d=>`<div class="cg-h${d===today?" today":""}${[0,6].includes(pd(d).getDay())?" we":""}"><small>${wd(d)}</small><b>${pd(d).getDate()}</b></div>`).join("");
    crew.forEach(c=>{
      h+=`<div class="cg-name" data-cedit="${c.id}"><i style="background:${esc(c.color)}"></i><span><b>${esc(c.name)}</b><small>${esc(c.position||"")}</small></span></div>`;
      days.forEach(d=>{const d0=tsOf(d,"00:00"),d1=tsOf(addD(d,1),"00:00");
        const js=CR.jobs.filter(j=>j.status!=="cancelled").map(j=>({j,a:CR.asg.find(x=>x.job_id===j.id&&x.crew_id===c.id)})).filter(o=>o.a&&(()=>{const[x,y]=cjSpan(o.j);return x<d1&&d0<y;})());
        h+=`<div class="cg-c${d===today?" today":""}${[0,6].includes(pd(d).getDay())?" we":""}" data-cday="${d}" data-ccrew="${c.id}">${js.map(o=>`<button class="cg-b ${o.a.status}${o.j.status==="tentative"?" tent":""}" data-cjob="${o.j.id}" title="${esc(o.j.title)}"><b>${esc(o.j.title)}</b><small>${esc(o.j.start_time)}–${esc(o.j.end_time)}</small></button>`).join("")}</div>`;});
    });
    $("#crewGrid").style.gridTemplateColumns=`minmax(112px,150px) repeat(${CW_DAYS},minmax(64px,1fr))`;
    $("#crewGrid").innerHTML=h;
  }
  // upcoming jobs
  const now=Date.now(),up=CR.jobs.filter(j=>j.status!=="cancelled"&&cjSpan(j)[1]>=now).sort((a,b)=>cjSpan(a)[0]-cjSpan(b)[0]).slice(0,20);
  $("#crewUpcoming").innerHTML=up.length?`<div class="agenda">${up.map(j=>{const t=cjTeam(j.id),pend=t.filter(x=>x.status==="pending").length,dec=t.filter(x=>x.status==="declined").length;const[a,b]=cjSpan(j);
    return `<button class="ag" data-cjob="${j.id}"><i class="stripe" style="background:${dec?"var(--red)":pend?"var(--orange)":"var(--green)"}"></i><span class="t"><b>${esc(j.title)}${j.status==="tentative"?" · เผื่อไว้":""}</b><small>${tSpan(a,b)}${j.place?" · "+esc(j.place):""}</small><small class="wf-summary">${esc(WF.summary(j))}</small><span class="avs">${t.map(x=>{const c=crewById(x.crew_id);return c?`<span class="av ${x.status}" style="--c:${esc(c.color)}" title="${esc(c.name)} · ${ASG[x.status][0]}">${esc(c.name.slice(0,2))}</span>`:"";}).join("")}</span><span class="kbar up-prog"><i style="width:${jobProg(j).pct}%"></i></span></span><span class="pill ${dec?"miss":pend?"wait":"ok"}">${dec?"มีคนปฏิเสธ":pend?"รอตอบ "+pend:"ทีมพร้อม"}</span></button>`;}).join("")}</div>`:`<div class="empty"><p>ยังไม่มีงานที่จะถึง</p></div>`;
  // crew list
  $("#crewList").innerHTML=CR.crew.length?`<div class="agenda">${CR.crew.map(c=>`<div class="ag static crow2"><i class="stripe" style="background:${esc(c.color)}"></i><span class="t"><b>${esc(c.name)}${c.full_name?` <span style="font-weight:400;color:var(--label2)">${esc(c.full_name)}</span>`:""}${c.active?"":" · ปิดใช้"}</b><small>${esc(c.position||"–")}${c.is_public?"":" · ไม่แสดงในหน้าจ้าง"}</small></span><button class="btn soft sm" data-clink="${c.id}">ส่งลิงก์</button>${ROLE==="admin"?`<button class="iconbtn" data-cedit="${c.id}" aria-label="แก้ ${esc(c.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button>`:""}</div>`).join("")}</div>`:"";
}
function crewEdit(c){
  if(ROLE!=="admin"){toast("เฉพาะ admin แก้รายชื่อทีมงาน");return;}
  const isNew=!c;c=c||{id:uid(),name:"",position:"",phone:"",line:"",color:CPAL[CR.crew.length%CPAL.length],note:"",is_public:true,active:true,sort:CR.crew.length};
  let color=c.color;
  sheet({html:`<h3>${isNew?"เพิ่มทีมงาน":"แก้ทีมงาน"}</h3>
    <div class="g2"><label class="f">ชื่อเล่น<input type="text" id="cN" value="${esc(c.name)}" placeholder="เช่น ต้น"></label><label class="f">ชื่อ–นามสกุล<input type="text" id="cF" value="${esc(c.full_name||"")}" placeholder="ไม่บังคับ"></label></div>
    <label class="f">ตำแหน่ง<input type="text" id="cP" value="${esc(c.position)}" placeholder="เช่น ช่างภาพ, ไฟ, เสียง" list="posList"></label>
    <datalist id="posList">${[...new Set(CR.crew.map(x=>x.position).filter(Boolean).concat(["ผู้กำกับ","ช่างภาพ","ผู้ช่วยช่างภาพ","ไฟ","เสียง","โปรดิวเซอร์","อาร์ต","ตัดต่อ"]))].map(p=>`<option value="${esc(p)}">`).join("")}</datalist>
    <div class="g2"><label class="f">เบอร์<input type="text" id="cT" value="${esc(c.phone)}" inputmode="tel"></label><label class="f">LINE<input type="text" id="cL" value="${esc(c.line)}"></label></div>
    <div class="f">สี<div class="cpal">${CPAL.map(x=>`<button type="button" data-col="${x}" style="background:${x}" aria-pressed="${x===color}" aria-label="สี ${x}"></button>`).join("")}</div></div>
    <div class="chk"><label><input type="checkbox" id="cPub" ${c.is_public?"checked":""}> แสดงในหน้าจ้างงาน</label><label><input type="checkbox" id="cAct" ${c.active?"checked":""}> ใช้งานอยู่</label></div>
    ${isNew?"":`<div class="row" style="gap:8px;margin-top:8px"><button class="btn soft sm" id="cReLink">สร้างลิงก์ใหม่</button><button class="btn danger sm" id="cDel">ลบทีมงาน</button></div><p class="note">สร้างลิงก์ใหม่ = ลิงก์เดิมใช้ไม่ได้ทันที (ใช้เมื่อลิงก์หลุด)</p>`}
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
  bind:(el,close)=>{
    el.querySelectorAll("[data-col]").forEach(b=>b.onclick=()=>{color=b.dataset.col;el.querySelectorAll("[data-col]").forEach(x=>x.setAttribute("aria-pressed",x.dataset.col===color));});
    el.querySelector('[data-v="0"]').onclick=()=>close();
    const rl=el.querySelector("#cReLink");if(rl)rl.onclick=async()=>{const{error}=await sb.from("crew").update({token:(crypto.randomUUID?crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g,()=>(crypto.getRandomValues(new Uint8Array(1))[0]%16).toString(16))),updated_at:new Date().toISOString()}).eq("id",c.id);if(error){toast("ไม่สำเร็จ");return;}toast("สร้างลิงก์ใหม่แล้ว ส่งลิงก์ใหม่ให้ "+c.name);close();loadCrew();};
    const dl=el.querySelector("#cDel");if(dl)dl.onclick=async()=>{close();if(!await confirmSheet("ลบ "+c.name+"?","คิวงานของคนนี้จะถูกลบด้วย ถ้าแค่หยุดใช้ ให้ปิด 'ใช้งานอยู่' แทน","ลบทีมงาน",true))return;const{error}=await sb.from("crew").delete().eq("id",c.id);if(error)toast("ลบไม่สำเร็จ");loadCrew();};
    el.querySelector('[data-v="1"]').onclick=async()=>{
      const v=id=>el.querySelector(id).value.trim();if(!v("#cN")){el.querySelector("#cN").focus();return;}
      const row=Object.assign({id:c.id,name:v("#cN"),position:v("#cP"),phone:v("#cT"),line:v("#cL"),color,is_public:el.querySelector("#cPub").checked,active:el.querySelector("#cAct").checked,sort:c.sort||0,updated_at:new Date().toISOString()},(v("#cF")||c.full_name)?{full_name:v("#cF")}:{});
      const{error}=await sb.from("crew").upsert(row);if(error){toast("บันทึกไม่สำเร็จ");return;}close();toast("บันทึกแล้ว");loadCrew();};
  }});
}
function crewMsg(c,j){
  const L=crewLink(c);
  if(!j)return `ลิงก์ดูคิวงานของ ${c.name}\n${L}\nเปิดดูตารางงานและกดรับงานได้ที่ลิงก์นี้ (ไม่ต้องสมัคร)`;
  const[a,b]=cjSpan(j),ml=mapLink(j.place,(j.sheet||{}).map),cl=((j.sheet||{}).calls||{})[c.id];return `งานใหม่: ${j.title}\nวันที่: ${tSpan(a,b)}${cl?"\nเวลาเรียกของคุณ: "+cl:""}${j.place?"\nสถานที่: "+j.place:""}${ml?"\nแผนที่: "+ml:""}\nดู Call Sheet และกดรับงาน: ${L}`;
}
async function copyText(t){try{await navigator.clipboard.writeText(t);toast("คัดลอกแล้ว วางส่งใน LINE ได้เลย");}catch(e){sheet({html:`<h3>คัดลอกข้อความนี้</h3><textarea style="min-height:140px" readonly>${esc(t)}</textarea><div class="acts"><button class="btn tape" data-v="1">ปิด</button></div>`,bind:(el,close)=>{el.querySelector("textarea").select();el.querySelector('[data-v="1"]').onclick=()=>close();}});}}
function cjEdit(j,pre){
  const isNew=!j;pre=pre||{};
  j=j||Object.assign({id:uid(),title:"",client:"",place:"",day:pre.day||dstr(new Date()),day_end:null,start_time:"08:00",end_time:"18:00",note:"",status:"confirmed",source:"internal"},pre.base||{});
  const sel=new Set(isNew?(pre.crew||[]):cjTeam(j.id).map(a=>a.crew_id));
  let workflowType=isNew?"production":WF.type(j);
  const departments=Object.fromEntries(cjTeam(j.id).map(a=>[a.crew_id,a.department||"both"]));
  const depOptions=()=>workflowType==="full"?["production","post","both"]:[workflowType];
  const assignmentDep=id=>depOptions().includes(departments[id])?departments[id]:depOptions()[0];
  sheet({wide:true,html:`<h3>${isNew?"งานใหม่":"แก้งาน"}</h3>
    <label class="f">ชื่องาน<input type="text" id="jT" value="${esc(j.title)}" placeholder="เช่น MV ศิลปิน A"></label>
    <label class="f">ขอบเขตงาน<select id="jWorkflow"><option value="production" ${workflowType==="production"?"selected":""}>ถ่ายอย่างเดียว</option><option value="post" ${workflowType==="post"?"selected":""}>โพสต์อย่างเดียว</option><option value="full" ${workflowType==="full"?"selected":""}>ถ่าย + โพสต์</option></select></label>
    <p class="note">แต่ละทีมมีขั้นตอนและรายการงานของตัวเอง จบงานแยกกันได้ · วันเวลาในหน้านี้ใช้จองคิวทีม กำหนดส่งแยกได้ในรายการงาน</p>
    <div class="g2"><label class="f">ลูกค้า<input type="text" id="jC" value="${esc(j.client)}"></label><label class="f">สถานที่<input type="text" id="jP" value="${esc(j.place)}"></label></div>
    <div class="g2"><label class="f">วันเริ่ม<input type="date" id="jD" value="${esc(j.day)}"></label><label class="f">วันจบ<input type="date" id="jE" value="${esc(j.day_end||j.day)}"></label></div>
    <div class="g2"><label class="f">คอล<input type="time" id="jS" value="${esc(j.start_time)}" step="900"></label><label class="f">เลิก<input type="time" id="jW" value="${esc(j.end_time)}" step="900"></label></div>
    <div class="qpre" id="jQ"><button type="button" data-q="am">ครึ่งคิวเช้า</button><button type="button" data-q="pm">ครึ่งคิวบ่าย</button><button type="button" data-q="1">1 คิว</button><button type="button" data-q="2">2 คิว</button><button type="button" data-q="3">3 คิว</button></div>
    <div class="chips" id="jSt" role="group"><button type="button" data-st="confirmed" aria-pressed="${j.status!=="tentative"}">ยืนยันแล้ว</button><button type="button" data-st="tentative" aria-pressed="${j.status==="tentative"}">เผื่อไว้ (ยังไม่ชัวร์)</button></div>
    <div class="gh">ทีมงาน</div><div class="cpick" id="jCrew"></div>
    <div id="jDepartments" class="wf-assign"></div>
    <div class="gh"><span>อุปกรณ์ที่ใช้ในงานนี้</span><span>กดชุดเพื่อเพิ่มทั้งชุด</span></div><div class="gp" id="jGear"></div>
    <label class="f">โน้ตถึงทีม<textarea id="jN" style="min-height:70px">${esc(j.note)}</textarea></label>
    <details class="csd" ${(j.sheet&&Object.keys(j.sheet).length)?"open":""}><summary>Call Sheet · หมุดแผนที่ · ตารางเวลา</summary>
      <label class="f">📍 ปักหมุดสถานที่<span class="row" style="gap:6px"><input type="text" id="jGeo" placeholder="ค้นหาชื่อสถานที่ หรือวางลิงก์ Google Maps"><button type="button" class="btn soft sm" id="jGeoGo">ค้นหา</button></span></label>
      <div class="geo-res" id="jGeoRes"></div>
      <div class="lmap" id="jLmap"><p class="note">ค้นหาหรือวางลิงก์ แล้วลากหมุดปรับตำแหน่งได้</p></div>
      <input type="hidden" id="jM" value="${esc((j.sheet||{}).map||"")}">
      <div class="site" id="jSite"></div>
      <div class="g2"><label class="f">ที่จอดรถ<input type="text" id="jPk" value="${esc((j.sheet||{}).parking||"")}"></label><label class="f">โรงพยาบาลใกล้สุด<input type="text" id="jH" value="${esc((j.sheet||{}).hospital||"")}"></label></div>
      <label class="f">การแต่งกาย / สิ่งที่ต้องเตรียม<input type="text" id="jDr" value="${esc((j.sheet||{}).dress||"")}" placeholder="เช่น ใส่ดำ, รองเท้าผ้าใบ"></label>
      <div class="gh"><span>ตารางเวลา</span><button type="button" class="btn soft sm" id="jSchAdd">+ เพิ่มเวลา</button></div><div id="jSch"></div>
      <div class="gh">เวลาเรียกแต่ละคน</div><div id="jCalls"></div>
    </details>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">${isNew?"สร้างงาน":"บันทึก"}</button></div>`,
  bind:(el,close)=>{
    const dayState=v=>{if(!sel.size)return"";const a=new Date(v+"T00:00").getTime(),b=new Date(v+"T23:59").getTime();return [...sel].some(cid=>crewBusy(cid,a,b,j.id).length)?"b":"f";};["#jD","#jE"].forEach(q=>{const x=el.querySelector(q);if(x)x._pkState=dayState;});
    let st=j.status==="tentative"?"tentative":"confirmed";
    el.querySelector("#jQ").addEventListener("click",e=>{const b=e.target.closest("[data-q]");if(!b)return;const q=b.dataset.q,D=el.querySelector("#jD").value||dstr(new Date()),set=(id,v)=>{el.querySelector(id).value=v;};
      if(q==="am"){set("#jE",D);set("#jS","06:00");set("#jW","12:00");}else if(q==="pm"){set("#jE",D);set("#jS","12:00");set("#jW","18:00");}else{set("#jE",addD(D,+q-1));set("#jS","06:00");set("#jW","18:00");}
      el.querySelector("#jD").dispatchEvent(new Event("change"));});
    el.querySelectorAll("#jSt [data-st]").forEach(b=>b.onclick=()=>{st=b.dataset.st;el.querySelectorAll("#jSt [data-st]").forEach(x=>x.setAttribute("aria-pressed",x.dataset.st===st));});
    const span=()=>{const v=id=>el.querySelector(id).value;const d=v("#jD"),e=v("#jE")>d?v("#jE"):d;return cjSpan({day:d,day_end:e,start_time:v("#jS"),end_time:v("#jW")});};
    const draw=()=>{el.querySelector("#jDepartments").innerHTML=[...sel].map(id=>{const c=crewById(id);return c?`<label class="wf-assign-row"><span>${esc(c.name)}</span><select data-department="${esc(id)}" aria-label="ทีมของ ${esc(c.name)}">${depOptions().map(dep=>`<option value="${dep}" ${assignmentDep(id)===dep?"selected":""}>${WF.labels[dep]}</option>`).join("")}</select></label>`:"";}).join("");const[a,b]=span();el.querySelector("#jCrew").innerHTML=CR.crew.filter(c=>c.active||sel.has(c.id)).map(c=>{const bz=crewBusy(c.id,a,b,j.id),on=sel.has(c.id),as=CR.asg.find(x=>x.job_id===j.id&&x.crew_id===c.id);
      return `<button type="button" class="cp${on?" on":""}${bz.length?" bz":""}" data-pc="${c.id}" aria-pressed="${on}"><i style="background:${esc(c.color)}"></i><span><b>${esc(c.name)}</b><small>${bz.length?"ติดคิว: "+esc(bz[0].title):esc(c.position||"ว่าง")}${as?" · "+ASG[as.status][0]:""}</small></span></button>`;}).join("")||`<p class="note">ยังไม่มีรายชื่อทีมงาน</p>`;};
    const sh0=j.sheet||{},calls=Object.assign({},sh0.calls||{});let sch=(sh0.schedule||[]).map(r=>({t:r.t||"",d:r.d||""}));
    const drawSch=()=>{el.querySelector("#jSch").innerHTML=sch.length?sch.map((r,k)=>`<div class="row schr" style="gap:6px;margin-bottom:6px"><input type="time" data-st="${k}" value="${esc(r.t)}" step="300" style="width:auto;flex:none"><input type="text" data-sd="${k}" value="${esc(r.d)}" placeholder="เช่น เซ็ตไฟ / ถ่ายซีน 1 / พักกินข้าว"><button type="button" class="iconbtn" data-sx="${k}" aria-label="ลบ">×</button></div>`).join(""):`<p class="note">ยังไม่มีตารางเวลา</p>`;};
    const drawCalls=()=>{const ids=[...sel];el.querySelector("#jCalls").innerHTML=ids.length?ids.map(id=>{const c=crewById(id);return c?`<div class="row" style="gap:8px;margin-bottom:6px"><span style="flex:1">${esc(c.name)} <small style="color:var(--label2)">${esc(c.position||"")}</small></span><input type="time" data-call="${id}" value="${esc(calls[id]||"")}" placeholder="${esc(el.querySelector("#jS").value)}" step="300" style="width:auto;flex:none"></div>`:"";}).join(""):`<p class="note">เลือกทีมงานก่อน</p>`;};
    const siteSt={hosp:(j.sheet||{}).hosp||null,wx:(j.sheet||{}).wx||null,hl:null};let lmap=null,lpin=null;
    const curLL=()=>Site.parseLL(el.querySelector("#jM").value);
    const drawSite=async(refetch)=>{const box=el.querySelector("#jSite"),ll=curLL(),day=el.querySelector("#jD").value;if(!ll){box.innerHTML="";return;}
      const sn=day?Site.sun(day,ll.lat,ll.lng):null;
      const paint=()=>{const w=siteSt.wx&&siteSt.wx.day===day?siteSt.wx:null;
        box.innerHTML=`<div class="site-g">${sn?`<div><span>🌅 พระอาทิตย์</span><b>ขึ้น ${sn.rise} · ตก ${sn.set}</b><small>✨ Golden hour ${sn.rise}–${sn.gm} · ${sn.ge}–${sn.set}</small></div>`:""}
        <div><span>🌦 สภาพอากาศ${day?" "+fD(day):""}</span>${w&&w.tmax!=null?`<b>${w.emo} ${esc(w.txt)} · ${w.tmin}–${w.tmax}°C</b><small>☔ ฝน ${w.rain}% · 💨 ${w.wind} กม./ชม.</small>${(w.hours||[]).length?`<div class="wxh">${w.hours.map(h=>`<i class="${h.p>=40?"wet":""}"><em>${h.h.slice(0,2)}</em>${Site.wxIcon(h.c)[0]}<small>${h.p}%</small></i>`).join("")}</div>`:""}`:`<b>${siteSt.far?"พยากรณ์ได้เมื่อเหลือไม่เกิน 16 วัน":siteSt.wxErr?"ดึงข้อมูลไม่สำเร็จ":"กำลังโหลด…"}</b>`}</div></div>
        <div class="gh"><span>🏥 โรงพยาบาลใกล้สุด</span><span>${siteSt.hl?"กดเลือกเพื่อใส่ใน Call Sheet":""}</span></div>
        <div class="hosp">${siteSt.hl===null?`<p class="note">กำลังค้นหา…</p>`:siteSt.hl.length?siteSt.hl.map((h,i)=>`<button type="button" class="hp${siteSt.hosp&&siteSt.hosp.name===h.name?" on":""}" data-hp="${i}"><b>${esc(h.name)}</b><small>${h.km} กม.${h.er?" · ฉุกเฉิน":""}${h.phone?" · "+esc(h.phone):""}</small></button>`).join(""):`<p class="note">${siteSt.hErr?"ค้นหาไม่สำเร็จ ลองใหม่ภายหลัง":"ไม่พบในรัศมี 20 กม. พิมพ์เองในช่องด้านล่าง"}</p>`}</div>`;};
      if(refetch){siteSt.hl=null;siteSt.hErr=false;siteSt.wxErr=false;siteSt.far=false;}
      paint();
      if(day&&(refetch||!siteSt.wx||siteSt.wx.day!==day||Date.now()-(siteSt.wx.at||0)>3*3600e3)){Site.weather(ll.lat,ll.lng,day,el.querySelector("#jS").value,el.querySelector("#jW").value).then(w=>{if(w.far){siteSt.far=true;siteSt.wx=null;}else siteSt.wx=Object.assign(w,{day});paint();}).catch(()=>{siteSt.wxErr=true;paint();});}
      if(siteSt.hl===null)Site.hospitals(ll.lat,ll.lng).then(h=>{siteSt.hl=h;if(!siteSt.hosp&&h[0]&&!el.querySelector("#jH").value){siteSt.hosp=h[0];el.querySelector("#jH").value=h[0].name;}paint();}).catch(()=>{siteSt.hl=[];siteSt.hErr=true;paint();});};
    el.querySelector("#jSite").addEventListener("click",e=>{const b=e.target.closest("[data-hp]");if(!b)return;const h=siteSt.hl[+b.dataset.hp];siteSt.hosp=h;el.querySelector("#jH").value=h.name+(h.phone?" ☎️ "+h.phone:"");drawSite(false);});
    const setPin=(lat,lng,fly)=>{el.querySelector("#jM").value=(+lat).toFixed(6)+","+(+lng).toFixed(6);if(lpin){lpin.setLatLng([lat,lng]);if(fly)lmap.setView([lat,lng],16);}drawSite(true);};
    const drawMap=()=>loadLeaflet().then(L=>{if(lmap)return;const box=el.querySelector("#jLmap");const ll=curLL()||{lat:13.7563,lng:100.5018};box.innerHTML="";
      lmap=L.map(box,{zoomControl:true,attributionControl:true}).setView([ll.lat,ll.lng],curLL()?16:11);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(lmap);
      lpin=L.marker([ll.lat,ll.lng],{draggable:true}).addTo(lmap);lpin.on("dragend",()=>{const p=lpin.getLatLng();setPin(p.lat,p.lng,false);});lmap.on("click",ev=>setPin(ev.latlng.lat,ev.latlng.lng,false));
      setTimeout(()=>lmap.invalidateSize(),200);if(curLL())drawSite(false);}).catch(()=>{el.querySelector("#jLmap").innerHTML=`<p class="note">โหลดแผนที่ไม่สำเร็จ</p>`;});
    const geo=async()=>{const q=el.querySelector("#jGeo").value.trim()||el.querySelector("#jP").value.trim();if(!q)return;const ll=Site.parseLL(q);const res=el.querySelector("#jGeoRes");
      if(ll){res.innerHTML="";await drawMap();setPin(ll.lat,ll.lng,true);return;}
      if(/goo\.gl|maps\.app/i.test(q)){res.innerHTML=`<p class="note">ลิงก์ย่ออ่านพิกัดไม่ได้ เปิดลิงก์ในเบราว์เซอร์แล้วคัดลอกลิงก์เต็มมาวาง หรือพิมพ์ชื่อสถานที่</p>`;return;}
      res.innerHTML=`<p class="note">กำลังค้นหา…</p>`;try{const r=await Site.geocode(q);res.innerHTML=r.length?r.map((x,i)=>`<button type="button" data-geo="${i}"><b>${esc(x.name)}</b><small>${esc(x.full)}</small></button>`).join(""):`<p class="note">ไม่พบ ลองพิมพ์ชื่ออื่น หรือวางลิงก์ Google Maps</p>`;
        res.onclick=async e=>{const b=e.target.closest("[data-geo]");if(!b)return;const x=r[+b.dataset.geo];res.innerHTML="";if(!el.querySelector("#jP").value)el.querySelector("#jP").value=x.name;await drawMap();setPin(x.lat,x.lng,true);};}catch(err){res.innerHTML=`<p class="note">ค้นหาไม่สำเร็จ</p>`;}};
    el.querySelector("#jGeoGo").onclick=geo;el.querySelector("#jGeo").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();geo();}};
    ["#jD","#jS","#jW"].forEach(q=>el.querySelector(q).addEventListener("change",()=>{if(curLL())drawSite(false);}));
    drawSch();drawCalls();let mt=null;const mapLater=()=>{clearTimeout(mt);mt=setTimeout(drawMap,500);};
    el.querySelector(".csd").addEventListener("toggle",e=>{if(e.target.open)drawMap();},{once:false});if(el.querySelector(".csd").open)drawMap();
    
    el.querySelector("#jSchAdd").onclick=()=>{sch.push({t:"",d:""});drawSch();const l=el.querySelectorAll("#jSch [data-st]");l[l.length-1].focus();};
    el.querySelector("#jSch").addEventListener("input",e=>{const t=e.target;if(t.dataset.st)sch[+t.dataset.st].t=t.value;if(t.dataset.sd)sch[+t.dataset.sd].d=t.value;});
    el.querySelector("#jSch").addEventListener("click",e=>{const x=e.target.closest("[data-sx]");if(x){sch.splice(+x.dataset.sx,1);drawSch();}});
    el.querySelector("#jCalls").addEventListener("input",e=>{const t=e.target;if(t.dataset.call){if(t.value)calls[t.dataset.call]=t.value;else delete calls[t.dataset.call];}});
    const gsel=new Map(Object.entries(j.items||pre.items||{}).map(([a,b])=>[a,+b||1]));
    const gdraw=gearPicker(el.querySelector("#jGear"),gsel,{span,skip:j.id});
    draw();["#jD","#jE","#jS","#jW"].forEach(id=>el.querySelector(id).addEventListener("change",()=>{if(id==="#jD"&&el.querySelector("#jE").value<el.querySelector("#jD").value)el.querySelector("#jE").value=el.querySelector("#jD").value;draw();gdraw();}));
    el.querySelector("#jCrew").addEventListener("click",e=>{const b=e.target.closest("[data-pc]");if(!b)return;const k=b.dataset.pc;sel.has(k)?sel.delete(k):sel.add(k);draw();drawCalls();});
    el.querySelector("#jDepartments").addEventListener("change",e=>{if(e.target.dataset.department)departments[e.target.dataset.department]=e.target.value;});
    el.querySelector("#jWorkflow").onchange=e=>{workflowType=e.target.value;draw();};
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector('[data-v="1"]').onclick=async e=>{
      const v=id=>el.querySelector(id).value.trim();if(!v("#jT")){toast("ใส่ชื่องาน");el.querySelector("#jT").focus();return;}
      const d=v("#jD");if(!d){toast("ใส่วันที่");return;}
      const disabledTasks=(j.tasks||[]).filter(t=>WF.taskDepartment(t)!=="shared"&&!WF.departments({workflow_type:workflowType}).includes(WF.taskDepartment(t)));
      if(disabledTasks.length){toast("ยังมีรายการของทีมที่จะปิดอยู่ ย้ายรายการเป็นงานร่วมหรือลบก่อนเปลี่ยนขอบเขตงาน");return;}
      const row={id:j.id,title:v("#jT"),client:v("#jC"),place:v("#jP"),day:d,day_end:v("#jE")>d?v("#jE"):null,start_time:v("#jS")||"08:00",end_time:v("#jW")||"18:00",note:v("#jN"),status:st,source:j.source||"internal",hire_id:j.hire_id||null,items:Object.fromEntries([...gsel].filter(([id])=>S.items.some(i=>i.id===id))),sheet:{map:v("#jM"),hosp:siteSt.hosp||null,wx:siteSt.wx||null,parking:v("#jPk"),hospital:v("#jH"),dress:v("#jDr"),schedule:sch.filter(r=>r.t||r.d).sort((x,y)=>String(x.t).localeCompare(String(y.t))),calls:Object.fromEntries(Object.entries(calls).filter(([id])=>sel.has(id)))},updated_at:new Date().toISOString()};
      row.workflow_type=workflowType;
      e.target.disabled=true;
      let r1=await sb.from("crew_jobs").upsert(row);if(r1.error&&/items|sheet/.test(r1.error.message||"")){delete row.items;delete row.sheet;r1=await sb.from("crew_jobs").upsert(row);}if(r1.error){toast("บันทึกไม่สำเร็จ");e.target.disabled=false;return;}
      const had=cjTeam(j.id).map(a=>a.crew_id),add=[...sel].filter(x=>!had.includes(x)),rm=had.filter(x=>!sel.has(x));
      const assignmentErrors=[];
      if(add.length){const r=await sb.from("crew_assign").insert(add.map(cid=>({job_id:j.id,crew_id:cid,status:"pending",department:assignmentDep(cid)})));if(r.error)assignmentErrors.push(r.error);}
      for(const cid of [...sel].filter(id=>had.includes(id))){const old=cjTeam(j.id).find(a=>a.crew_id===cid);if(old.department===assignmentDep(cid))continue;const r=await sb.from("crew_assign").update({department:assignmentDep(cid)}).eq("job_id",j.id).eq("crew_id",cid);if(r.error)assignmentErrors.push(r.error);}
      if(rm.length){const r=await sb.from("crew_assign").delete().eq("job_id",j.id).in("crew_id",rm);if(r.error)assignmentErrors.push(r.error);}
      if(assignmentErrors.length){toast("บันทึกงานแล้ว แต่ปรับทีมไม่ครบ กรุณาตรวจสอบแล้วบันทึกอีกครั้ง");await loadCrew();e.target.disabled=false;return;}
      close();if(pre.onSave)pre.onSave(j.id);await loadCrew();toast(isNew?"สร้างงานแล้ว ส่งลิงก์ให้ทีมกดรับงาน":"บันทึกแล้ว");
      const nj=CR.jobs.find(x=>x.id===j.id);if(nj&&add.length)cjDetail(nj);
    };
  }});
}
function cjDetail(j){
  if(!j)return;const t=cjTeam(j.id);const[a,b]=cjSpan(j);
  sheet({wide:true,html:`<h3>${esc(j.title)}</h3>
    <div class="kv"><div><span>วันเวลา</span><b>${tSpan(a,b)}</b></div>${j.client?`<div><span>ลูกค้า</span><b>${esc(j.client)}</b></div>`:""}${(j.place||(j.sheet||{}).map)?`<div><span>สถานที่</span><b>${esc(j.place||"")} ${mapLink(j.place,(j.sheet||{}).map)?`<a href="${esc(mapLink(j.place,(j.sheet||{}).map))}" target="_blank" rel="noopener">📍 แผนที่</a>`:""}</b></div>`:""}<div><span>สถานะ</span><b>${j.status==="tentative"?"เผื่อไว้":j.status==="cancelled"?"ยกเลิก":"ยืนยันแล้ว"}${j.source==="hire"?" · จากคำขอจ้าง":""}</b></div>${j.note?`<div><span>โน้ต</span><b>${esc(j.note)}</b></div>`:""}</div>
    ${Object.keys(j.items||{}).length?`<div class="gh"><span>อุปกรณ์ ${Object.keys(j.items).length} รายการ</span></div><div class="ilist">${Object.entries(j.items).map(([id,n])=>{const it=S.items.find(i=>i.id===id);return it?`<div><span>${esc(it.name)}${+n>1?" ×"+n:""}</span><code>${esc(it.code)}</code></div>`:"";}).join("")}</div>`:""}<button class="btn soft wide" data-a="ck" style="margin-top:8px">สร้างเช็กลิสต์ออกกองจากงานนี้</button>
    <div id="progBox">${progHtml(j)}</div>
    <div class="gh">ทีมงาน ${t.length} คน</div>
    <div class="agenda">${t.map(x=>{const c=crewById(x.crew_id);if(!c)return "";const s=ASG[x.status];return `<div class="ag static"><i class="stripe" style="background:${esc(c.color)}"></i><span class="t"><b>${esc(c.name)}</b><small>${esc(c.position||"")} · ${WF.labels[x.department||"both"]}${x.reason?" · "+esc(x.reason):""}</small></span><span class="pill ${s[1]}">${s[0]}</span><button class="btn soft sm" data-send="${c.id}">ส่ง</button></div>`;}).join("")||`<div class="ag static"><span class="t"><small>ยังไม่ได้มอบหมายใคร</small></span></div>`}</div>
    <p class="note">กด "ส่ง" เพื่อคัดลอกข้อความพร้อมลิงก์ส่วนตัว แล้ววางใน LINE ของคนนั้น</p>
    <div class="gh">Call Sheet</div>
    <button class="btn wide line-btn" data-a="csl">ส่ง Call Sheet เข้า LINE</button>
    <div class="row" style="gap:8px;margin-top:8px"><button class="btn soft" style="flex:1" data-a="cst">คัดลอกข้อความ</button><button class="btn soft" style="flex:1" data-a="cs">พิมพ์ / PDF</button></div>
    <details class="cspre"><summary>ดูข้อความก่อนส่ง</summary><pre>${esc(callSheetText(j))}</pre></details>
    <div class="acts"><button class="btn danger" data-a="cancel">${j.status==="cancelled"?"ลบงาน":"ยกเลิกงาน"}</button><button class="btn tape" data-a="edit">แก้งาน</button></div>`,
  bind:(el,close)=>{
    const pb=el.querySelector("#progBox"),redraw=()=>{pb.innerHTML=progHtml(j);bindProg(pb,j,redraw);};bindProg(pb,j,redraw);
    el.querySelectorAll("[data-send]").forEach(b=>b.onclick=()=>copyText(crewMsg(crewById(b.dataset.send),j)));
    el.querySelector('[data-a="edit"]').onclick=()=>{close();cjEdit(j);};
    el.querySelector('[data-a="cs"]').onclick=()=>openCallSheet(j);
    el.querySelector('[data-a="cst"]').onclick=()=>copyText(callSheetText(j));
    el.querySelector('[data-a="csl"]').onclick=()=>sendLine(callSheetText(j));
    const ck=el.querySelector('[data-a="ck"]');if(ck)ck.onclick=()=>{close();jobFromCrew(j);};
    el.querySelector('[data-a="cancel"]').onclick=async()=>{close();
      if(j.status==="cancelled"){if(!await confirmSheet("ลบงาน "+j.title+"?","","ลบงาน",true))return;await sb.from("crew_jobs").delete().eq("id",j.id);}
      else{if(!await confirmSheet("ยกเลิกงาน "+j.title+"?","ทีมงานจะเห็นว่างานนี้ยกเลิก และคิวจะว่างทันที","ยกเลิกงาน",true))return;await sb.from("crew_jobs").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("id",j.id);}
      loadCrew();};
  }});
}
function hireDetail(h){
  if(!h)return;const a=tsOf(h.day,h.start_time),b=tsOf(h.day_end,h.end_time);const sel=new Set(h.crew||[]);
  sheet({wide:true,html:`<h3>คำขอจ้างจาก ${esc(h.name)}</h3>
    <div class="kv"><div><span>เบอร์</span><b>${esc(h.phone)}</b></div>${contactKv(h.contact)}${h.org?`<div><span>บริษัท</span><b>${esc(h.org)}</b></div>`:""}${h.title?`<div><span>งาน</span><b>${esc(h.title)}</b></div>`:""}<div><span>วันเวลา</span><b>${tSpan(a,b)}</b></div>${h.place?`<div><span>สถานที่</span><b>${esc(h.place)}</b></div>`:""}${h.note?`<div><span>รายละเอียด</span><b>${esc(h.note)}</b></div>`:""}</div>
    <div class="gh">ทีมงานที่ขอ (เลือกปรับได้)</div><div class="cpick" id="hCrew"></div>
    ${Object.keys(h.items||{}).length?`<div class="gh"><span>อุปกรณ์ที่ขอ</span>${(h.kits||[]).length?`<span>ชุด: ${esc((h.kits||[]).map(id=>((CR.kits||[]).find(k=>k.id===id)||{}).name).filter(Boolean).join(", "))}</span>`:""}</div><div class="ilist">${Object.entries(h.items).map(([id,n])=>{const it=S.items.find(i=>i.id===id);const c=it?conflicts(id,a,b):[];return it?`<div><span>${esc(it.name)}${+n>1?" ×"+n:""}</span>${c.length?`<small style="color:var(--orange)">${esc(c[0])}</small>`:`<code>${esc(it.code)}</code>`}</div>`:"";}).join("")}</div>`:""}
    <div class="gh">ข้อความถึงลูกค้า</div>
    <div class="qreply">${["รับงานครับ เดี๋ยวติดต่อกลับเรื่องรายละเอียด","ทีมติดคิวช่วงนี้ ขอเสนอวันอื่น","ขอรายละเอียดงานเพิ่มเติม"].map(q=>`<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <textarea id="hReply" style="min-height:70px" placeholder="ลูกค้าเห็นข้อความนี้ในหน้าจ้างงาน"></textarea>
    <div class="acts"><button class="btn danger" data-a="no">ไม่รับงาน</button><button class="btn tape" data-a="ok">รับงาน + ลงคิว</button></div>`,
  bind:(el,close)=>{
    const draw=()=>{el.querySelector("#hCrew").innerHTML=CR.crew.filter(c=>c.active).map(c=>{const bz=crewBusy(c.id,a,b),on=sel.has(c.id);return `<button type="button" class="cp${on?" on":""}${bz.length?" bz":""}" data-pc="${c.id}" aria-pressed="${on}"><i style="background:${esc(c.color)}"></i><span><b>${esc(c.name)}</b><small>${bz.length?"ติดคิว: "+esc(bz[0].title):esc(c.position||"ว่าง")}</small></span></button>`;}).join("");};draw();
    el.querySelector("#hCrew").addEventListener("click",e=>{const x=e.target.closest("[data-pc]");if(!x)return;const k=x.dataset.pc;sel.has(k)?sel.delete(k):sel.add(k);draw();});
    const ta=el.querySelector("#hReply");el.querySelectorAll("[data-q]").forEach(x=>x.onclick=()=>{ta.value=x.dataset.q;ta.focus();});
    el.querySelectorAll("[data-a]").forEach(btn=>btn.onclick=async()=>{
      const ok=btn.dataset.a==="ok",reply=ta.value.trim().slice(0,500);
      if(!ok&&!reply){toast("ใส่เหตุผลให้ลูกค้ารู้");ta.focus();return;}
      if(ok&&!sel.size&&!Object.keys(h.items||{}).length){toast("เลือกทีมงานอย่างน้อย 1 คน");return;}
      btn.disabled=true;
      if(ok){const jid=uid();
        const r=await sb.from("crew_jobs").insert({id:jid,title:h.title||("งานจ้าง "+h.name),client:h.name+(h.org?" · "+h.org:"")+" · "+h.phone,place:h.place||"",day:h.day,day_end:h.day_end>h.day?h.day_end:null,start_time:h.start_time,end_time:h.end_time,note:h.note||"",status:"confirmed",source:"hire",hire_id:h.id,items:h.items||{}});
        if(r.error){toast("ลงคิวไม่สำเร็จ");btn.disabled=false;return;}
        if(sel.size)await sb.from("crew_assign").insert([...sel].map(cid=>({job_id:jid,crew_id:cid,status:"pending"})));}
      const{error}=await sb.from("hire_requests").update({status:ok?"approved":"rejected",reply,updated_at:new Date().toISOString()}).eq("id",h.id);
      if(error){toast("ตอบคำขอไม่สำเร็จ");btn.disabled=false;return;}
      close();await loadCrew();toast(ok?"รับงานแล้ว ส่งลิงก์ให้ทีมกดรับงาน":"แจ้งลูกค้าแล้ว");
    });
  }});
}
$("#tab-crew").addEventListener("click",async e=>{
  const g=k=>e.target.closest(k);let x;
  if(x=g("[data-cjob]")){cjDetail(CR.jobs.find(j=>j.id===x.dataset.cjob));return;}
  if(x=g("[data-hire]")){hireDetail(CR.hires.find(h=>h.id===x.dataset.hire));return;}
  if(x=g("[data-clink]")){const c=crewById(x.dataset.clink);if(c)copyText(crewMsg(c));return;}
  if(x=g("[data-cedit]")){if(ROLE==="admin")crewEdit(crewById(x.dataset.cedit));return;}
  if(g("[data-cadd]")){crewEdit(null);return;}
  if(x=g("[data-cday]")){cjEdit(null,{day:x.dataset.cday,crew:[x.dataset.ccrew]});return;}
});
$("#cjNew").onclick=()=>cjEdit(null);
$("#crewAdd").onclick=()=>crewEdit(null);
$("#cwPrev").onclick=()=>{cwStart=addD(cwStart,-7);renderCrew();};
$("#cwNext").onclick=()=>{cwStart=addD(cwStart,7);renderCrew();};
$("#cwToday").onclick=()=>{cwStart=dstr(new Date());renderCrew();};
$("#copyHire").onclick=()=>copyText($("#hireLink").value);


/* ---------- ชุดอุปกรณ์ (Set) + อุปกรณ์ในงานทีม ---------- */
function itemsTxt(m){return Object.keys(m||{}).filter(id=>S.items.some(i=>i.id===id)).map(id=>itemName(id)+((+m[id]>1)?" ×"+m[id]:"")).join(", ");}
function crewGearConflicts(itemId,a,b,skip){const out=[];CR.jobs.forEach(j=>{if(j.id===skip||j.status==="cancelled"||!(j.items||{})[itemId])return;const[x,y]=cjSpan(j);if(a<y&&x<b)out.push(tSpan(x,y)+" · งานทีม "+j.title);});return out;}
// ตัวเลือกอุปกรณ์ใช้ในหน้าต่างงานทีม / ชุดอุปกรณ์: sel = Map(itemId -> จำนวน)
function gearPicker(box,sel,opt){
  opt=opt||{};let q="";
  const draw=()=>{
    const sp=opt.span?opt.span():null;
    const kits=opt.kits!==false?(CR.kits||[]):[];
    const chosen=[...sel.keys()].filter(id=>S.items.some(i=>i.id===id));
    const list=S.items.filter(i=>!(opt.hide&&opt.hide.has(i.id))).filter(i=>!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q)).slice(0,q?60:40);
    const row=(i,on)=>{const n=sel.get(i.id)||1,Q=qtyOf(i.id),bn=badN(i),c=sp?conflicts(i.id,sp[0],sp[1],null,opt.skip):bn&&!okN(i)?["ส่งซ่อมอยู่"]:[];
      return `<div class="gp-r${on?" on":""}" data-gi="${i.id}"><span class="box">${CHECK}</span><span class="t"><b>${esc(i.name)}</b><small>${esc(i.code)}${Q>1?" · มี "+Q+(bn&&okN(i)?" ซ่อม "+bn:""):""}${c.length?` · <em>ติด: ${esc(c[0])}</em>`:""}</small></span>${on&&Q>1?`<span class="gp-q"><button type="button" data-gd="${i.id}">−</button><b>${n}</b><button type="button" data-gu="${i.id}">+</button></span>`:""}</div>`;};
    box.innerHTML=(kits.length?`<div class="gp-kits">${kits.map(k=>`<button type="button" data-gk="${k.id}">+ ${esc(k.name)}</button>`).join("")}</div>`:"")+
      (chosen.length?`<div class="gp-sel">${chosen.map(id=>row(S.items.find(i=>i.id===id),true)).join("")}</div>`:`<p class="note" style="margin:4px 0 8px">ยังไม่ได้เลือกอุปกรณ์</p>`)+
      `<div class="search gp-s"><input type="text" placeholder="ค้นหาเพื่อเพิ่มอุปกรณ์" value="${esc(q)}" data-gq></div><div class="gp-list">${list.filter(i=>!sel.has(i.id)).map(i=>row(i,false)).join("")}</div>`;
    const inp=box.querySelector("[data-gq]");if(opt._focus){inp.focus();inp.setSelectionRange(q.length,q.length);opt._focus=false;}
  };
  box.addEventListener("click",e=>{
    const k=e.target.closest("[data-gk]");if(k){const kit=(CR.kits||[]).find(x=>x.id===k.dataset.gk);Object.entries((kit||{}).items||{}).forEach(([id,n])=>{if(S.items.some(i=>i.id===id))sel.set(id,Math.min(Math.max(1,okQty(id)),Math.max(sel.get(id)||0,+n||1)));});toast("เพิ่ม "+kit.name);draw();return;}
    const u=e.target.closest("[data-gu]"),d=e.target.closest("[data-gd]");
    if(u||d){const id=(u||d).dataset[u?"gu":"gd"];sel.set(id,Math.min(opt.kits===false?qtyOf(id):Math.max(1,okQty(id)),Math.max(1,(sel.get(id)||1)+(u?1:-1))));draw();return;}
    const r=e.target.closest("[data-gi]");if(r){const id=r.dataset.gi;sel.has(id)?sel.delete(id):sel.set(id,1);draw();}
  });
  box.addEventListener("input",e=>{if(e.target.matches("[data-gq]")){q=e.target.value.trim().toLowerCase();opt._focus=true;draw();}});
  draw();return draw;
}
function renderKits(){
  const box=$("#kitList");if(!box)return;
  if(CR.missing){box.innerHTML="";return;}
  const ks=CR.kits||[];
  box.innerHTML=ks.length?`<div class="agenda">${ks.map(k=>{const n=Object.keys(k.items||{}).length;return `<button class="ag" data-kit="${k.id}"><i class="stripe" style="background:var(--blue)"></i><span class="t"><b>${esc(k.name)}${k.is_public?"":" · ใช้ภายใน"}</b><small>${n} รายการ · ${esc(itemsTxt(k.items))}</small></span></button>`;}).join("")}</div>`:`<div class="empty"><p>ยังไม่มีชุดอุปกรณ์ เช่น ชุดไฟ 3 ดวง, ชุดกล้อง A</p></div>`;
}
function kitEdit(k){
  if(ROLE!=="admin"){toast("เฉพาะ admin แก้ชุดอุปกรณ์");return;}
  const isNew=!k;k=k||{id:uid(),name:"",note:"",items:{},is_public:true,sort:(CR.kits||[]).length};
  const sel=new Map(Object.entries(k.items||{}).map(([a,b])=>[a,+b||1]));
  sheet({wide:true,html:`<h3>${isNew?"สร้างชุดอุปกรณ์":"แก้ชุดอุปกรณ์"}</h3>
    <label class="f">ชื่อชุด<input type="text" id="kN" value="${esc(k.name)}" placeholder="เช่น ชุดไฟ Aputure 3 ดวง"></label>
    <label class="f">คำอธิบาย<input type="text" id="kD" value="${esc(k.note)}" placeholder="ไม่บังคับ เช่น เหมาะกับสัมภาษณ์ในห้อง"></label>
    <div class="chk"><label><input type="checkbox" id="kP" ${k.is_public?"checked":""}> ให้ลูกค้า/คนยืมเลือกชุดนี้ได้</label></div>
    <div class="gh">อุปกรณ์ในชุด</div><div class="gp" id="kG"></div>
    <div class="acts">${isNew?"":`<button class="btn danger" data-v="del">ลบชุด</button>`}<button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">บันทึก</button></div>`,
  bind:(el,close)=>{
    gearPicker(el.querySelector("#kG"),sel,{kits:false});
    el.querySelector('[data-v="0"]').onclick=()=>close();
    const del=el.querySelector('[data-v="del"]');if(del)del.onclick=async()=>{close();if(!await confirmSheet("ลบชุด "+k.name+"?","อุปกรณ์ในชุดไม่ถูกลบ","ลบชุด",true))return;await sb.from("kits").delete().eq("id",k.id);loadCrew();};
    el.querySelector('[data-v="1"]').onclick=async()=>{
      const n=el.querySelector("#kN").value.trim();if(!n){toast("ใส่ชื่อชุด");return;}if(!sel.size){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");return;}
      const{error}=await sb.from("kits").upsert({id:k.id,name:n,note:el.querySelector("#kD").value.trim(),is_public:el.querySelector("#kP").checked,items:Object.fromEntries(sel),sort:k.sort||0,updated_at:new Date().toISOString()});
      if(error){toast(/kits|relation|schema/i.test(error.message||"")?"ต้องอัปเดตฐานข้อมูลก่อน (update-4)":"บันทึกไม่สำเร็จ");return;}
      close();toast("บันทึกชุดแล้ว");loadCrew();};
  }});
}
// สร้างเช็กลิสต์ออกกองจากอุปกรณ์ที่ลูกค้า/งานเลือกไว้: เพิ่มทั้งหมด หรือเลือกรายชิ้น และเพิ่มของอื่นได้
const ST_TH={accepted:"รับแล้ว",pending:"รอตอบ",declined:"ปฏิเสธ"};
function renderJobTeam(){const el=$("#jobTeam");if(!el)return;const J=job();if(!J){el.innerHTML="";return;}
  const cj=J.crewJobId&&CR.jobs.find(x=>x.id===J.crewJobId);
  if(!cj){el.innerHTML=`<button type="button" class="jt-add" data-jt="new"><span class="jt-ic">${ICN_USERS}</span><span><b>Assign ทีมงาน</b><small>เลือกคนในทีมให้งานนี้ ทีมจะได้แจ้งเตือนและลงปฏิทิน</small></span><em>+</em></button>`;return;}
  const t=cjTeam(cj.id).filter(a=>a.status!=="declined"||1),cc=id=>CR.crew.find(c=>c.id===id)||{name:"?"};
  const ok=t.filter(a=>a.status==="accepted").length;
  el.innerHTML=`<div class="jt"><div class="jt-h"><span><b>ทีมงาน</b><small>${t.length?`รับแล้ว ${ok}/${t.length} คน`:"ยังไม่มีคน"}</small></span><span class="jt-b"><button type="button" class="btn soft sm" data-jt="edit">แก้ทีม</button><button type="button" class="btn soft sm" data-jt="view">ดูงาน</button></span></div>
    <div class="jt-l">${t.map(a=>{const c=cc(a.crew_id);return `<span class="jt-p ${esc(a.status)}" title="${esc(c.name)} · ${ST_TH[a.status]||""}"><i style="background:${esc(c.color||"#8E8E93")}">${esc((c.name||"?").slice(0,2))}</i><span><b>${esc(c.name)}</b><small>${esc(c.position||"")}${c.position?" · ":""}${ST_TH[a.status]||""}</small></span></span>`;}).join("")||`<p class="note">กด “แก้ทีม” เพื่อเลือกคน</p>`}</div></div>`;}
const ICN_USERS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.5c2.4 0 4 1.4 4.5 3.8"/></svg>';
document.addEventListener("click",e=>{const b=e.target.closest("[data-jt]");if(!b)return;const J=job();const cj=J.crewJobId&&CR.jobs.find(x=>x.id===J.crewJobId);
  if(b.dataset.jt==="view"&&cj){cjDetail(cj);return;}
  if(b.dataset.jt==="edit"&&cj){cjEdit(cj);return;}
  if(!CR.loaded||CR.missing){toast("ระบบทีมยังไม่พร้อม ลองใหม่อีกครั้ง");return;}
  const items={};(J.itemIds||S.items.map(i=>i.id)).forEach(id=>items[id]=1);
  cjEdit(null,{base:{title:J.name,day:J.day||dstr(new Date()),day_end:J.dayEnd&&J.dayEnd>J.day?J.dayEnd:null,start_time:J.callT||"08:00",end_time:J.wrapT||"18:00",place:(J.meta||{}).place||"",client:(J.meta||{}).owner||"",items},
    onSave:id=>{const JJ=S.jobs.find(x=>x.id===J.id);if(JJ){JJ.crewJobId=id;save();}renderJobTeam();}});});
function checklistFrom(src){
  const req=new Map(Object.entries(src.items||{}).filter(([id])=>S.items.some(i=>i.id===id)).map(([id,n])=>[id,+n||1]));
  const sel=new Map(req);
  sheet({wide:true,html:`<h3>สร้างเช็กลิสต์ออกกอง</h3><p>${esc(src.title)}${src.who?" · "+esc(src.who):""} · ${src.span||""}</p>
    ${req.size?`<div class="gh"><span>อุปกรณ์ที่ขอ ${req.size} รายการ</span><span class="ckall"><button type="button" class="btn soft sm" data-all>เพิ่มทั้งหมด</button><button type="button" class="btn soft sm" data-none>ล้าง</button></span></div>
    <div class="tl" id="ckReq"></div>`:`<p class="note">ยังไม่มีอุปกรณ์ที่ขอ เลือกจากคลังด้านล่างได้</p>`}
    <div class="gh"><span>เพิ่มอุปกรณ์อื่นจากคลัง</span></div><div class="gp" id="ckMore"></div>
    <div class="acts"><button class="btn soft" data-v="0">ยกเลิก</button><button class="btn tape" data-v="1">สร้างเช็กลิสต์ (<span id="ckN">0</span>)</button></div>`,
  bind:(el,close)=>{
    const more=new Map();
    const draw=()=>{const r=el.querySelector("#ckReq");if(r)r.innerHTML=[...req].map(([id,n])=>{const it=S.items.find(i=>i.id===id),on=sel.has(id);return `<div class="tk ckr${on?" on":""}"><button type="button" class="box" data-ck="${id}" aria-pressed="${on}">${CHECK}</button><span class="t"><b>${esc(it.name)}${n>1?" ×"+n:""}</b><small>${esc(it.code)} · ${esc(it.cat||"")}</small></span></div>`;}).join("");
      el.querySelector("#ckN").textContent=new Set([...sel.keys(),...more.keys()]).size;};
    const r=el.querySelector("#ckReq");if(r)r.addEventListener("click",e=>{const b=e.target.closest("[data-ck]");if(!b)return;const id=b.dataset.ck;sel.has(id)?sel.delete(id):sel.set(id,req.get(id));draw();});
    const all=el.querySelector("[data-all]");if(all)all.onclick=()=>{req.forEach((n,id)=>sel.set(id,n));draw();};
    const none=el.querySelector("[data-none]");if(none)none.onclick=()=>{sel.clear();draw();};
    gearPicker(el.querySelector("#ckMore"),more,{hide:new Set(req.keys())});el.querySelector("#ckMore").addEventListener("click",()=>setTimeout(draw,0));
    draw();
    el.querySelector('[data-v="0"]').onclick=()=>close();
    el.querySelector('[data-v="1"]').onclick=()=>{const ids=[...new Set([...sel.keys(),...more.keys()])];if(!ids.length){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");return;}
      const nj={id:uid(),crewJobId:src.crewJobId||null,name:src.title,created:Date.now(),itemIds:ids,day:src.day||"",dayEnd:src.dayEnd||"",callT:src.callT||"",wrapT:src.wrapT||"",meta:{place:src.place||"",owner:src.who||""},out:{},in:{}};
      S.jobs.unshift(nj);S.activeJob=nj.id;save();close();setTab("list");toast("สร้างเช็กลิสต์ "+src.title+" · "+ids.length+" รายการ");};
  }});
}
function jobFromCrew(j){const[a,b]=cjSpan(j);checklistFrom({crewJobId:j.id,title:j.title,who:j.client,items:j.items||{},day:j.day,dayEnd:j.day_end||"",callT:j.start_time,wrapT:j.end_time,place:j.place,span:tSpan(a,b)});}
function jobFromLoan(l){const m={};(l.items||[]).forEach(id=>m[id]=+((l.qty||{})[id])||1);checklistFrom({title:"ยืม · "+l.name,who:l.name,items:m,day:l.from,dayEnd:l.to,callT:l.fromT,wrapT:l.toT,span:tSpan(lFrom(l),lTo(l))});}
$("#kitAdd").onclick=()=>kitEdit(null);
$("#kitList").addEventListener("click",e=>{const b=e.target.closest("[data-kit]");if(b)kitEdit((CR.kits||[]).find(k=>k.id===b.dataset.kit));});


/* ---------- แผนที่ + Call Sheet ---------- */
let _leaf=null;function loadLeaflet(){if(window.L)return Promise.resolve(window.L);if(_leaf)return _leaf;
  _leaf=new Promise((ok,no)=>{const c=document.createElement("link");c.rel="stylesheet";c.href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";document.head.appendChild(c);
    const sc=document.createElement("script");sc.src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";sc.onload=()=>ok(window.L);sc.onerror=no;document.head.appendChild(sc);});return _leaf;}
function mapLink(place,map){const m=String(map||"").trim();
  if(/^https:\/\//i.test(m))return m;
  const ll=m.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);if(ll)return "https://www.google.com/maps/search/?api=1&query="+ll[1]+","+ll[2];
  const q=m||String(place||"").trim();return q?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(q):"";}
function mapEmbed(place,map){const m=String(map||"").trim();let q="";
  const ll=m.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);if(ll)q=ll[1]+","+ll[2];
  else{const at=m.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||m.match(/[?&]q(?:uery)?=(-?\d+\.\d+),(-?\d+\.\d+)/);if(at)q=at[1]+","+at[2];else if(m&&!/^https?:/i.test(m))q=m;else q=String(place||"").trim();}
  return q?"https://maps.google.com/maps?q="+encodeURIComponent(q)+"&z=15&output=embed":"";}
function callSheetHtml(j){
  const t=ST(),sh=j.sheet||{},[a,b]=cjSpan(j),team=cjTeam(j.id).filter(x=>x.status!=="declined").map(x=>({x,c:crewById(x.crew_id)})).filter(o=>o.c);
  const ml=mapLink(j.place,sh.map),qr=ml?qrData(ml):"";
  const sch=(sh.schedule||[]).filter(r=>r.t||r.d);
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>Call Sheet · ${esc(j.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;600;700&display=swap" rel="stylesheet">
<style>@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:"IBM Plex Sans Thai",system-ui,sans-serif;color:#111;margin:0;font-size:12.5px}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${esc(t.accent||"#111")};padding-bottom:10px;margin-bottom:12px}
.top h1{margin:0;font-size:26px;letter-spacing:-.02em}.top .org{display:flex;gap:10px;align-items:center}.top img{height:44px}
.k{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#666;font-weight:600}
.big{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:12px}.big div{border:1px solid #ddd;border-radius:8px;padding:8px 10px}.big b{display:block;font-size:20px}
.loc{display:grid;grid-template-columns:1fr 96px;gap:12px;border:1px solid #ddd;border-radius:8px;padding:10px;margin-bottom:12px}.loc img{width:96px;height:96px}
.loc a{color:#0a58ca;word-break:break-all}
table{width:100%;border-collapse:collapse;margin-bottom:12px}th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f3f3;font-size:11px}
h2{font-size:13px;margin:14px 0 6px}.g3{display:grid;grid-template-columns:1.4fr 1fr;gap:10px;margin-bottom:12px}.g3 .box{border:1px solid #ddd;border-radius:8px;padding:8px 10px}.wxh{display:flex;gap:3px;margin-top:6px;flex-wrap:wrap}.wxh span{font-size:10px;text-align:center;border-radius:5px;background:#f3f3f3;padding:3px 4px;min-width:26px;line-height:1.3}.wxh .wet{background:#dbeafe;color:#1d4ed8;font-weight:700}ul{margin:0;padding-left:18px;columns:2}small{color:#777}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.box{border:1px solid #ddd;border-radius:8px;padding:8px 10px;min-height:40px}
@media screen{body{max-width:900px;margin:28px auto;padding:0 20px}}.bar{position:fixed;top:10px;right:10px}.bar button{font:inherit;padding:8px 14px;border-radius:8px;border:0;background:#111;color:#fff;cursor:pointer}@media print{.bar{display:none}}</style></head><body>
<div class="bar"><button onclick="print()">พิมพ์ / บันทึก PDF</button></div>
<div class="top"><div><div class="k">🎬 Call Sheet</div><h1>${esc(j.title)}</h1>${j.client?`<div>🤝 ลูกค้า: ${esc(j.client)}</div>`:""}</div><div class="org">${t.logo?`<img src="${t.logo}" alt="">`:""}<div style="text-align:right"><b>${esc(t.org||"")}</b><br>${esc(t.phone||"")}</div></div></div>
<div class="big"><div><span class="k">📅 วันที่</span><b>${fD(j.day)}${j.day_end&&j.day_end>j.day?" – "+fD(j.day_end):""}</b></div><div><span class="k">⏰ คอลทั่วไป</span><b>${esc(j.start_time)}</b></div><div><span class="k">🏁 คาดว่าเลิก</span><b>${esc(j.end_time)}</b></div></div>
<div class="loc"><div><span class="k">📍 สถานที่</span><div style="font-size:15px;font-weight:600">${esc(j.place||"–")}</div>${ml?`🗺 <a href="${esc(ml)}">${esc(ml)}</a>`:""}${sh.parking?`<div style="margin-top:6px"><span class="k">🅿️ ที่จอดรถ</span><br>${esc(sh.parking)}</div>`:""}</div>${qr?`<img src="${qr}" alt="QR แผนที่">`:""}</div>
${(()=>{const o=window.Site?Site.lines(sh,j.day):{};const ll=window.Site&&Site.parseLL(sh.map);const h=sh.hosp;return (o.sun||o.wx)?`<div class="g3">${o.wx?`<div class="box"><span class="k">🌦 สภาพอากาศ</span><br><b>${esc(o.wx)}</b>${o.wet?`<br>${esc(o.wet)}`:""}${sh.wx&&sh.wx.hours&&sh.wx.hours.length?`<div class="wxh">${sh.wx.hours.map(x=>`<span${x.p>=40?' class="wet"':""}>${x.h.slice(0,2)}<br>${Site.wxIcon(x.c)[0]}<br>${x.p}%</span>`).join("")}</div>`:""}</div>`:""}${o.sun?`<div class="box"><span class="k">🌅 พระอาทิตย์</span><br><b>${esc(o.sun)}</b><br>${esc(o.golden)}</div>`:""}</div>`:"";})()}
${sch.length?`<h2>⏱ ตารางเวลา</h2><table><tr><th style="width:70px">เวลา</th><th>รายละเอียด</th></tr>${sch.map(r=>`<tr><td><b>${esc(r.t||"")}</b></td><td>${esc(r.d||"")}</td></tr>`).join("")}</table>`:""}
<h2>👥 ทีมงาน</h2><table><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th style="width:70px">เวลาเรียก</th><th style="width:120px">โทร</th><th style="width:80px">สถานะ</th></tr>${team.map(o=>`<tr><td><b>${esc(o.c.name)}</b>${o.c.full_name?" "+esc(o.c.full_name):""}</td><td>${esc(o.c.position||"")}</td><td><b>${esc((sh.calls||{})[o.c.id]||j.start_time)}</b></td><td>${esc(o.c.phone||"")}</td><td>${o.x.status==="accepted"?"✅ ยืนยัน":"⏳ รอตอบ"}</td></tr>`).join("")||`<tr><td colspan="5">–</td></tr>`}</table>
<div class="g2" style="margin-top:12px"><div class="box"><span class="k">👕 การแต่งกาย / สิ่งที่ต้องเตรียม</span><br>${esc(sh.dress||"–")}</div><div class="box"><span class="k">🏥 โรงพยาบาลใกล้สุด</span><br>${esc(sh.hospital||"–")}${sh.hosp&&sh.hosp.lat?`${sh.hosp.km!=null?` · ${sh.hosp.km} กม.`:""}<br><a href="${esc(Site.gnav(sh.hosp.lat,sh.hosp.lng))}">🧭 นำทางไปโรงพยาบาล</a>`:""}</div></div>
${j.note?`<h2>📝 โน้ต</h2><div class="box">${esc(j.note).replace(/\n/g,"<br>")}</div>`:""}
</body></html>`;
}
async function freshWx(j){const sh=j.sheet||{},ll=window.Site&&Site.parseLL(sh.map);if(!ll||!j.day)return j;if(sh.wx&&sh.wx.day===j.day&&Date.now()-(sh.wx.at||0)<3*3600e3)return j;
  try{const w=await Site.weather(ll.lat,ll.lng,j.day,j.start_time,j.end_time);if(w.far)return j;const nsh=Object.assign({},sh,{wx:Object.assign(w,{day:j.day})});j.sheet=nsh;sb.from("crew_jobs").update({sheet:nsh}).eq("id",j.id).then(()=>{});}catch(e){}return j;}
function openCallSheet(j){const w=window.open("","_blank");if(!w){toast("เบราว์เซอร์บล็อกหน้าต่างใหม่ อนุญาตป๊อปอัปก่อน");return;}w.document.write("<p style='font-family:sans-serif;padding:20px'>กำลังเตรียม Call Sheet…</p>");freshWx(j).then(jj=>{w.document.open();w.document.write(callSheetHtml(jj));w.document.close();});}
function callSheetText(j){const t=ST(),sh=j.sheet||{},[a,b]=cjSpan(j),ml=mapLink(j.place,sh.map),L="━━━━━━━━━━━━";
  const d=new Date(a).toLocaleDateString("th-TH",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const team=cjTeam(j.id).filter(x=>x.status!=="declined").map(x=>({x,c:crewById(x.crew_id)})).filter(o=>o.c).sort((p,q)=>String((sh.calls||{})[p.c.id]||j.start_time).localeCompare(String((sh.calls||{})[q.c.id]||j.start_time)));
  const sch=(sh.schedule||[]).filter(r=>r.t||r.d);
  return [
    `🎬 CALL SHEET`,`《 ${j.title} 》`,t.org?`by ${t.org}`:"",L,
    `📅 ${d}${j.day_end&&j.day_end>j.day?" – "+fD(j.day_end):""}`,
    `⏰ คอล ${j.start_time} · เลิกประมาณ ${j.end_time}`,
    j.place?`📍 ${j.place}`:"",ml?`🗺 แผนที่: ${ml}`:"",sh.parking?`🅿️ ที่จอดรถ: ${sh.parking}`:"",
    sch.length?`${L}\n⏱ ตารางเวลา\n`+sch.map(r=>`🔹 ${r.t||"--:--"}  ${r.d||""}`).join("\n"):"",
    team.length?`${L}\n👥 ทีมงาน (เวลาเรียก)\n`+team.map(o=>`${(sh.calls||{})[o.c.id]||j.start_time}  ${o.c.name}${o.c.position?" · "+o.c.position:""}${o.c.phone?" · "+o.c.phone:""}${o.x.status==="pending"?" ⏳":" ✅"}`).join("\n"):"",
    ...(()=>{const o=window.Site?Site.lines(sh,j.day):{};return (o.wx||o.sun)?[L,o.wx||"",o.wet||"",o.sun||"",o.golden||""]:[];})(),
    (sh.dress||sh.hospital||j.note)?L:"",sh.dress?`👕 เตรียม: ${sh.dress}`:"",sh.hospital?`🏥 รพ.ใกล้สุด: ${sh.hospital}${sh.hosp&&sh.hosp.lat?` (${sh.hosp.km} กม.)\n🧭 ${Site.gnav(sh.hosp.lat,sh.hosp.lng)}`:""}`:"",j.note?`📝 ${j.note}`:"",
    t.phone?`${L}\n☎️ ติดต่อ ${t.org||"ออฟฟิศ"}: ${t.phone}`:""
  ].filter(Boolean).join("\n");}
function sendLine(text){const u="https://line.me/R/share?text="+encodeURIComponent(text);const w=window.open(u,"_blank");if(!w)location.href=u;}


/* ---------- ความคืบหน้าแยกทีม ---------- */
const jobProg=j=>WF.progress(j);
let cwView="queue",boardDepartment="production";
function renderBoard(){
  const box=$("#crewBoard"),dep=boardDepartment,stages=WF.stages[dep];if(!box)return;
  const jobs=CR.jobs.filter(j=>j.status!=="cancelled"&&WF.departments(j).includes(dep)&&(WF.stage(j,dep)!=="done"||cjSpan(j)[1]>Date.now()-30*864e5));
  box.innerHTML=`<div class="wf-board-head"><div class="chips" role="group" aria-label="ทีมที่ติดตาม">${["production","post"].map(k=>`<button type="button" data-board-dep="${k}" aria-pressed="${dep===k}">${WF.labels[k]}</button>`).join("")}</div><p class="note">ย้ายขั้นตอนของทีมนี้ได้อิสระ · เปิดการ์ดเพื่อเปลี่ยนสถานะบนมือถือ</p></div><div class="kb wf-board">${stages.map(([k,n])=>{const jobsHere=jobs.filter(j=>WF.stage(j,dep)===k).sort((a,b)=>cjSpan(a)[0]-cjSpan(b)[0]);
    return `<div class="kb-col" data-stage="${k}" data-dep="${dep}"><div class="kb-h"><b>${n}</b><span>${jobsHere.length}</span></div>${jobsHere.map(j=>{const p=WF.progress(j,dep),team=cjTeam(j.id).filter(a=>WF.eligible(a,dep));return `<button class="kb-c" data-cjob="${esc(j.id)}" draggable="true"><small>${WF.typeName(j)}</small><b>${esc(j.title)}</b><small>${fD(j.day)}${j.client?" · "+esc(j.client):""}</small><span class="kbar"><i style="width:${p.pct}%"></i></span><span class="kb-f"><span class="avs">${team.slice(0,4).map(a=>{const c=crewById(a.crew_id);return c?`<span class="av ${a.status}" style="--c:${esc(c.color)}" title="${esc(c.name)}">${esc(c.name.slice(0,2))}</span>`:"";}).join("")}</span><em>${p.n?p.d+"/"+p.n:p.pct+"%"}${p.late?` · เลยกำหนด ${p.late}`:""}</em></span></button>`;}).join("")||`<p class="kb-e">ไม่มีงาน</p>`}</div>`;}).join("")}</div>`;
}
async function setStage(j,dep,stage){
  if(!WF.departments(j).includes(dep)||!WF.stages[dep].some(s=>s[0]===stage))return false;
  const {data,error}=await sb.from("crew_jobs").update({[dep+"_stage"]:stage,updated_at:new Date().toISOString()}).eq("id",j.id).select("*").single();
  if(error){toast(/stage|schema cache|column/.test(error.message||"")?"ต้องอัปเดตฐานข้อมูลก่อน (update-7)":"บันทึกไม่สำเร็จ");return false;}
  Object.assign(j,data);return true;
}
async function saveTasks(j,tasks){const{error}=await sb.from("crew_jobs").update({tasks,updated_at:new Date().toISOString()}).eq("id",j.id);if(error){toast("บันทึกไม่สำเร็จ");return false;}j.tasks=tasks;return true;}
function progHtml(j){
  const deps=WF.departments(j),team=cjTeam(j.id).filter(a=>a.status!=="declined"),today=dstr(new Date());
  const taskHtml=t=>{const c=crewById(t.who);return `<div class="tk${t.done?" done":""}"><button type="button" class="box" data-tk="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="ติ๊ก ${esc(t.t)}">${CHECK}</button><span class="t"><b>${esc(t.t)}</b><small>${c?esc(c.name):"คนในทีมนี้"}${t.due?` · ส่ง ${fD(t.due)}`:""}${t.done&&t.by?` · ✓ ${esc(t.by)}`:""}${!t.done&&t.due&&t.due<today?` · <span style="color:var(--red)">เลยกำหนด</span>`:""}</small></span><select data-task-dep="${esc(t.id)}" aria-label="ย้ายทีมของ ${esc(t.t)}">${[...deps,"shared"].map(k=>`<option value="${k}" ${WF.taskDepartment(t)===k?"selected":""}>${WF.labels[k]}</option>`).join("")}</select><button type="button" class="iconbtn" data-tkx="${esc(t.id)}" aria-label="ลบ ${esc(t.t)}">×</button></div>`;};
  return `<div class="wf-heading"><b>${WF.typeName(j)}</b><small>สถานะและรายการงานแยกตามทีม</small></div>`+[...deps,"shared"].map(dep=>{
    const ts=WF.tasks(j,dep),p=dep==="shared"?null:WF.progress(j,dep),si=p?WF.stages[dep].findIndex(s=>s[0]===WF.stage(j,dep)):0;
    const people=team.filter(a=>WF.eligible(a,dep)).map(a=>crewById(a.crew_id)).filter(Boolean);
    return `<section class="wf-panel" data-workflow="${dep}"><div class="gh"><span>${WF.labels[dep]}</span><span>${p?p.pct+"%":ts.length+" รายการ"}</span></div>${p?`<div class="stg" role="group" aria-label="ขั้นตอน${WF.labels[dep]}">${WF.stages[dep].map(([k,n],i)=>`<button type="button" data-stg="${k}" data-dep="${dep}" aria-pressed="${i===si}" class="${i<si?"past":i===si?"cur":""}">${n}</button>`).join("")}</div><span class="kbar wf-meter"><i style="width:${p.pct}%"></i></span>`:""}
    <div class="tl">${ts.map(taskHtml).join("")||`<p class="note">ยังไม่มีรายการของ${WF.labels[dep]}</p>`}</div>
    <div class="tkadd"><input type="text" data-task-title="${dep}" aria-label="รายการใหม่ของ${WF.labels[dep]}" placeholder="${dep==="post"?"เช่น ส่งตัดต่อรอบแรก":dep==="production"?"เช่น สำรองและส่งฟุตเทจ":"เช่น นัดหมายลูกค้า"}"><select data-task-who="${dep}" aria-label="ผู้รับผิดชอบ${WF.labels[dep]}"><option value="">คนในทีมนี้</option>${people.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select><input type="date" data-task-due="${dep}" aria-label="กำหนดส่ง${WF.labels[dep]}"><button type="button" class="btn sm" data-task-add="${dep}">เพิ่ม</button></div></section>`;
  }).join("");
}
function bindProg(el,j,redraw){
  const run=async(b,fn)=>{b.disabled=true;try{if(await fn()){redraw();renderCrew();}}finally{b.disabled=false;}};
  el.querySelectorAll("[data-stg]").forEach(b=>b.onclick=()=>run(b,()=>setStage(j,b.dataset.dep,b.dataset.stg)));
  el.querySelectorAll("[data-tk]").forEach(b=>b.onclick=()=>run(b,()=>saveTasks(j,(j.tasks||[]).map(t=>t.id===b.dataset.tk?Object.assign({},t,{done:!t.done,at:!t.done?Date.now():null,by:!t.done?(ME_NAME||ME_EMAIL):null}):t))));
  el.querySelectorAll("[data-tkx]").forEach(b=>b.onclick=()=>run(b,()=>saveTasks(j,(j.tasks||[]).filter(t=>t.id!==b.dataset.tkx))));
  el.querySelectorAll("[data-task-dep]").forEach(b=>b.onchange=()=>run(b,()=>saveTasks(j,(j.tasks||[]).map(t=>t.id===b.dataset.taskDep?Object.assign({},t,{department:b.value,who:""}):t))));
  const add=async dep=>{const input=el.querySelector(`[data-task-title="${dep}"]`),t=input.value.trim();if(!t){input.focus();return;}const b=el.querySelector(`[data-task-add="${dep}"]`);await run(b,()=>saveTasks(j,(j.tasks||[]).concat({id:uid(),t,department:dep,who:el.querySelector(`[data-task-who="${dep}"]`).value,due:el.querySelector(`[data-task-due="${dep}"]`).value,done:false})));el.querySelector(`[data-task-title="${dep}"]`).focus();};
  el.querySelectorAll("[data-task-add]").forEach(b=>b.onclick=()=>add(b.dataset.taskAdd));
  el.querySelectorAll("[data-task-title]").forEach(b=>b.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();add(b.dataset.taskTitle);}});
}
$("#cwView").addEventListener("click",e=>{const b=e.target.closest("[data-cv]");if(!b)return;cwView=b.dataset.cv;renderCrew();});
$("#crewBoard").addEventListener("click",e=>{e.stopPropagation();const dep=e.target.closest("[data-board-dep]");if(dep){boardDepartment=dep.dataset.boardDep;renderBoard();return;}const c=e.target.closest("[data-cjob]");if(c)cjDetail(CR.jobs.find(j=>j.id===c.dataset.cjob));});
let dragJob=null,dragDep=null;
$("#crewBoard").addEventListener("dragstart",e=>{const c=e.target.closest("[data-cjob]");dragJob=c?c.dataset.cjob:null;dragDep=boardDepartment;if(c&&e.dataTransfer)e.dataTransfer.setData("text/plain",dragJob);});
$("#crewBoard").addEventListener("dragend",()=>{dragJob=null;dragDep=null;});
$("#crewBoard").addEventListener("dragover",e=>{if(dragJob&&e.target.closest(".kb-col"))e.preventDefault();});
$("#crewBoard").addEventListener("drop",async e=>{const col=e.target.closest(".kb-col");if(!col||!dragJob||col.dataset.dep!==dragDep)return;e.preventDefault();const j=CR.jobs.find(x=>x.id===dragJob),dep=dragDep;dragJob=null;dragDep=null;if(j&&WF.stage(j,dep)!==col.dataset.stage&&await setStage(j,dep,col.dataset.stage))renderCrew();});


setTab("scan");
})();


