// Bold label: name first, category strip (or unit number for multi-unit items)
(function(root){
function mk(style){return async function(item,type,sz,st){
  await document.fonts.ready;
  const dpmm=sz.niim==="BP"?300/25.4:8,W=Math.round(sz.wMM*dpmm),H=Math.round((sz.hMM||sz.wMM*.65)*dpmm);
  const c=document.createElement("canvas");c.width=W;c.height=H;const g=c.getContext("2d");
  const u=Math.min(W,H);let p=Math.max(6,Math.round(dpmm*1.2)),gap=Math.round(u*.04),org=st.org||"GEAR CHECK";
  const F=(s,w=700,mono)=>`${w} ${Math.round(s)}px ${mono?'"JetBrains Mono",monospace':'"IBM Plex Sans Thai",sans-serif'}`;
  const T=(s,x,y,maxW,size,o={})=>{s=String(s||"");let z=size;g.font=F(z,o.w||700,o.mono);while(z>8&&g.measureText(s).width>maxW){z--;g.font=F(z,o.w||700,o.mono);}
    if(g.measureText(s).width>maxW){while(s&&g.measureText(s+"…").width>maxW)s=s.slice(0,-1);s+="…";}
    g.textAlign=o.align||"left";g.fillText(s,Math.round(x),Math.round(y));g.textAlign="left";return z;};
  const box=(x,y,w,h)=>g.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
  let lastBar=null;function mark(x,y,mw,mh,inv){x=Math.round(x);y=Math.round(y);
    if(type==="qr"){const host=document.createElement("div"),q=new QRCode(host,{text:item.code,width:64,height:64,correctLevel:QRCode.CorrectLevel.M}),m=q._oQRCode,n=m.getModuleCount(),s=Math.floor(Math.min(mw,mh)/(n+2));
      const ox=x+Math.floor((mw-n*s)/2),oy=y+Math.floor((mh-n*s)/2);g.fillStyle="#fff";box(ox-s,oy-s,(n+2)*s,(n+2)*s);g.fillStyle="#000";
      for(let r=0;r<n;r++)for(let k=0;k<n;k++)if(m.isDark(r,k))box(ox+k*s,oy+r*s,s,s);return;}
    const b=document.createElement("canvas");JsBarcode(b,item.code,{format:"CODE128",width:1,height:1,margin:0,displayValue:false});
    const sc=Math.max(1,Math.floor(mw/b.width));const bh=Math.round(Math.min(mh,Math.max(mw*.32,b.width*sc*.38)));JsBarcode(b,item.code,{format:"CODE128",width:sc,height:bh,margin:0,displayValue:false,background:"#fff",lineColor:"#000"});
    g.imageSmoothingEnabled=false;g.fillStyle="#fff";box(x,y,mw,mh);const by=y+Math.floor((mh-bh)/2);g.drawImage(b,x+Math.floor((mw-b.width)/2),by);g.fillStyle="#000";lastBar={y:by,h:bh};}
  g.fillStyle="#fff";g.fillRect(0,0,W,H);g.fillStyle="#000";g.textBaseline="top";
  const wide=W/H>=1.3,tiny=H<200;
  if(style==="slate"){
    // แถบหัวแบบสเลท ขาวดำสลับเฉียง + ชื่อสตูดิโอกลับสี
    const hb=Math.round(H*(tiny?.24:.17));box(0,0,W,hb);g.fillStyle="#fff";
    const sw=Math.round(Math.min(hb*.9,W*.12));g.save();g.beginPath();g.rect(W-sw*3.2,0,sw*3.2,hb);g.clip();for(let i=0;i<6;i++){g.beginPath();const x=W-sw*3.2+i*sw*1.1;g.moveTo(x,hb);g.lineTo(x+sw*.55,hb);g.lineTo(x+sw*1.1,0);g.lineTo(x+sw*.55,0);g.fill();}g.restore();
    T(org.toUpperCase(),p,hb*.24,W-sw*3.4-p*1.5,hb*.52);g.fillStyle="#000";
    const y0=hb+gap;
    if(type==="qr"&&(wide||tiny)){const q=H-y0-p;mark(W-p-q,y0,q,q);const tw=W-p*3-q;let y=y0;
      if(st.showCat&&!tiny){T(item.cat,p,y,tw,u*.08,{w:600});y+=u*.11;}
      T(item.code,p,y,tw,u*(tiny?.24:.17),{mono:1});y+=u*(tiny?.28:.21);T(item.name,p,y,tw,u*(tiny?.14:.09),{w:600});}
    else{let y=y0;if(st.showCat){T(item.cat,p,y,W-p*2,u*.08,{w:600});y+=u*.11;}T(item.code,p,y,W-p*2,u*.2,{mono:1});y+=u*.23;T(item.name,p,y,W-p*2,u*.09,{w:600});y+=u*.13;
      const fh=st.showFoot&&!tiny?u*.1:0;mark(p,y,W-p*2,H-y-p-fh);if(fh)T(st.phone?"ติดต่อ "+st.phone:"ทรัพย์สินของ "+org,W/2,H-p-fh*.85,W-p*2,u*.06,{w:600,align:"center"});}
  }else if(style==="spec"){
    // แผ่นป้ายทรัพย์สินแบบอุตสาหกรรม กรอบหนา ช่องตาราง
    const lw=Math.max(2,Math.round(dpmm*.35));const fr=(x,y,w,h)=>{box(x,y,w,lw);box(x,y+h-lw,w,lw);box(x,y,lw,h);box(x+w-lw,y,lw,h);};
    const m=Math.round(p*.6);fr(m,m,W-m*2,H-m*2);const ip=m+lw+Math.round(p*.5);
    const hh=Math.round(H*(tiny?.22:.13));T(org.toUpperCase(),ip,ip,W-ip*2-u*.3,hh*.62);T("ASSET",W-ip,ip+hh*.08,u*.3,hh*.48,{w:600,align:"right"});
    box(m,ip+hh,W-m*2,lw);const y0=ip+hh+lw+gap*.6;
    if(type==="qr"&&(wide||tiny)){const q=H-y0-ip;box(W-ip-q-gap*.6,ip+hh,lw,H-ip-hh-m);mark(W-ip-q+gap*.2,y0,q-gap*.4,q);const tw=W-ip*2-q-gap*1.5;let y=y0;
      g.font=F(u*.055,600);if(!tiny){T("ID",ip,y,tw,u*.055,{w:600});y+=u*.07;}T(item.code,ip,y,tw,u*(tiny?.26:.19),{mono:1});y+=u*(tiny?.3:.22);
      if(!tiny){box(ip,y,tw,lw);y+=gap*.6;T((st.showCat?item.cat+" · ":"")+"ITEM",ip,y,tw,u*.055,{w:600});y+=u*.07;}T(item.name,ip,y,tw,u*(tiny?.13:.1),{w:600});}
    else if(tiny){let y=y0;T(item.code,ip,y,W-ip*2,u*.2,{mono:1});y+=u*.23;T(item.name,ip,y,W-ip*2,u*.11,{w:600});y+=u*.14;mark(ip,y,W-ip*2,Math.max(10,H-y-ip));}
    else{let y=y0;T("ID",ip,y,W-ip*2,u*.055,{w:600});y+=u*.07;T(item.code,ip,y,W-ip*2,u*.2,{mono:1});y+=u*.23;box(m,y,W-m*2,lw);y+=gap*.6;
      T((st.showCat?item.cat+" · ":"")+"ITEM",ip,y,W-ip*2,u*.055,{w:600});y+=u*.07;T(item.name,ip,y,W-ip*2,u*.09,{w:600});y+=u*.13;
      const fh=st.showFoot?u*.11:0;mark(ip,y,W-ip*2,H-y-ip-fh);if(fh){box(m,H-ip-fh,W-m*2,lw);T(st.phone?"ติดต่อ "+st.phone:"ทรัพย์สินของ "+org,W/2,H-ip-fh+gap*.5,W-ip*2,u*.055,{w:600,align:"center"});}}
  }else{
    // Bold v3: ชื่ออุปกรณ์ใหญ่สุด (ตัดขึ้นบรรทัดได้ 2 บรรทัด) > รหัส > โค้ดสแกน
    if(tiny&&W>H&&type==="qr"){
      // ป้ายเล็ก: แถบหัวดำชื่ออุปกรณ์ · รหัสใหญ่ · ชื่อสตูดิโอ · QR ขวา
      const z=H/177,R=v=>Math.round(v*z),code=String(item.code),pd=R(14),hb=R(48);
      const fit=(t,w,max,wt,mono)=>{let q=max;g.font=F(q,wt,mono);while(q>7&&g.measureText(t).width>w){q--;g.font=F(q,wt,mono);}while(t.length>1&&g.measureText(t).width>w)t=t.slice(0,-2)+"…";return t;};
      g.textBaseline="alphabetic";box(0,0,W,hb);g.fillStyle="#fff";const full=String(item.name||""),ws=full.split(/\s+/);g.font=F(R(21),700);
      if(g.measureText(full).width>W-pd*2&&ws.length>1){let best=1,bd=1e9;for(let q=1;q<ws.length;q++){const d=Math.max(g.measureText(ws.slice(0,q).join(" ")).width,g.measureText(ws.slice(q).join(" ")).width);if(d<bd){bd=d;best=q;}}
        g.fillText(fit(ws.slice(0,best).join(" "),W-pd*2,R(17),700),pd,R(21));g.fillText(fit(ws.slice(best).join(" "),W-pd*2,R(17),700),pd,R(40));}
      else{const nm=fit(full,W-pd*2,R(32),700);g.fillText(nm,pd,R(34));}g.fillStyle="#000";
      const host=document.createElement("div"),qm=new QRCode(host,{text:code,width:64,height:64,correctLevel:QRCode.CorrectLevel.M})._oQRCode,n=qm.getModuleCount();
      const k=Math.max(2,Math.floor((H-hb-R(18))/n)),qs=n*k,qx=W-pd-qs,qy=hb+Math.round((H-hb-qs)/2);
      for(let r=0;r<n;r++)for(let q=0;q<n;q++)if(qm.isDark(r,q))g.fillRect(qx+q*k,qy+r*k,k,k);
      const m=code.match(/^(.*?-[A-Z0-9]{2,4})-(\d.*)$/),pre=m?m[1]:"",num=m?m[2]:code,tw=qx-pd-Math.max(k*4,R(14));
      if(pre)g.fillText(fit(pre,tw,R(25),700,1),pd,R(86));
      g.fillText(fit(num,tw,R(W/H>2?52:47),700,1),pd,R(W/H>2?133:132));
      box(pd,R(144),tw,Math.max(1,R(3)));g.fillText(fit(String(org).toUpperCase(),tw,R(16),600),pd,R(164));
      g.textBaseline="top";
    }else{
    const multi=item.unit!=null,sb=Math.round(((wide||tiny)?Math.min(H*.2,W*.09):W*.14)*(multi?(tiny?1.15:1.35):1));box(0,0,sb,H);
    if(multi){g.save();g.fillStyle="#fff";g.translate(sb/2,H/2);g.rotate(-Math.PI/2);g.textBaseline="middle";T(String(item.unit),0,0,H-p*2,sb*.9,{mono:1,align:"center"});g.restore();g.textBaseline="top";g.fillStyle="#000";}
    else{g.save();g.fillStyle="#fff";g.translate(sb/2,H/2);g.rotate(-Math.PI/2);g.textBaseline="middle";
    T(((st.showCat?item.cat:org)||"").toUpperCase(),0,0,H-p*2,sb*.66,{align:"center"});g.restore();g.textBaseline="top";}
    const P=Math.round(dpmm*(tiny?1.2:2.4));p=P;const code=String(item.code),x0=sb+P,aw=W-x0-P;
    // ชื่อ: หาขนาดใหญ่สุดที่ใส่ได้ใน w×h ไม่เกิน 2 บรรทัด
    let nS=99;const name=(x,y,w,h,maxS)=>{const words=String(item.name||"").split(/(\s+)/);let s=Math.min(maxS,h);
      const wrap=z=>{g.font=F(z,700);const L=[];let cur="";for(const t of words){const nx=cur+t;if(g.measureText(nx.trim()).width>w&&cur.trim()){L.push(cur.trim());cur=t.trim();}else cur=nx;}if(cur.trim())L.push(cur.trim());return L;};
      let L=wrap(s);while(s>8&&(L.length>2||L.length*s*1.12>h||L.some(l=>g.measureText(l).width>w))){s--;L=wrap(s);}
      nS=s;g.font=F(s,700);L.slice(0,2).forEach((l,i)=>g.fillText(l,Math.round(x),Math.round(y+i*s*1.12)));return Math.min(L.length,2)*s*1.12;};
    const cd=(x,y,w,sz)=>{const z=T(code,x,y,w,Math.min(sz,nS*.8),{mono:1,w:700});if(multi&&st.showCat){g.font=F(z,700,1);const cw=g.measureText(code).width;T("· "+item.cat,x+cw+z*.5,y,w-cw-z*.5,z*.9,{w:600});}return z;};
    if(type==="qr"&&(wide||tiny)){
      const q=tiny?Math.round((H-p*2)*.8):H-p*2;mark(W-p-q,Math.round((H-q)/2),q,q);const tw=aw-q-gap;
      if(tiny){
        // ป้ายเล็ก: ชื่อชิดบน · รหัสแยก 2 ชั้น (หัวรหัสเล็ก / เลขใหญ่) ชิดล่าง อ่านง่ายไม่ถูกตัด
        const parts=code.match(/^(.*?-[A-Z0-9]{2,4})-(\d.*)$/)||[null,"",code];const pre=parts[1],num=parts[2];
        let nz=Math.round(H*.3);g.font=F(nz,700,1);while(nz>7&&g.measureText(num).width>tw){nz--;g.font=F(nz,700,1);}
        const ny=H-p-nz;g.fillText(num,Math.round(x0),Math.round(ny));
        let pz=Math.round(Math.min(H*.17,nz*.62));if(pre){g.font=F(pz,600,1);while(pz>6&&g.measureText(pre).width>tw){pz--;g.font=F(pz,600,1);}g.fillText(pre,Math.round(x0),Math.round(ny-pz*1.15));}
        const top=ny-(pre?pz*1.15:0)-gap*.7;box(x0,Math.round(top),Math.min(tw,nz*1.6),Math.max(2,Math.round(dpmm*.22)));
        name(x0,p,tw,top-p-gap*.5,H*.4);
      }else{
      const nh=name(x0,p,tw,H*.52,H*.24);cd(x0,p+nh+gap*.6,tw,H*.15);
      T(org,x0,H-p-u*.075,tw,u*.075,{w:500});}
    }else if(wide||tiny){
      const nh=name(x0,p,aw,H*(tiny?.34:.32),H*(tiny?.3:.17));const cy=p+nh+gap*.3;
      if(!tiny){cd(x0,cy,aw*.6,u*.11);T(org,W-p,cy+u*.02,aw*.38,u*.07,{w:500,align:"right"});}
      const by=cy+(tiny?0:u*.14),cap=tiny?u*.13:u*.1;mark(x0,by,aw,H-by-p-cap-Math.max(gap*.9,dpmm*1.2));T(code,x0+aw/2,lastBar.y+lastBar.h+Math.max(gap*.6,dpmm*(tiny?.6:1.1)),aw,cap*.95,{mono:1,align:"center"});
    }else{
      let y=p;y+=name(x0,y,aw,u*.42,u*.2)+gap*.4;cd(x0,y,aw,u*.12);y+=u*.16;
      const cap=u*.075,qh=H-y-p-cap-gap*.4;mark(x0,y,aw,qh);
      if(type==="qr")T(org,x0+aw/2,H-p-cap,aw,cap,{w:600,align:"center"});else{T(code,x0+aw/2,lastBar.y+lastBar.h+Math.max(gap*1.1,dpmm*1.4),aw,cap*1.1,{mono:1,align:"center"});T(org,x0+aw/2,H-p-cap,aw,cap,{w:600,align:"center"});}
    }
    }
  }
  const px=g.getImageData(0,0,W,H),a=px.data;for(let i=0;i<a.length;i+=4){const v=a[i]<150?0:255;a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;}g.putImageData(px,0,0);
  return await new Promise(r=>c.toBlob(r,"image/png"));};}
root.GearBoldLabel=mk("bold");
})(window);
