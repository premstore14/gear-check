// ข้อมูลสถานที่ถ่าย: พิกัด, พระอาทิตย์ขึ้น–ตก, สภาพอากาศ (Open-Meteo), โรงพยาบาลใกล้สุด (OpenStreetMap)
(function(){
const R=Math.PI/180,p2=n=>String(n).padStart(2,"0");
function parseLL(s){s=String(s||"");let m=s.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/)||s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)||s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i);
  if(!m)return null;const lat=+m[1],lng=+m[2];return Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;}
// NOAA sunrise/sunset (เวลาไทย)
function sun(day,lat,lng,tz=7){const d=new Date(day+"T12:00:00Z"),N=Math.floor((d-Date.UTC(d.getUTCFullYear(),0,0))/864e5);
  const g=2*Math.PI/365*(N-1),eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g)),
    dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
  const ha=z=>Math.acos(Math.cos(z*R)/(Math.cos(lat*R)*Math.cos(dec))-Math.tan(lat*R)*Math.tan(dec))/R;
  const t=(h,s)=>{let m=720-4*(lng+s*h)-eq+tz*60;m=(m+1440)%1440;return p2(Math.floor(m/60))+":"+p2(Math.round(m%60)%60);};
  const h0=ha(90.833),h6=ha(84);return{rise:t(h0,1),set:t(h0,-1),gm:t(h6,1),ge:t(h6,-1)};}
const WX={0:["☀️","แจ่มใส"],1:["🌤","มีเมฆบางส่วน"],2:["⛅","มีเมฆบางส่วน"],3:["☁️","เมฆมาก"],45:["🌫","หมอก"],48:["🌫","หมอก"],51:["🌦","ฝนปรอย"],53:["🌦","ฝนปรอย"],55:["🌦","ฝนปรอย"],61:["🌧","ฝนเล็กน้อย"],63:["🌧","ฝนปานกลาง"],65:["🌧","ฝนหนัก"],80:["🌦","ฝนตกเป็นช่วง"],81:["🌧","ฝนตกเป็นช่วง"],82:["⛈","ฝนหนักเป็นช่วง"],95:["⛈","พายุฝนฟ้าคะนอง"],96:["⛈","พายุฝนฟ้าคะนอง"],99:["⛈","พายุฝนฟ้าคะนอง"]};
const wx=c=>WX[c]||WX[Math.floor(c/10)*10]||["🌡",""];
async function weather(lat,lng,day,ft,tt){
  const dd=(new Date(day+"T00:00")-new Date(new Date().toDateString()))/864e5;if(dd<-1||dd>15)return{far:dd>15};
  const u=`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=Asia%2FBangkok&start_date=${day}&end_date=${day}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&hourly=temperature_2m,precipitation_probability,weathercode`;
  const r=await fetch(u);if(!r.ok)throw new Error("wx");const j=await r.json(),D=j.daily||{},H=j.hourly||{};
  const h0=parseInt(ft||"06",10),h1=Math.min(23,parseInt(tt||"20",10)||23);
  const hours=(H.time||[]).map((t,i)=>({h:t.slice(11,16),t:Math.round(H.temperature_2m[i]),p:H.precipitation_probability[i]??0,c:H.weathercode[i]})).filter(x=>{const h=+x.h.slice(0,2);return h>=h0&&h<=(h1>=h0?h1:23);});
  const c=(D.weathercode||[])[0];return{at:Date.now(),code:c,emo:wx(c)[0],txt:wx(c)[1],tmin:Math.round((D.temperature_2m_min||[])[0]),tmax:Math.round((D.temperature_2m_max||[])[0]),rain:(D.precipitation_probability_max||[])[0]??0,wind:Math.round((D.wind_speed_10m_max||[])[0]||0),hours};}
const km=(a,b,c,d)=>{const x=(c-a)*R,y=(d-b)*R,h=Math.sin(x/2)**2+Math.cos(a*R)*Math.cos(c*R)*Math.sin(y/2)**2;return 12742*Math.asin(Math.sqrt(h));};
async function hospitals(lat,lng){
  const q=`[out:json][timeout:20];(node["amenity"="hospital"](around:20000,${lat},${lng});way["amenity"="hospital"](around:20000,${lat},${lng});relation["amenity"="hospital"](around:20000,${lat},${lng}););out center tags 60;`;
  const r=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",body:"data="+encodeURIComponent(q),headers:{"Content-Type":"application/x-www-form-urlencoded"}});if(!r.ok)throw new Error("hosp");
  const j=await r.json();return(j.elements||[]).map(e=>{const a=e.lat??e.center?.lat,b=e.lon??e.center?.lon,t=e.tags||{};return{name:t["name:th"]||t.name||t["name:en"]||"",phone:t.phone||t["contact:phone"]||"",er:t.emergency==="yes",lat:a,lng:b,km:km(lat,lng,a,b)};})
    .filter(h=>h.name&&h.lat).sort((x,y)=>(x.km-(x.er?1:0))-(y.km-(y.er?1:0))).slice(0,4).map(h=>Object.assign(h,{km:Math.round(h.km*10)/10}));}
async function geocode(q){const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=th&accept-language=th&q="+encodeURIComponent(q));if(!r.ok)throw new Error("geo");
  return(await r.json()).map(x=>({name:x.name||x.display_name.split(",")[0],full:x.display_name,lat:+x.lat,lng:+x.lon}));}
const gmaps=(lat,lng)=>`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const gnav=(lat,lng)=>`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
// ค่าที่แสดงผล (ใช้ทั้ง HTML และข้อความ)
function lines(sh,day){const o={};const ll=parseLL(sh.map)||(sh.lat?{lat:sh.lat,lng:sh.lng}:null);
  if(ll&&day){const s=sun(day,ll.lat,ll.lng);o.sun=`🌅 ขึ้น ${s.rise} · 🌇 ตก ${s.set}`;o.golden=`✨ Golden hour เช้า ${s.rise}–${s.gm} · เย็น ${s.ge}–${s.set}`;}
  const w=sh.wx;if(w&&w.day===day&&w.tmax!=null)o.wx=`${w.emo} ${w.txt} · ${w.tmin}–${w.tmax}°C · ☔ ฝน ${w.rain}%${w.wind?` · 💨 ${w.wind} กม./ชม.`:""}`;
  if(w&&w.day===day&&w.hours&&w.hours.length){const wet=w.hours.filter(h=>h.p>=40);if(wet.length)o.wet=`⚠️ ช่วงเสี่ยงฝน ${wet[0].h}–${wet[wet.length-1].h}`;}
  const h=sh.hosp;if(h&&h.name)o.hosp=`🏥 ${h.name}${h.km!=null?` (${h.km} กม.)`:""}${h.phone?` · ☎️ ${h.phone}`:""}`;
  return o;}
window.Site={parseLL,sun,weather,hospitals,geocode,gmaps,gnav,lines,wxIcon:wx};
})();
