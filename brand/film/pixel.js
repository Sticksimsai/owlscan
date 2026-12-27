// The crew: four friends holding the chart up. Drawn pixel by pixel at 160x90.
const PXW=160,PXH=90,hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const LINE=[[-6,73],[12,58],[40,58],[54,44],[82,44],[94,30],[117,30],[146,11]];
const BAY=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
class Lay{constructor(){this.d=new Uint8ClampedArray(PXW*PXH*4)}
 px(x,y,c){x|=0;y|=0;if(x<0||y<0||x>=PXW||y>=PXH)return;const i=(y*PXW+x)*4;this.d[i]=c[0];this.d[i+1]=c[1];this.d[i+2]=c[2];this.d[i+3]=255}
 a(x,y){return x>=0&&y>=0&&x<PXW&&y<PXH?this.d[(y*PXW+x)*4+3]:0}
 r(x,y,w,h,c){for(let j=0;j<h;j++)for(let i=0;i<w;i++)this.px(x+i,y+j,c)}
 limb(x0,y0,x1,y1,w,c,s){const n=Math.ceil(Math.hypot(x1-x0,y1-y0))*2;for(let i=0;i<=n;i++){const x=Math.round(x0+(x1-x0)*i/n-w/2),y=Math.round(y0+(y1-y0)*i/n);this.r(x,y,w,2,c);this.r(x+w-1,y,1,2,s)}}
 rim(c,k){const add=[];for(let y=0;y<PXH;y++)for(let x=0;x<PXW;x++)if(this.a(x,y)&&!this.a(x,y-1))add.push((y*PXW+x)*4);for(const i of add)for(let j=0;j<3;j++)this.d[i+j]+=(c[j]-this.d[i+j])*k}
 outline(c){const add=[];for(let y=0;y<PXH;y++)for(let x=0;x<PXW;x++)if(!this.a(x,y)&&(this.a(x-1,y)||this.a(x+1,y)||this.a(x,y-1)||this.a(x,y+1)))add.push([x,y]);for(const[x,y]of add)this.px(x,y,c)}
 over(b){for(let i=0;i<b.d.length;i+=4)if(b.d[i+3]){this.d[i]=b.d[i];this.d[i+1]=b.d[i+1];this.d[i+2]=b.d[i+2];this.d[i+3]=255}}}
const K_=Object.fromEntries(Object.entries({ink:'#04070b',skin:'#f0b98a',skinS:'#c98a5e',grn:'#34a853',grnS:'#1f7a3a',grnL:'#5fd07c',hair:'#2a1a16',hairL:'#453029',wht:'#a9cbe0',whtS:'#7da3bd',fur:'#f3bd45',furS:'#c98d22',furL:'#ffdc82',met:'#8c929c',metS:'#5f656f',metL:'#b9bec7',vent:'#30353d',brn:'#7a5540',brnS:'#573a2b',teal:'#38bdb0',tealS:'#1f8a82',tealL:'#7fe8dc',blu:'#3563c9',bluS:'#23458f',den:'#2c3550',denS:'#1f2740',lime:'#4ade80'}).map(([k,v])=>[k,hex(v)]));
function body(L,cx,ly,sh,c,cS,skin,skinS,lean,pants,sleeve){const h=PXH+20;
 L.r(cx-11,sh+1,22,h,c);L.r(cx-9,sh,18,1,c);L.r(cx-12,sh+3,1,8,c);L.r(cx+7,sh+3,4,h,cS);L.r(cx+11,sh+3,1,8,cS);
 for(const[x,y,n]of[[-6,9,4],[3,11,4],[-8,22,3],[1,27,5]])for(let i=0;i<n;i++)L.px(cx+x+i,sh+y+(i>>1)*(x<0?1:-1),cS);
 if(pants<PXH){L.r(cx-11,pants,22,PXH,K_.den);L.r(cx+6,pants,5,PXH,K_.denS);L.r(cx-1,pants+3,2,PXH,K_.denS);L.r(cx-11,pants,22,1,K_.ink);L.r(cx-8,pants+3,5,4,K_.denS);L.r(cx+3,pants+3,4,4,K_.denS)}
 for(const s of[-1,1]){const x0=cx+s*10,y0=sh+5,x1=cx+s*(10+lean),y1=ly+3,m=sleeve;L.limb(x0+(x1-x0)*m,y0+(y1-y0)*m,x1,y1,4,skin,skinS);L.limb(x0,y0,x0+(x1-x0)*m,y0+(y1-y0)*m,6,c,cS);L.r(Math.round(x0+(x1-x0)*m-3),Math.round(y0+(y1-y0)*m),6,1,cS)}}
