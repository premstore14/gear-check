// Public borrow page: no login. Reads the catalog and submits requests through
// security-definer RPCs, so this page can never touch the team's data directly.
(function(){
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>';
const pad2=n=>String(n).padStart(2,"0");
const dstr=d=>d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
const pd=s=>{const[a,b,c]=String(s).split("-").map(Number);return new Date(a,b-1,c);};
const addD=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return dstr(d);};
const fD=s=>s?pd(String(s).slice(0,10)).toLocaleDateString("th-TH",{day:"numeric",month:"short"}):"";
const dRange=(a,b)=>!a?"":(!b||b===a?fD(a):fD(a)+" – "+fD(b));
const tsOf=(d,t)=>{if(!d)return NaN;const[a,b,c]=String(d).slice(0,10).split("-").map(Number);const[h,m]=String(t||"00:00").split(":").map(Number);return new Date(a,b-1,c,h||0,m||0).getTime();};
const fT=ts=>{const d=new Date(ts);return pad2(d.getHours())+":"+pad2(d.getMinutes());};
const tSpan=(a,b)=>dstr(new Date(a))===dstr(new Date(b))?fD(dstr(new Date(a)))+" "+fT(a)+"–"+fT(b):fD(dstr(new Date(a)))+" "+fT(a)+" → "+fD(dstr(new Date(b)))+" "+fT(b);
const durTxt=ms=>{let m=Math.round(Math.abs(ms)/60000);const d=Math.floor(m/1440);m-=d*1440;const h=Math.floor(m/60);m-=h*60;return [d?d+" วัน":"",h?h+" ชม.":"",(!d&&m)?m+" น.":""].filter(Boolean).join(" ")||"0 น.";};
const ST={pending:["รออนุมัติ","wait"],approved:["อนุมัติแล้ว รอรับของ","blue"],out:["ยืมอยู่","wait"],returned:["คืนแล้ว","ok"],rejected:["ไม่อนุมัติ","miss"]};
const TK="gear-borrow-tokens",PK="gear-borrow-profile";
const ls={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d;}catch(e){return d;}},set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),2600);}

const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:false}}):null;
let CAT={items:[],busy:[],org:""},sel=new Set();

const t0=dstr(new Date());$("#bFrom").value=t0;$("#bTo").value=addD(t0,1);$("#bFrom").min=t0;$("#bTo").min=t0;
const prof=ls.get(PK,{});["Name","Phone","OrgIn"].forEach(k=>{if(prof[k])$("#b"+k).value=prof[k];});

