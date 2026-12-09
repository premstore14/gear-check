// ตัวเลือกวัน/เวลาแบบใหม่ ใช้แทนของเบราว์เซอร์ทุกช่อง input[type=date] / input[type=time]
(function(){
const TH_M=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."],TH_MF=["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"],TH_D=["อา","จ","อ","พ","พฤ","ศ","ส"];
const p2=n=>String(n).padStart(2,"0"),ds=d=>d.getFullYear()+"-"+p2(d.getMonth()+1)+"-"+p2(d.getDate()),pd=s=>{const[a,b,c]=String(s).split("-").map(Number);return new Date(a,b-1,c);};
const fmtD=v=>{if(!v)return "เลือกวันที่";const d=pd(v);return TH_D[d.getDay()]+". "+d.getDate()+" "+TH_M[d.getMonth()]+" "+String(d.getFullYear()+543).slice(2);};
const IC={d:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',t:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'};
function fire(inp){inp.dispatchEvent(new Event("input",{bubbles:true}));inp.dispatchEvent(new Event("change",{bubbles:true}));}
function sync(inp){const b=inp._pk;if(!b)return;const v=inp.value,t=inp.type==="date"?fmtD(v):(v||"--:--");if(b._t!==t){b.querySelector("span").textContent=t;b._t=t;}b.classList.toggle("empty",!v);b.disabled=inp.disabled;}
function enhance(inp){
  if(inp._pk||inp.dataset.native!==undefined)return;
  const b=document.createElement("button");b.type="button";b.className="pk-btn pk-"+(inp.type==="date"?"d":"t");b.innerHTML=(inp.type==="date"?IC.d:IC.t)+"<span></span>";
  b.setAttribute("aria-label",inp.getAttribute("aria-label")||(inp.type==="date"?"เลือกวันที่":"เลือกเวลา"));
  inp.classList.add("pk-src");inp.tabIndex=-1;inp.setAttribute("aria-hidden","true");inp.after(b);inp._pk=b;
  b.addEventListener("click",e=>{e.preventDefault();open(inp,b);});sync(inp);
}
let pop=null;
function close(){if(pop){pop.remove();pop=null;document.removeEventListener("mousedown",outside,true);}}
function outside(e){if(pop&&!pop.contains(e.target)&&!e.target.closest(".pk-btn"))close();}
function place(b){const r=b.getBoundingClientRect(),mob=innerWidth<560;
  if(mob){pop.classList.add("mob");return;}
  const w=pop.offsetWidth,h=pop.offsetHeight;let x=Math.min(r.left,innerWidth-w-12),y=r.bottom+6;if(y+h>innerHeight-8)y=Math.max(8,r.top-h-6);
  pop.style.left=Math.max(12,x)+"px";pop.style.top=y+"px";}
function open(inp,b){
  close();pop=document.createElement("div");pop.className="pk-pop";(b.closest(".sheet")||document.body).appendChild(pop);
  if(inp.type==="date")dateView(inp,b);else timeView(inp,b);
  place(b);setTimeout(()=>document.addEventListener("mousedown",outside,true),0);
}
function dateView(inp,b){
  let cur=inp.value?pd(inp.value):new Date();cur=new Date(cur.getFullYear(),cur.getMonth(),1);
  const min=inp.min||"",max=inp.max||"",today=ds(new Date());
  const SF=inp._pkState||window.pkDayState;
  const draw=()=>{const y=cur.getFullYear(),m=cur.getMonth(),st=new Date(y,m,1-cur.getDay());let g="",any=false;
    for(let k=0;k<42;k++){const d=new Date(st.getFullYear(),st.getMonth(),st.getDate()+k),v=ds(d),off=(min&&v<min)||(max&&v>max);
      g+=`<button type="button" data-v="${v}" class="${d.getMonth()!==m?"o ":""}${v===today?"t ":""}${v===inp.value?"s ":""}${d.getDay()%6===0?"w ":""}${(()=>{if(!SF||off||v<today)return"";let r="";try{r=SF(v,inp)||"";}catch(e){}if(r)any=true;return r==="b"?"bz":r==="f"?"fr":"";})()}" ${off?"disabled":""}>${d.getDate()}</button>`;}
    pop.innerHTML=`<div class="pk-h"><button type="button" data-n="-1" aria-label="เดือนก่อน">‹</button><b>${TH_MF[m]} ${y+543}</b><button type="button" data-n="1" aria-label="เดือนถัดไป">›</button></div><div class="pk-w">${TH_D.map(x=>`<span>${x}</span>`).join("")}</div><div class="pk-g">${g}</div>${any?`<div class="pk-lg"><span><i class="fr"></i>ว่าง</span><span><i class="bz"></i>ไม่ว่าง</span></div>`:""}<div class="pk-f"><button type="button" data-q="0">วันนี้</button><button type="button" data-q="1">พรุ่งนี้</button><button type="button" data-q="7">อีก 7 วัน</button></div>`;};
  draw();
  pop.addEventListener("click",e=>{const n=e.target.closest("[data-n]"),v=e.target.closest("[data-v]"),q=e.target.closest("[data-q]");
    if(n){cur=new Date(cur.getFullYear(),cur.getMonth()+ +n.dataset.n,1);draw();return;}
    const pick=val=>{if((min&&val<min)||(max&&val>max))return;inp.value=val;fire(inp);sync(inp);close();b.focus();};
    if(v)pick(v.dataset.v);if(q){const d=new Date();d.setDate(d.getDate()+ +q.dataset.q);pick(ds(d));}});
}
function timeView(inp,b){
  const[h0,m0]=(inp.value||"").split(":");let H=h0||"",M=m0||"00";
  const hrs=Array.from({length:24},(_,i)=>p2((i+5)%24)),mins=["00","15","30","45"],quick=["06:00","07:00","08:00","09:00","12:00","13:00","18:00","20:00"];
  const draw=()=>{pop.innerHTML=`<div class="pk-h"><b>เลือกเวลา</b><span class="pk-now">${H?H+":"+M:"--:--"}</span></div><div class="pk-q">${quick.map(t=>`<button type="button" data-t="${t}" class="${inp.value===t?"s":""}">${t}</button>`).join("")}</div><div class="pk-lbl">ชั่วโมง</div><div class="pk-hr">${hrs.map(h=>`<button type="button" data-h="${h}" class="${h===H?"s":""}">${h}</button>`).join("")}</div><div class="pk-lbl">นาที</div><div class="pk-mn">${mins.map(m=>`<button type="button" data-m="${m}" class="${m===M?"s":""}">:${m}</button>`).join("")}</div><div class="pk-f"><button type="button" class="ok" data-ok>ตกลง</button></div>`;};
  draw();
  const set=()=>{if(!H)return;inp.value=H+":"+M;fire(inp);sync(inp);};
  pop.addEventListener("click",e=>{const t=e.target.closest("[data-t]"),h=e.target.closest("[data-h]"),m=e.target.closest("[data-m]");
    if(t){inp.value=t.dataset.t;fire(inp);sync(inp);close();b.focus();return;}
    if(h){H=h.dataset.h;set();draw();return;}if(m){M=m.dataset.m;if(!H)H="08";set();close();b.focus();return;}
    if(e.target.closest("[data-ok]")){set();close();b.focus();}});
}
function scan(root){(root.querySelectorAll?root:document).querySelectorAll('input[type=date],input[type=time]').forEach(enhance);}
scan(document);
new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1){if(n.matches&&n.matches('input[type=date],input[type=time]'))enhance(n);else scan(n);}}))).observe(document.documentElement,{childList:true,subtree:true});
setInterval(()=>document.querySelectorAll(".pk-src").forEach(sync),250);
addEventListener("keydown",e=>{if(e.key==="Escape")close();});
addEventListener("resize",close);
})();
