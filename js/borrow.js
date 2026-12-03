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
let CAT={items:[],busy:[],org:""},sel=new Set(),catF="",loaded=false;

const t0=dstr(new Date());$("#bFrom").value=t0;$("#bTo").value=t0;$("#bFrom").min=t0;$("#bTo").min=t0;
const prof=ls.get(PK,{});["Name","Phone","OrgIn"].forEach(k=>{if(prof[k])$("#b"+k).value=prof[k];});

const byId=id=>CAT.items.find(i=>i.id===id);
function busyOf(id,a,b){return CAT.busy.find(x=>x.i===id&&a<x.b&&x.a<b);}
function rng(){return[tsOf($("#bFrom").value,$("#bFromT").value),tsOf($("#bTo").value,$("#bToT").value)];}
const v=id=>$(id).value.trim();

function render(){
  const q=v("#bSearch").toLowerCase(),[F,T]=rng(),ok=isFinite(F)&&isFinite(T)&&T>F,onlyFree=$("#bAvail").checked;
  if(CAT.org)$("#bOrg").textContent="จาก "+CAT.org+" · ไม่ต้องสมัครสมาชิก";
  $("#bDur").classList.toggle("bad",!ok);$("#bDur").lastElementChild.textContent=ok?durTxt(T-F):"เวลาคืนต้องหลังเวลารับ";
  $("#st1").classList.toggle("ok",!!(v("#bName")&&v("#bPhone")));$("#st2").classList.toggle("ok",ok);$("#st3").classList.toggle("ok",sel.size>0);
  if(loaded){
    if(!CAT.items.length){$("#bCats").innerHTML="";$("#bItems").innerHTML=`<div class="empty"><p>ยังไม่มีอุปกรณ์ให้ยืม</p></div>`;}
    else{
      const cn={};CAT.items.forEach(i=>{const c=i.cat||"อื่น ๆ";cn[c]=(cn[c]||0)+1;});
      const cs=Object.keys(cn).sort((a,b)=>a.localeCompare(b,"th"));if(catF&&!cn[catF])catF="";
      $("#bCats").innerHTML=cs.length>1?`<button type="button" data-c="" aria-pressed="${!catF}">ทั้งหมด<span>${CAT.items.length}</span></button>`+cs.map(c=>`<button type="button" data-c="${esc(c)}" aria-pressed="${catF===c}">${esc(c)}<span>${cn[c]}</span></button>`).join(""):"";
      const items=CAT.items.filter(i=>(!catF||(i.cat||"อื่น ๆ")===catF)&&(!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q))&&(!onlyFree||!ok||!busyOf(i.id,F,T)||sel.has(i.id)));
      items.sort((a,b)=>(a.cat||"").localeCompare(b.cat||"","th")||String(a.code).localeCompare(String(b.code)));
      $("#bItems").innerHTML=(items.length?`<div class="tiles">${items.map(i=>{const busy=ok&&busyOf(i.id,F,T),on=sel.has(i.id);
        return `<button type="button" class="tile${on?" on":""}${busy?" busy":""}" data-pi="${esc(i.id)}" aria-pressed="${on}"><span class="ck">${CHECK}</span><b>${esc(i.name)}</b><span class="cat">${esc(i.cat||"อื่น ๆ")} · <code>${esc(i.code)}</code></span><span class="st">${busy?"ไม่ว่าง "+tSpan(busy.a,busy.b):"ว่าง"}</span></button>`;}).join("")}</div>`:"")||`<div class="empty"><p>ไม่พบอุปกรณ์ที่ค้นหา</p></div>`;
    }
  }
  $("#bCount").textContent=sel.size?"เลือกแล้ว "+sel.size+" ชิ้น":"";
  // summary
  $("#sWho").textContent=v("#bName")?(v("#bName")+(v("#bPhone")?" · "+v("#bPhone"):"")):"–";
  $("#sWhen").textContent=ok?tSpan(F,T):"–";
  const ids=[...sel].filter(byId),busyN=ok?ids.filter(id=>busyOf(id,F,T)).length:0;
  $("#sSel").innerHTML=ids.length?ids.map(id=>{const i=byId(id),b=ok&&busyOf(id,F,T);return `<div class="si${b?" busy":""}"><span title="${esc(i.name)}">${esc(i.name)}${b?" · ไม่ว่าง":""}</span><button type="button" data-rm="${esc(id)}" aria-label="เอาออก">×</button></div>`;}).join(""):`<p class="none">ยังไม่ได้เลือกอุปกรณ์</p>`;
  $("#sWarn").hidden=!busyN;$("#sWarn").textContent=busyN?busyN+" ชิ้นมีคนจองช่วงนี้ ส่งได้ แต่อาจไม่ได้รับอนุมัติ":"";
  $("#mCnt").textContent=sel.size?"เลือก "+sel.size+" ชิ้น":"ยังไม่ได้เลือกอุปกรณ์";$("#mWhen").textContent=ok?tSpan(F,T):"";
  $$pre();
}
function $$pre(){const F=v("#bFrom"),T=v("#bTo"),ft=v("#bFromT"),tt=v("#bToT");
  document.querySelectorAll("#bPre button").forEach(b=>{const p=b.dataset.p,on=p==="half"?(F===T&&ft==="09:00"&&tt==="13:00"):(T===addD(F,+p-1)&&ft==="09:00"&&tt==="18:00");b.setAttribute("aria-pressed",on);});}

