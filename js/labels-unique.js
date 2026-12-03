// Studio asset labels: monochrome artwork, integer modules, protected quiet zones.
(function(root){
  root.GearUniqueLabel=async function(item,type,sz,settings){
    await document.fonts.ready;
    const dpmm=sz.niim?(sz.niim==="BP"?300/25.4:8):300/25.4;
    const w=sz.wMM,h=sz.hMM||(w*.65),W=Math.round(w*dpmm),H=Math.round(h*dpmm);
    const c=document.createElement("canvas");c.width=W;c.height=H;
    const g=c.getContext("2d"),p=Math.max(8,Math.round(dpmm*1.1)),u=Math.min(W,H),gap=Math.round(u*.035);
    const font=(s,mono=false)=>`700 ${Math.round(s)}px ${mono?'"JetBrains Mono",monospace':'"IBM Plex Sans Thai",Tahoma,sans-serif'}`;
    const text=(str,x,y,width,size,mono=false,maxLines=1)=>{
      str=String(str||"");let s=Math.round(size);g.font=font(s,mono);
      if(maxLines===1){while(s>9&&g.measureText(str).width>width){s--;g.font=font(s,mono);}if(g.measureText(str).width>width){while(str.length&&g.measureText(str+"…").width>width)str=str.slice(0,-1);str+="…";}}
      const lines=[];let line="";for(const ch of str){if(g.measureText(line+ch).width>width&&line){lines.push(line);line="";}line+=ch;}if(line)lines.push(line);
      const used=lines.slice(0,maxLines);if(lines.length>maxLines){let last=used[maxLines-1];while(last.length&&g.measureText(last+"…").width>width)last=last.slice(0,-1);used[maxLines-1]=last+"…";}
      used.forEach((l,i)=>g.fillText(l,Math.round(x),Math.round(y+i*s*1.35)));return s*1.35*used.length;
    };
    const rule=(y)=>g.fillRect(p,Math.round(y),W-p*2,Math.max(1,Math.round(dpmm*.14)));
    function mark(x,y,mw,mh){
      x=Math.round(x);y=Math.round(y);mw=Math.floor(mw);mh=Math.floor(mh);
      if(type==="qr"){
        const host=document.createElement("div"),q=new QRCode(host,{text:item.code,width:64,height:64,correctLevel:QRCode.CorrectLevel.M}),m=q._oQRCode,n=m.getModuleCount(),s=Math.floor(Math.min(mw,mh)/(n+8));
        if(s<2)throw Error("รหัสยาวเกินป้ายขนาดนี้ เลือกป้ายใหญ่ขึ้น");
        const ox=x+Math.floor((mw-(n+8)*s)/2)+4*s,oy=y+Math.floor((mh-(n+8)*s)/2)+4*s;
        for(let r=0;r<n;r++)for(let k=0;k<n;k++)if(m.isDark(r,k))g.fillRect(ox+k*s,oy+r*s,s,s);
      }else{
        const b=document.createElement("canvas");JsBarcode(b,item.code,{format:"CODE128",width:1,height:1,margin:0,displayValue:false});
        const scale=Math.floor(mw/(b.width+20));if(scale<1)throw Error("บาร์โค้ดยาวเกินป้าย เลือก QR หรือป้ายใหญ่ขึ้น");
        JsBarcode(b,item.code,{format:"CODE128",width:scale,height:mh,margin:0,displayValue:false,background:"#fff",lineColor:"#000"});
        g.imageSmoothingEnabled=false;g.drawImage(b,x+Math.floor((mw-b.width)/2),y);
      }
    }
    g.fillStyle="#fff";g.fillRect(0,0,W,H);g.fillStyle="#000";g.textBaseline="top";
    const org=settings.org||"GEAR CHECK",head=Math.round(u*.09),headY=p,slashW=Math.round(u*.18);
    text(org,p,headY,W-p*2-slashW-gap,head);
    // Four diagonal strokes echo a film slate without framing or touching the code.
    g.save();g.beginPath();g.rect(W-p-slashW,headY,slashW,head);g.clip();g.lineWidth=Math.max(2,Math.round(head*.22));
    for(let i=0;i<5;i++){const x=W-p-slashW+i*head*.65;g.beginPath();g.moveTo(x,headY+head);g.lineTo(x+head*.6,headY);g.stroke();}g.restore();
    const headerBottom=p+head*1.6;rule(headerBottom);
    const wide=W/H>=1.3,footer=settings.showFoot&&H>=160,footH=footer?u*.12:0;
    const contentY=headerBottom+gap*2,contentH=H-p-footH-contentY;
    if(wide&&type==="qr"){
      const box=Math.floor(Math.min(contentH,W*.43)),tx=p,tw=W-p*2-box-gap;
      let y=contentY;
      if(settings.showCat)y+=text(item.cat||"อุปกรณ์",tx,y,tw,u*.073)+gap;
      y+=text(item.code,tx,y,tw,u*.14,true)+gap;
      text(item.name,tx,y,tw,Math.min(u*.105,(contentY+contentH-y)/2.8),false,2);
      mark(W-p-box,contentY,box,contentH);
    }else if(wide){
      const leftH=u*.18;text(item.code,p,contentY,W-p*2,leftH*.72,true);
      const by=contentY+leftH+gap,barH=contentH-leftH-u*.16-gap*2;
      mark(p,by,W-p*2,Math.max(16,barH));
      text(item.name,p,by+barH+gap,W-p*2,u*.085);
    }else{
      let y=contentY;
      if(settings.showCat)y+=text(item.cat||"อุปกรณ์",p,y,W-p*2,u*.07)+gap;
      y+=text(item.code,p,y,W-p*2,u*.14,true)+gap;
      y+=text(item.name,p,y,W-p*2,u*.082,false,2)+gap*2;
      const remaining=H-p-footH-y;
      mark(p,y,W-p*2,remaining);
    }
    if(footer){const fy=H-p-footH+gap;rule(fy);text(settings.phone?"ติดต่อ "+settings.phone:"ทรัพย์สินของ "+org,p,fy+gap*1.3,W-p*2,u*.055);}
    // Thermal output is strictly 1-bit, including antialiased text edges.
    const pixels=g.getImageData(0,0,W,H),a=pixels.data;for(let i=0;i<a.length;i+=4){const v=(a[i]*299+a[i+1]*587+a[i+2]*114)/1000<160?0:255;a[i]=a[i+1]=a[i+2]=v;a[i+3]=255;}g.putImageData(pixels,0,0);
    const blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error("สร้างป้ายไม่สำเร็จ")),"image/png"));
    // Canvas defaults to 96 dpi metadata. Store the printer density in PNG pHYs.
    const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer),chunk=new Uint8Array(21),cv=new DataView(chunk.buffer);
    cv.setUint32(0,9);chunk.set([112,72,89,115],4);cv.setUint32(8,Math.round(dpmm*1000));cv.setUint32(12,Math.round(dpmm*1000));chunk[16]=1;
    let crc=0xffffffff;for(let i=4;i<17;i++){crc^=chunk[i];for(let b=0;b<8;b++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}cv.setUint32(17,(crc^0xffffffff)>>>0);
    const parts=[bytes.slice(0,8)];for(let at=8;at<bytes.length;){const length=view.getUint32(at),tag=String.fromCharCode(...bytes.slice(at+4,at+8)),end=at+12+length;if(tag!=="pHYs")parts.push(bytes.slice(at,end));if(tag==="IHDR")parts.push(chunk);at=end;}
    return new Blob(parts,{type:"image/png"});
  };
})(window);