const hand=(L,x,y,c,s)=>{L.r(x-3,y-3,6,5,c);L.r(x-3,y+1,6,1,s);for(const i of[-1,1])L.r(x+i,y-3,1,3,s)};
const heads={
 kid(L,x,y){L.r(x-7,y+5,14,9,K_.hair);for(let i=0;i<7;i++)L.px(x-6+i*2,y+14,K_.hair);L.r(x-5,y+9,4,2,K_.hairL);L.r(x-9,y+7,2,4,K_.skin);L.r(x+7,y+7,2,4,K_.skinS);L.r(x-3,y+14,6,3,K_.skinS);
  L.r(x-5,y-2,10,1,K_.grn);L.r(x-7,y-1,14,1,K_.grn);L.r(x-8,y,16,8,K_.grn);L.r(x+4,y,4,8,K_.grnS);L.r(x-6,y,3,3,K_.grnL);L.r(x-1,y-3,2,1,K_.grnL);L.r(x,y-2,1,6,K_.grnS);L.r(x-4,y+4,8,4,K_.hair);L.r(x-3,y+3,6,1,K_.hair);L.r(x-4,y+7,8,1,K_.grnS)},
 dog(L,x,y){L.r(x-3,y+13,6,4,K_.furS);L.r(x-6,y-2,12,1,K_.fur);L.r(x-8,y-1,16,1,K_.fur);L.r(x-8,y,16,12,K_.fur);L.r(x-6,y+12,12,2,K_.furS);L.r(x+4,y,4,12,K_.furS);L.r(x-5,y,5,2,K_.furL);L.r(x-1,y+4,1,1,K_.furS);L.r(x+1,y+7,1,1,K_.furS);L.r(x-3,y+8,1,1,K_.furS);
  L.r(x-11,y+1,4,11,K_.furS);L.r(x-12,y+3,1,8,K_.furS);L.r(x-10,y+12,3,1,K_.furS);L.r(x+7,y+1,4,11,hex('#a87114'));L.r(x+11,y+3,1,8,hex('#a87114'));L.r(x+7,y+12,3,1,hex('#a87114'))},
 set(L,x,y){L.r(x-3,y+13,6,4,K_.metS);L.r(x-10,y-1,20,14,K_.met);L.r(x+5,y-1,5,14,K_.metS);L.r(x-10,y-1,20,1,K_.metL);L.r(x-6,y+2,11,8,K_.vent);for(let i=0;i<3;i++)L.r(x-5,y+3+i*2,9,1,K_.metS);L.px(x-9,y+11,K_.vent);L.px(x+8,y+11,K_.vent);L.px(x-9,y+1,K_.vent);L.px(x+8,y+1,K_.vent);L.r(x-1,y+11,2,2,K_.vent);
  L.limb(x-2,y-2,x-7,y-8,1,K_.metL,K_.metL);L.limb(x+2,y-2,x+7,y-7,1,K_.metL,K_.metL);L.r(x-8,y-9,2,2,K_.lime);L.r(x+7,y-8,2,2,K_.lime)},
 hood(L,x,y){L.r(x-2,y-4,4,1,K_.teal);L.r(x-4,y-3,8,1,K_.teal);L.r(x-6,y-2,12,1,K_.teal);L.r(x-8,y-1,16,13,K_.teal);L.r(x-9,y+3,18,8,K_.teal);L.r(x-7,y+12,14,3,K_.tealS);L.r(x+4,y-1,5,13,K_.tealS);L.r(x-5,y-1,3,5,K_.tealL);L.r(x,y-3,1,15,K_.tealS);L.r(x-6,y+14,12,2,K_.tealS)}};