function busyOf(id,a,b){return CAT.busy.find(x=>x.i===id&&a<x.b&&x.a<b);}
function rng(){return[tsOf($("#bFrom").value,$("#bFromT").value),tsOf($("#bTo").value,$("#bToT").value)];}
function render(){
  $("#bOrg").textContent=CAT.org?"จาก "+CAT.org:"";
  const q=$("#bSearch").value.trim().toLowerCase(),[F,T]=rng();
  const ok=isFinite(F)&&isFinite(T)&&T>F;$("#bDur").classList.toggle("bad",!ok);$("#bDur").lastElementChild.textContent=ok?durTxt(T-F):"เวลาคืนต้องหลังเวลารับ";
  if(CAT.items.length){
    const items=CAT.items.filter(i=>!q||i.name.toLowerCase().includes(q)||String(i.code).toLowerCase().includes(q));
    const g={};items.forEach(i=>(g[i.cat||"อื่น ๆ"]||=[]).push(i));
    $("#bItems").innerHTML=Object.keys(g).sort((a,b)=>a.localeCompare(b,"th")).map(c=>`<div class="sec"><h3><span>${esc(c)}</span><span>${g[c].length}</span></h3><div class="items">${g[c].map(i=>{const busy=busyOf(i.id,F,T),on=sel.has(i.id);
      return `<button type="button" class="item${on?" done":""}${busy?" busy":""}" data-pi="${esc(i.id)}" aria-pressed="${on}"><span class="box">${CHECK}</span><span class="t"><b>${esc(i.name)}</b><small${busy?' class="warn" style="color:var(--orange)"':""}>${busy?"ไม่ว่าง "+tSpan(busy.a,busy.b):esc(i.code)}</small></span></button>`;}).join("")}</div></div>`).join("")||`<div class="empty"><p>ไม่พบอุปกรณ์ที่ค้นหา</p></div>`;
  }
  $("#bCount").textContent=sel.size?"เลือก "+sel.size+" ชิ้น":"";
}
async function loadCatalog(){
  if(!sb){$("#bItems").innerHTML=`<div class="empty"><p>หน้านี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์</p></div>`;return;}
  const{data,error}=await sb.rpc("public_catalog");
  if(error){$("#bItems").innerHTML=`<div class="empty"><p>โหลดรายการอุปกรณ์ไม่สำเร็จ ลองเปิดหน้านี้ใหม่</p></div>`;return;}
  CAT=Object.assign({items:[],busy:[],org:""},data||{});
  CAT.busy=(CAT.busy||[]).map(b=>({i:b.i,a:tsOf(b.f,b.ft||"00:00"),b:tsOf(b.t,b.tt||"23:59")}));
  if(!CAT.items.length)$("#bItems").innerHTML=`<div class="empty"><p>ยังไม่มีอุปกรณ์ให้ยืม</p></div>`;
  render();
}
async function loadMine(){
  const toks=ls.get(TK,[]);if(!sb||!toks.length)return;
  const{data,error}=await sb.rpc("request_status",{p_tokens:toks});if(error||!data)return;
  $("#bMine").innerHTML=data.length?`<div class="agenda">${data.map(x=>{const s=ST[x.status]||["",""];
    return `<div class="ag static"><i class="stripe" style="background:${x.status==="rejected"?"var(--red)":x.status==="returned"?"var(--green)":x.status==="approved"?"var(--blue)":"var(--orange)"}"></i><span class="t"><b>${tSpan(tsOf(x.from,x.ft),tsOf(x.to,x.tt))} · ${(x.items||[]).length} ชิ้น</b><small>${esc((x.items||[]).join(", "))}</small></span><span class="pill ${s[1]}">${s[0]}</span></div>`;}).join("")}</div>`:`<div class="empty"><p>ยังไม่มีคำขอจากเครื่องนี้</p></div>`;
}
$("#bItems").addEventListener("click",e=>{const b=e.target.closest("[data-pi]");if(!b)return;const id=b.dataset.pi;sel.has(id)?sel.delete(id):sel.add(id);render();});
["#bSearch","#bFrom","#bTo","#bFromT","#bToT"].forEach(id=>$(id).addEventListener("input",()=>{if(id==="#bFrom"&&$("#bTo").value<$("#bFrom").value)$("#bTo").value=$("#bFrom").value;render();}));
$("#bRefresh").onclick=()=>{loadCatalog();loadMine();toast("อัปเดตแล้ว");};
$("#bSend").onclick=async()=>{
  const v=id=>$(id).value.trim(),F=v("#bFrom"),T=v("#bTo"),FT=v("#bFromT"),TT=v("#bToT");
  if(!v("#bName")){toast("ใส่ชื่อผู้ยืม");$("#bName").focus();return;}
  if(!v("#bPhone")){toast("ใส่เบอร์โทร");$("#bPhone").focus();return;}
  if(!sel.size){toast("เลือกอุปกรณ์อย่างน้อย 1 ชิ้น");return;}
  if(!(tsOf(T,TT)>tsOf(F,FT))){toast("เวลาคืนต้องหลังเวลารับ");return;}
  const busy=[...sel].filter(i=>busyOf(i,tsOf(F,FT),tsOf(T,TT)));
  if(busy.length&&!confirmBusy(busy.length))return;
  const btn=$("#bSend");btn.disabled=true;btn.textContent="กำลังส่ง…";
  const{data,error}=await sb.rpc("submit_request",{p_name:v("#bName"),p_phone:v("#bPhone"),p_org:v("#bOrgIn"),p_note:v("#bNote"),p_from:F,p_to:T,p_items:[...sel],p_from_time:FT,p_to_time:TT});
  btn.disabled=false;btn.textContent="ส่งคำขอยืม";
  if(error){toast(error.message||"ส่งคำขอไม่สำเร็จ ลองใหม่");return;}
  ls.set(TK,[data,...ls.get(TK,[])].slice(0,50));ls.set(PK,{Name:v("#bName"),Phone:v("#bPhone"),OrgIn:v("#bOrgIn")});
  sel.clear();$("#bNote").value="";render();await loadMine();
  toast("ส่งคำขอแล้ว รอเจ้าของอนุมัติ");$("#bMine").scrollIntoView({behavior:"smooth",block:"start"});
};
let warned=false;
function confirmBusy(n){if(warned)return true;warned=true;toast(n+" ชิ้นไม่ว่างช่วงนี้ กดส่งอีกครั้งถ้ายังต้องการขอ");return false;}
document.addEventListener("visibilitychange",()=>{if(!document.hidden){loadMine();}});
setInterval(()=>{if(!document.hidden)loadMine();},30000);
loadCatalog();loadMine();
})();
