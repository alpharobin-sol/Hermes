import {mark} from './mark.mjs';import {pat,sea,cap,C} from './art.mjs';import {height,level,hm} from './tide.mjs'
const FB=57,W=1920,H=1080,B=.625,cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),out=u=>1-(1-cl(u))**4,io=u=>{u=cl(u);return u<.5?4*u**3:1-(-2*u+2)**3/2}
const spring=(u,z=.42,w=11)=>u<=0?0:1-Math.exp(-z*w*u)*Math.cos(w*Math.sqrt(1-z*z)*u),r=n=>n.toFixed(1)
const wave=(y,p,A=9,h=H)=>{let d=`M0 ${h}V${r(y)}`;for(let x=0;x<=W;x+=24)d+=`L${x} ${r(y+Math.sin(x*.0085+p)*A+Math.sin(x*.0043-p*.7)*A*.6)}`;return d+`V${h}Z`}
const txt=(s,x,y,size,st,c,o='')=>`<text x="${r(x)}" y="${r(y)}" font-family="Neap Tide" font-weight="800" font-size="${r(size)}" style="font-stretch:${r(st)}%" fill="${c}" ${o}>${s}</text>`
const sub=(s,x,y,c,a='start')=>`<text x="${x}" y="${y}" font-family="Neap Text" font-weight="600" font-size="${a=="middle"?54:38}" fill="${c}" text-anchor="${a}" style="font-variant-numeric:tabular-nums">${s}</text>`
const img=(d,i,o='')=>`<image href="fr/${d}/${String(i).padStart(4,'0')}.jpg" width="${W}" height="${H}" ${o}/>`
function swim(t){const u=t-12.5,z=1.02+.05*u;let s='';
  // two swimmers cross a wide swell: each stroke is an arm over, on the half beat
  const sw=(x,y,k,ph)=>{const c=((t+ph)%(2*B))/(2*B),a=-Math.PI*c*1.15,bob=Math.sin((t+ph)*5)*4,arm=c<.8?`<path d="M${r(-16*k)} ${r(4*k)}Q${r((-16+30*Math.cos(a)-8)*k)} ${r((4+44*Math.sin(a))*k)} ${r((-18+58*Math.cos(a+.25))*k)} ${r((6+46*Math.sin(a+.25))*k)}" stroke="${C.ink}" stroke-width="${r(9*k)}" stroke-linecap="round" fill="none"/>`:'';return`<g transform="translate(${r(x)} ${r(y+bob)})">${arm}${cap(0,0,k)}</g>`}
  s+=`<g transform="translate(960 540) scale(${z.toFixed(4)}) translate(-960 -540)"><circle cx="1430" cy="150" r="86" fill="${C.foam}"/>${sea(235,1080,[C.sea,C.swell,C.sea,C.deep],{seed:7,n:15,x0:-60,x1:1990,phase:t*.9,amp:1.15})}<g fill="${C.foam}">${Array.from({length:10},(_,i)=>{const q=i/10,yy=250+q*q*330,w=120+(i%3)*44+Math.sin(t*3+i*1.7)*26;return`<rect x="${r(1430-w/2+(i%2?22:-16))}" y="${r(yy)}" width="${r(w)}" height="${r(4+q*13)}" rx="${r(2+q*6)}"/>`}).join('')}</g>${sw(820+u*74,520,1.9,0)}${sw(560+u*80,640,2.5,.5)}<path d="${wave(835,t*1.6,16)}" fill="${C.deep}"/></g>`;return s}