const CREW=[{x:26,y:58,h:'kid',c:'grn',s:'grnS',k:'skin',ks:'skinS',p:200,sl:.45},{x:68,y:44,h:'dog',c:'wht',s:'whtS',k:'fur',ks:'furS',p:200,sl:.4},{x:105,y:30,h:'set',c:'brn',s:'brnS',k:'met',ks:'metS',p:84,sl:.78},{x:132,y:20,h:'hood',c:'blu',s:'bluS',k:'teal',ks:'tealS',p:74,sl:.7,slope:5}];
let SKY;const sky=()=>{if(SKY)return SKY;SKY=new Lay();const C=['#04060c','#060c16','#08131d','#0a1c22','#0c2622','#0d2f24'].map(hex);let s=11;const r=()=>(s=(s*48271)%2147483647)/2147483647;
 for(let y=0;y<PXH;y++)for(let x=0;x<PXW;x++){const v=y/PXH*4.9+BAY[(y%4)*4+x%4]/16*.9;SKY.px(x,y,C[Math.min(5,v|0)])}
 for(const[cx,cy,w]of[[30,24,26],[88,14,18],[126,46,30],[60,34,20]])for(let y=-4;y<5;y++)for(let x=-w;x<w;x++)if((x/w)**2+(y/4)**2<1&&BAY[((cy+y)%4)*4+(cx+x)%4]<5)SKY.px(cx+x,cy+y,hex('#123236'));
 for(let i=0;i<46;i++){const x=r()*PXW,y=r()*56;SKY.px(x,y,hex(i%5?'#4d6b70':'#d8f5e4'))}
 for(const[q,c,b]of[[62,'#082018',3],[70,'#0a2a1c',4],[79,'#0c3421',5]])for(let i=0;i<26;i++){const cx=i*6.6+r()*5,cy=q+r()*8,R=5+r()*5;for(let y=-R;y<PXH-cy;y++)for(let x=-R;x<=R;x++)if(y>0||x*x+y*y<R*R)SKY.px(cx+x,cy+y,hex(c))}
 return SKY};
const segD=(x,y)=>{let m=99;for(let i=0;i<LINE.length-1;i++){const[a,b]=LINE[i],[c,d]=LINE[i+1],k=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));m=Math.min(m,Math.hypot(x-a-k*(c-a),(y-b-k*(d-b))))}return m};
let DF;const inHead=(x,y,m=0)=>{const dx=x-157,dy=y-3,ax=-.836,ay=.548,f=dx*ax+dy*ay,q=Math.abs(-dx*ay+dy*ax);return f>=m&&f<=15-m*.6&&q<=f*.66-m*.8};
function crew(ctx,{off=0,step=0,pull=0,glint=-1}={}){
 if(!DF){DF=new Float32Array(PXW*(PXH+80));for(let y=0;y<PXH+80;y++)for(let x=0;x<PXW;x++)DF[y*PXW+x]=inHead(x,y-40)?(inHead(x,y-40,3)?0:2):segD(x,y-40)}
 const F=new Lay();F.over(sky());off=Math.round(off);const C=[hex('#e6ffee'),hex('#8df5b0'),hex('#4ade80'),hex('#22a355')];
 const at=(x,y)=>{const j=y-off+40;return j<0||j>=PXH+80?99:DF[j*PXW+x]};
 for(let y=0;y<PXH;y++)for(let x=0;x<PXW;x++){const d=at(x,y),b=BAY[(y%4)*4+x%4]/16;if(d<11){const g=Math.max(0,1-(d-2.5)/8);if(g*.95>b){const i=(y*PXW+x)*4,k=.12+.4*g*g;for(let j=0;j<3;j++)F.d[i+j]+=(C[2][j]-F.d[i+j])*k}}}
 const bodies=CREW.map((p,i)=>{const L=new Lay(),dip=(step+i)%2,ly=p.y+off,hy=ly+9+dip+pull,sh=ly+26+pull;body(L,p.x,ly,sh,K_[p.c],K_[p.s],K_[p.k],K_[p.ks],p.h==='set'?-1:-2,p.p+off,p.sl);heads[p.h](L,p.x,hy);L.rim(C[2],.45);L.outline(K_.ink);return L});
 for(const i of[3,2,1,0])F.over(bodies[i]);
 for(let y=0;y<PXH;y++)for(let x=0;x<PXW;x++){const d=at(x,y);if(d<3.3){let c=d<1?C[1]:d<2.3?C[2]:C[3];if(glint>=0&&Math.abs(x-glint+(y%20)*.5-5)<2.5&&d<2.3)c=C[0];F.px(x,y,c)}}
 CREW.forEach(p=>{const L=new Lay(),e=p.h==='set'?9:8;hand(L,p.x-e,p.y+off+(p.slope||0),K_[p.k],K_[p.ks]);hand(L,p.x+e,p.y+off-(p.slope?7:0),K_[p.k],K_[p.ks]);L.outline(K_.ink);F.over(L)});
 ctx.putImageData(new ImageData(F.d,PXW,PXH),0,0)}
const crewCanvas=()=>{const c=document.createElement('canvas');c.width=PXW;c.height=PXH;return c};
const crewCrop=(x,y,w,h,css='')=>{const c=crewCanvas();crew(c.getContext('2d'));const o=document.createElement('canvas');o.width=w;o.height=h;o.getContext('2d').drawImage(c,-x,-y);return `<img src="${o.toDataURL()}" style="width:100%;height:100%;display:block;object-fit:cover;image-rendering:pixelated;${css}">`};
