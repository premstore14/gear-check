// การ์ด "แจ้งเตือนทาง LINE" ใช้ร่วมกันในหน้าแอปและหน้าคิวงานทีม
// LineCard(el, {status, code, set, topics, admin, toast})
(function(){
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const LOGO='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.5s5.8-3.4 7.9-5.9C21.3 14.3 22 12.7 22 11c0-4.4-4.5-8-10-8zM8 13.4H6.1c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.3H8c.3 0 .5.2.5.5s-.2.5-.5.5zm2-.5c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm4.6 0c0 .2-.1.4-.3.5h-.2c-.2 0-.3-.1-.4-.2l-2-2.7v2.4c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.2.1-.4.3-.5h.2c.2 0 .3.1.4.2l2 2.7V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm3.1-2.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.9c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5h1.9c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4z"/></svg>';
window.LineCard=function(el,o){
  let st=null,code="",busy=false;
  const oaId=()=>String(st&&st.oa||"").trim();
  const oaUrl=c=>"https://line.me/R/oaMessage/"+encodeURIComponent(oaId().startsWith("@")?oaId():"@"+oaId())+"/?"+encodeURIComponent(c);
  const addUrl=()=>"https://line.me/R/ti/p/"+encodeURIComponent(oaId().startsWith("@")?oaId():"@"+oaId());
  function usage(){if(!o.admin||!st||st.cap==null)return"";const p=Math.min(100,Math.round(100*(st.sent||0)/Math.max(1,st.cap)));
    return`<div class="lnu"><div class="lnu-h"><span>ใช้ไปเดือนนี้</span><b>${st.sent||0} / ${st.cap} ข้อความ</b></div><i><b style="width:${p}%" class="${p>=90?"hot":""}"></b></i><small>${st.people||0} คนเชื่อมแล้ว${st.pending?" · ค้างส่ง "+st.pending:""}</small></div>`;}
  function draw(){
    if(!st){el.innerHTML="";el.hidden=true;return;}
    el.hidden=false;
    if(!oaId()){el.innerHTML=o.admin?`<div class="lnc off"><div class="lnh"><span class="lnl">${LOGO}</span><div><b>แจ้งเตือนทาง LINE</b><small>ยังไม่ได้ใส่ LINE OA ในตั้งค่า</small></div></div></div>`:"";el.hidden=!o.admin;return;}
    const P=st.prefs||{};
    if(st.linked){
      el.innerHTML=`<div class="lnc on"><div class="lnh"><span class="lnl">${LOGO}</span><div><b>แจ้งเตือนทาง LINE</b><small><i class="dot"></i>เชื่อมแล้ว${st.display?" · "+esc(st.display):""}</small></div></div>
        <div class="lnt">${o.topics.map(([k,l,d])=>`<label><span><b>${esc(l)}</b>${d?`<small>${esc(d)}</small>`:""}</span><input type="checkbox" data-lt="${k}" ${P[k]===false?"":"checked"}></label>`).join("")}</div>
        ${usage()}<button type="button" class="lnx" data-lx>ยกเลิกการเชื่อม LINE</button></div>`;
    }else if(code){
      el.innerHTML=`<div class="lnc"><div class="lnh"><span class="lnl">${LOGO}</span><div><b>อีกขั้นเดียว</b><small>ส่งรหัสนี้ให้ LINE ของเรา</small></div></div>
        <div class="lncode" aria-label="รหัสเชื่อม">${code.split("").map(c=>`<i>${c}</i>`).join("")}</div>
        <a class="lnbtn" href="${oaUrl(code)}" target="_blank" rel="noopener">${LOGO}เปิด LINE แล้วกดส่ง</a>
        <p class="lnn">ยังไม่ได้เพิ่มเพื่อน? <a href="${addUrl()}" target="_blank" rel="noopener">เพิ่มเพื่อน ${esc(oaId().startsWith("@")?oaId():"@"+oaId())}</a> แล้วพิมพ์รหัสส่งในแชท · ใช้ได้ 30 นาที</p>
        <button type="button" class="lnx" data-lr>เชื่อมแล้ว ตรวจสอบ</button></div>`;
    }else{
      el.innerHTML=`<div class="lnc"><div class="lnh"><span class="lnl">${LOGO}</span><div><b>แจ้งเตือนทาง LINE</b><small>${esc(o.pitch||"รับแจ้งเตือนส่วนตัว ไม่ต้องคอยเปิดเช็ก")}</small></div></div>
        <ul class="lnp">${o.topics.slice(0,3).map(([,l])=>`<li>${esc(l)}</li>`).join("")}</ul>
        <button type="button" class="lnbtn" data-lc>${LOGO}เชื่อม LINE</button></div>`;
    }
  }
  async function load(){try{st=await o.status();}catch(e){st=null;}if(st&&st.linked)code="";draw();}
  el.addEventListener("click",async e=>{const g=s=>e.target.closest(s);if(busy)return;
    if(g("[data-lc]")){busy=true;try{code=await o.code();draw();}catch(err){o.toast&&o.toast(err.message||"ขอรหัสไม่สำเร็จ");}busy=false;return;}
    if(g("[data-lr]")){await load();if(!st.linked)o.toast&&o.toast("ยังไม่เชื่อม ส่งรหัสใน LINE ก่อนนะ");else o.toast&&o.toast("เชื่อม LINE แล้ว ✅");return;}
    if(g("[data-lx]")){const b=g("[data-lx]");if(b.dataset.sure!=="1"){b.dataset.sure="1";b.textContent="กดอีกครั้งเพื่อยืนยัน";setTimeout(()=>{if(b.isConnected){b.dataset.sure="";b.textContent="ยกเลิกการเชื่อม LINE";}},3000);return;}
      busy=true;try{await o.set(null,true);o.toast&&o.toast("ยกเลิกการเชื่อมแล้ว");}catch(err){o.toast&&o.toast("ไม่สำเร็จ");}busy=false;await load();}
  });
  el.addEventListener("change",async e=>{const x=e.target.closest("[data-lt]");if(!x||!st)return;const P=Object.assign({},st.prefs||{});P[x.dataset.lt]=x.checked;
    try{await o.set(P,false);st.prefs=P;o.toast&&o.toast(x.checked?"เปิดแจ้งเตือนแล้ว":"ปิดแจ้งเตือนแล้ว");}catch(err){x.checked=!x.checked;o.toast&&o.toast("บันทึกไม่สำเร็จ");}});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&code)load();});
  load();
  return{reload:load};
};
})();