export const scene=u=>`<svg viewBox="0 60 1920 1020" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Two swimmers in orange caps crossing a swell at sunrise"><rect width="1920" height="1080" fill="${C.dusk}"/>${swim(12.5+u)}</svg>`
export function draw(t){
 let s='',bg=C.swell
 if(t<5){ // Low water. The rock, the limpet, the words lying flat. Then the water comes.
  const u=t-2.5,rise=io(u/2.5),lv=.18+.5*rise,y=H+30-(H*.68)*io((t-1.7)/3.3)
  const st=150-84*rise,size=150+rise*170,line=(q,yy,d)=>{const k=out((t-d)/.55);return`<g clip-path="url(#w${d*10})"><clipPath id="w${d*10}"><rect x="0" y="${yy-size*1.05}" width="${W}" height="${size*1.35}"/></clipPath>${txt(q,118,yy+(1-k)*size*1.2,size,st,C.ink)}</g>`}
  s+=line('The sea',300+rise*60,.625)+line('won’t wait.',300+rise*60+size*.93,1.25)
  s+=`<path d="${wave(y,t*2.1)}" fill="${C.deep}"/><rect y="940" width="${W}" height="140" fill="${C.ink}"/>`
  const sub2=y<800,lift=sub2?spring((t-3.5)/.9)*16:0;s+=`<g transform="translate(1330 652) scale(2.05)">${pat({lift:Math.max(0,lift),look:-.7,lookY:-.8,feel:.4+.4*Math.sin(t*4)})}</g>`
  s+=sub(`${hm(444+Math.max(0,t-1.25)*36)}`,118,1026,C.foam)}
 else if(t<10){const f=t<7.5?Math.min(118,Math.round((t-5)/2.5*59)*2):0;if(t<7.5){s+=img('a',f);const m=444+354*(e=>e*e*(3-2*e))(f/119);s+=txt(hm(m),118,330,210,64+50*(1-level(m)),C.ink)+sub(`${height(m).toFixed(1)} m at San Francisco`,124,400,C.ink)}
  else{const g=1+Math.min(FB-1,Math.round((t-7.5)/2.5*(FB-1)));s+=`<image href="fb/${String(g).padStart(4,'0')}.jpg" y="-60" width="${W*1.15}" height="${H*1.15}"/>`;const k=out((t-8.1)/.5);s+=`<clipPath id="q"><rect x="0" y="700" width="1100" height="380"/></clipPath><g clip-path="url(#q)">${txt('You needn’t',118,872+(1-k)*330,140,64,C.ink)}${txt('either.',118,1000+(1-out((t-8.725)/.5))*330,140,64,C.ink)}</g>`}}
 else if(t<12.5){ // Pat: anticipation, up, settle, a look at us, a look at the time
  const u=t-10,sq=u<.5?io(u/.5):1-spring((u-.5)/.9,.35,12),lift=u<.5?14-8*io(u/.5):14+22*spring((u-.55)/1,.36,11),look=u<1.5?-1+2*io((u-1.05)/.3):1-1.4*io((u-1.7)/.25)
  bg=C.deep;s+=`<path d="${wave(130,t*2.1,12)}" fill="${C.sea}" opacity=".35"/><rect y="860" width="${W}" height="220" fill="${C.ink}"/><g transform="translate(${960-545} 98) scale(5.45)"><g transform="translate(100 140) scale(${1+.05*sq} ${1-.07*sq}) translate(-100 -140)">${pat({lift,look,lookY:u>1.7?-.8:0,feel:.6+1*Math.sin(u*5)*.5,tilt:u>.55?-7*Math.exp(-(u-.55)*3)*Math.sin((u-.55)*13):0,lid:u>1.42&&u<1.54?1:0,shell:'#0b1c19'})}</g></g>`}
 else if(t<15){const u=t-12.5;bg=C.dusk;s+=swim(t);const k=out((u-.625)/.5);s+=`<clipPath id="z"><rect y="790" width="${W}" height="290"/></clipPath><g clip-path="url(#z)">${txt('Go on, then.',118,1000+(1-k)*300,236,64,C.foam)}</g>`}
 else{ // The mark: it lies flat, rises with the water, overshoots a little, and rests at today's high
  const u=t-15,goal=.72,l=u<.3?0:u<2.5?goal*io((u-.3)/2.2)*.96:goal*(.96+.04*spring((u-2.5)/.6,.4,10)),m=mark(l,{s:20,low:78,high:190,limpet:78}),k=3.6,x=960-m.w*k/2,b=760,y=H+40-(H-470)*io((u-.1)/2.4)-(u>2.5?0:0)
  const wy=b-m.limpet.h*k*.62+ (H-b+140)*(1-io((u-.2)/2.2));bg=C.float;s+=`<g transform="translate(${r(x)} ${r(b-m.h*k)}) scale(${k})"><path d="${m.d}" fill="${C.ink}" fill-rule="evenodd"/></g><clipPath id="v"><path d="${wave(wy,t*2.1,11)}"/></clipPath><path d="${wave(wy,t*2.1,11)}" fill="${C.deep}"/><g clip-path="url(#v)"><g transform="translate(${r(x)} ${r(b-m.h*k)}) scale(${k})"><path d="${m.d}" fill="${C.swell}" fill-rule="evenodd"/></g></g>`
  const a=out((u-2.5)/.4);s+=`<clipPath id="g"><rect y="826" width="${W}" height="90"/></clipPath><g clip-path="url(#g)"><g transform="translate(0 ${r((1-a)*70)})">${sub('Know when the water’s right.',960,888,C.foam,'middle')}</g></g>`}
 return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${bg}"/>${s}</svg>`}
window.draw=async t=>{document.body.innerHTML=draw(t);await Promise.all([...document.images].map(i=>i.decode?.().catch(()=>0)));for(const i of document.querySelectorAll('image')){const p=new Image;p.src=i.getAttribute('href');await p.decode().catch(()=>0)}}
