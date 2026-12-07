// ซิงก์ปฏิทิน: การ์ดลิงก์ iCal + ปุ่มเพิ่มงานเดียวลง Google Calendar
(function(){
const FN="https://rkesrqlxvmrodfpmnzrg.supabase.co/functions/v1/ical";
const G='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 3v3M16 3v3"/><path d="M8.5 14l2.3 2.3 4.7-4.6"/></svg>';
const p2=n=>String(n).padStart(2,"0");
const stamp=ms=>{const d=new Date(ms);return d.getFullYear()+p2(d.getMonth()+1)+p2(d.getDate())+"T"+p2(d.getHours())+p2(d.getMinutes())+"00";};
window.gcalAdd=(title,a,e,place,details)=>"https://calendar.google.com/calendar/render?action=TEMPLATE&ctz=Asia/Bangkok&text="+encodeURIComponent(title||"งาน")+"&dates="+stamp(a)+"/"+stamp(e)+(place?"&location="+encodeURIComponent(place):"")+(details?"&details="+encodeURIComponent(details):"");
window.CalCard=function(el,o){
  let url="";
  const draw=()=>{if(!url){el.hidden=true;return;}el.hidden=false;
    const web=url.replace(/^https:/,"webcal:"),g="https://calendar.google.com/calendar/r?cid="+encodeURIComponent(web);
    el.innerHTML=`<div class="clc"><div class="lnh"><span class="lnl cal">${G}</span><div><b>ซิงก์ปฏิทิน</b><small>${o.sub||"งานขึ้นในปฏิทินของคุณเอง อัปเดตอัตโนมัติ"}</small></div></div>
      <a class="lnbtn gc" href="${g}" target="_blank" rel="noopener">${G}เพิ่มใน Google Calendar</a>
      <div class="clr"><a href="${web}">Apple / Outlook</a><button type="button" data-cp>คัดลอกลิงก์</button>${o.reset?`<button type="button" data-rs>สร้างลิงก์ใหม่</button>`:""}</div>
      <p class="lnn">งานที่ยกเลิกจะขึ้น “❌ ยกเลิก” ไว้ 7 วัน · Google อัปเดตทุก 8–24 ชม.</p></div>`;};
  el.addEventListener("click",async e=>{
    if(e.target.closest("[data-cp]")){try{await navigator.clipboard.writeText(url);o.toast&&o.toast("คัดลอกลิงก์ปฏิทินแล้ว");}catch(err){o.toast&&o.toast(url);}}
    const r=e.target.closest("[data-rs]");if(r){if(r.dataset.sure!=="1"){r.dataset.sure="1";r.textContent="กดอีกครั้ง ลิงก์เก่าจะใช้ไม่ได้";return;}
      try{url=FN+"?u="+(await o.reset())+".ics";draw();o.toast&&o.toast("สร้างลิงก์ใหม่แล้ว เพิ่มในปฏิทินอีกครั้ง");}catch(err){o.toast&&o.toast("ไม่สำเร็จ");}}
  });
  (async()=>{try{url=await o.url();if(url&&!/^https:/.test(url))url="";}catch(e){url="";}draw();})();
};
window.CAL_FN=FN;
})();