async function loadCatalog(){
  if(!sb){loaded=true;$("#bItems").innerHTML=`<div class="empty"><p>หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</p></div>`;return;}
  const{data,error}=await sb.rpc("public_catalog");
  if(error){$("#bItems").innerHTML=`<div class="empty"><p>โหลดรายการอุปกรณ์ไม่สำเร็จ ลองเปิดหน้านี้ใหม่</p></div>`;return;}
  CAT=Object.assign({items:[],busy:[],org:""},data||{});
  CAT.busy=(CAT.busy||[]).map(b=>({i:b.i,a:tsOf(b.f,b.ft||"00:00"),b:tsOf(b.t,b.tt||"23:59")}));
  loaded=true;render();
}
async function loadMine(){
  const toks=ls.get(TK,[]);if(!sb||!toks.length)return;
  const{data,error}=await sb.rpc("request_status",{p_tokens:toks});if(error||!data)return;
  $("#bMine").innerHTML=data.length?`<div class="agenda">${data.map(x=>{const s=ST[x.status]||["",""];
    return `<div class="ag static"><i class="stripe" style="background:${x.status==="rejected"?"var(--red)":x.status==="returned"?"var(--green)":x.status==="approved"?"var(--blue)":"var(--orange)"}"></i><span class="t"><b>${tSpan(tsOf(x.from,x.ft),tsOf(x.to,x.tt))} · ${(x.items||[]).length} ชิ้น</b><small>${esc((x.items||[]).join(", "))}</small></span><span class="pill ${s[1]}">${s[0]}</span></div>`;}).join("")}</div>`:`<p class="none">ยังไม่มีคำขอจากเครื่องนี้</p>`;
}

$("#bItems").addEventListener("click",e=>{const b=e.target.closest("[data-pi]");if(!b)return;const id=b.dataset.pi;sel.has(id)?sel.delete(id):sel.add(id);render();});
$("#sSel").addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(!b)return;sel.delete(b.dataset.rm);render();});
$("#bCats").addEventListener("click",e=>{const b=e.target.closest("[data-c]");if(!b)return;catF=b.dataset.c;render();});
$("#bPre").addEventListener("click",e=>{const b=e.target.closest("[data-p]");if(!b)return;const p=b.dataset.p,F=v("#bFrom")||t0;
  if(p==="half"){$("#bTo").value=F;$("#bFromT").value="09:00";$("#bToT").value="13:00";}else{$("#bTo").value=addD(F,+p-1);$("#bFromT").value="09:00";$("#bToT").value="18:00";}render();});
["#bName","#bPhone","#bOrgIn","#bSearch","#bFrom","#bTo","#bFromT","#bToT","#bAvail"].forEach(id=>$(id).addEventListener("input",e=>{
  if(id==="#bFrom"&&$("#bTo").value<$("#bFrom").value)$("#bTo").value=$("#bFrom").value;
  if(id==="#bName"||id==="#bPhone")e.target.classList.remove("err");render();}));
$("#bAvail").addEventListener("change",render);
$("#bRefresh").onclick=()=>{loadCatalog();loadMine();toast("อัปเดตแล้ว");};

let sending=false;
async function send(){
  if(sending)return;
  const F=v("#bFrom"),T=v("#bTo"),FT=v("#bFromT"),TT=v("#bToT");
  const need=(id,msg)=>{toast(msg);const el=$(id);el.classList.add("err");el.scrollIntoView({behavior:"smooth",block:"center"});setTimeout(()=>el.focus({preventScroll:true}),300);};
  if(!v("#bName"))return need("#bName","ใส่ชื่อผู้ยืม");
  if(!v("#bPhone"))return need("#bPhone","ใส่เบอร์โทร");
  if(!(tsOf(T,TT)>tsOf(F,FT))){toast("เวลาคืนต้องหลังเวลารับ");$("#st2").scrollIntoView({behavior:"smooth",block:"center"});return;}
  if(!sel.size){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");$("#st3").scrollIntoView({behavior:"smooth",block:"start"});return;}
  if(!sb){toast("หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์");return;}
  sending=true;const btns=[$("#bSend"),$("#mSend")];btns.forEach(b=>{b.disabled=true;b.dataset.t=b.textContent;b.textContent="กำลังส่ง…";});
  const{data,error}=await sb.rpc("submit_request",{p_name:v("#bName"),p_phone:v("#bPhone"),p_org:v("#bOrgIn"),p_note:v("#bNote"),p_from:F,p_to:T,p_items:[...sel],p_from_time:FT,p_to_time:TT});
  sending=false;btns.forEach(b=>{b.disabled=false;b.textContent=b.dataset.t;});
  if(error){toast(error.message||"ส่งคำขอไม่สำเร็จ ลองใหม่");return;}
  ls.set(TK,[data,...ls.get(TK,[])].slice(0,50));ls.set(PK,{Name:v("#bName"),Phone:v("#bPhone"),OrgIn:v("#bOrgIn")});
  sel.clear();$("#bNote").value="";render();await loadMine();
  toast("ส่งคำขอแล้ว รอเจ้าของอนุมัติ");$("#bMine").scrollIntoView({behavior:"smooth",block:"center"});
}
$("#bSend").onclick=send;$("#mSend").onclick=send;
document.addEventListener("visibilitychange",()=>{if(!document.hidden)loadMine();});
setInterval(()=>{if(!document.hidden)loadMine();},30000);
render();loadCatalog();loadMine();
})();
