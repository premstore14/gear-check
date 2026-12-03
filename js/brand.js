// Applies the owner's brand (name, accent colour, logo) to public pages.
(function(){
  const sb=(window.supabase&&window.SUPABASE_URL&&!/YOUR-/.test(window.SUPABASE_URL))?window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY,{auth:{persistSession:false}}):null;
  const KEY="gear-brand";
  function apply(b){
    if(!b)return;
    if(/^#[0-9A-Fa-f]{6}$/.test(b.accent||""))document.documentElement.style.setProperty("--blue",b.accent);
    const lg=document.querySelector(".blogo");
    if(lg&&/^data:image\//.test(b.logo||"")){lg.innerHTML="";const im=new Image();im.src=b.logo;im.alt=b.org||"โลโก้";lg.appendChild(im);lg.classList.add("img");}
  }
  try{apply(JSON.parse(localStorage.getItem(KEY)));}catch(e){}
  if(!sb)return;
  sb.rpc("public_brand").then(({data,error})=>{if(error||!data)return;apply(data);try{localStorage.setItem(KEY,JSON.stringify({accent:data.accent,logo:data.logo,org:data.org}));}catch(e){}});
})();
