import {pat,C,sea} from '../neap/source/art.mjs';import {mark} from '../neap/mark.mjs';import {curve} from '../neap/tide.mjs'
const $=(q,e=document)=>e.querySelector(q),still=matchMedia('(prefers-reduced-motion:reduce)'),lerp=(a,b,t)=>a+(b-a)*t,cl=(x)=>Math.max(0,Math.min(1,x))
const S=[
['clamp','Up, and down','A limpet lifts slowly and slams shut. A small dip before the lift is the anticipation, the overshoot is the weight, and the lids arrive last. Pressing it mid-move turns it round from where it is.','SVG, one spring'],
['type','The word is the water','Letters narrow and grow as the sea comes in. One variable-font axis and one height, off the same number, so they can’t drift apart.','Variable font width, one clock'],
['share','Where did that come from?','The day you pick becomes the page you open, so nobody has to ask where they are. It goes back the same way.','FLIP, 240 ms'],
['ease','Four ways to arrive','Same distance, same 900 ms. Linear is a machine. Ease-out is a control answering. Ease-in-out is a thing travelling. The last one is a limpet hitting rock.','Web Animations easing'],
['loop','The sea that never restarts','Every wave crosses a whole number of its own lengths in eight seconds, so the last frame is the first.','SVG, whole-number phases'],
['logo','Neap, arriving','Low water, one held breath, then the tide. The A never moves, so the eye has somewhere to stand.','One curve drives four letters']]
$('#m').innerHTML=S.map(([id,h,p,t],i)=>`<section id="${id}"><div class="tx"><h2>${h}</h2><p>${p}</p><small>${t}</small></div><div class="st"></div></section>`).join('')
const st=id=>$(`#${id} .st`)
// run a clock; returns a stop. Reduced motion jumps to the end.
const play=(ms,f,done)=>{if(still.matches){f(1);done?.();return()=>{}}let t0,id;const k=t=>{t0??=t;const u=Math.min(1,(t-t0)/ms);f(u);u<1?id=requestAnimationFrame(k):done?.()};id=requestAnimationFrame(k);return()=>cancelAnimationFrame(id)}
const btn=(id,l)=>{const b=document.createElement('button');b.className='go';b.textContent=l;$(`#${id} .tx`).append(b);return b}
{ // 1 spring, interruptible
 const s=st('clamp');s.innerHTML='<svg viewBox="-20 -30 240 180" aria-hidden="true"></svg>';const g=$('svg',s),b=btn('clamp','Lift Pat');let x=0,v=0,to=0,wait=0,run=0
 const draw=()=>{const l=Math.max(0,x),q=1+Math.max(-.05,Math.min(.05,-v*.00035));g.innerHTML=`<g transform="translate(100 140) scale(${2-q} ${q}) translate(-100 -140)">${pat({lift:Math.max(0,l),lid:l>8?cl(1-(l-10)/14):0,look:-.7*cl((l-20)/10),feel:cl(l/30)*1.2-.2+v*.002})}</g><path d="M-20 143H220" stroke="${C.ink}" stroke-width="6"/>`}
 let last;const k=t=>{const d=Math.min(.032,(t-last)/1000||.016);last=t;if(wait>0){wait-=d;x=lerp(x,-3,.3)}else{const up=to>0,K=up?70:520,D=up?9:44;for(let i=0;i<4;i++){v+=((to-x)*K-v*D)*d/4;x+=v*d/4}}draw();if(Math.abs(to-x)<.05&&Math.abs(v)<.05&&wait<=0){x=to;v=0;draw();run=0}else requestAnimationFrame(k)}
 b.onclick=()=>{to=to?0:32;b.textContent=to?'Knock':'Lift Pat';if(still.matches){x=to;v=0;return draw()}if(to&&x<2)wait=.12;if(!run){run=1;last=undefined;requestAnimationFrame(t=>{last=t;k(t)})}};draw()}
{ // 2 kinetic type: the word stands on the floor, fills the panel, and the water rises through it
 const s=st('type');s.innerHTML='<div class="k"><p></p><div class="w" aria-hidden="true"><p></p></div></div>';const ps=s.querySelectorAll('p'),k=$('.k',s),b=btn('type','Bring it in');let lv=0,stop,up=0
 const f=l=>{lv=l;const t=l>.72?'Go on, then.':l>.3?'Not yet.':'Kettle on.',W=k.clientWidth-48,H=k.clientHeight;ps.forEach(p=>{p.textContent=t;p.style.fontStretch=lerp(138,60,l)+'%';p.style.transform='none'});const x=W/ps[0].offsetWidth,y=H*lerp(.2,.74,l)/(100*.72);ps.forEach(p=>p.style.transform=`scale(${x},${y})`);$('.w',s).style.height=H*lerp(.06,.46,l)+'px'}
 document.fonts.load('800 100px "Neap Tide"').then(()=>f(lv));addEventListener('resize',()=>f(lv));f(0)
 b.onclick=()=>{stop?.();up=1-up;const a=lv,z=up;b.textContent=up?'Let it out':'Bring it in';stop=play(1800,u=>f(lerp(a,z,u<.5?4*u*u*u:1-(-2*u+2)**3/2)))}}
{ // 3 shared element
 const s=st('share'),D=[['Sun 27','12:20 to 14:20','1.9 m'],['Mon 28','13:20 to 15:20','1.6 m'],['Tue 29','14:29 to 16:29','1.4 m']];let open=null
 const wave=i=>`<svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><path d="${curve(i*1440,(i+1)*1440,300,100,10)}V100H0Z" fill="${C.sea}"/></svg>`
 const flip=(a,el)=>{if(still.matches)return;const b=el.getBoundingClientRect();el.animate([{transformOrigin:'0 0',transform:`translate(${a.left-b.left}px,${a.top-b.top}px) scale(${a.width/b.width},${a.height/b.height})`},{transformOrigin:'0 0',transform:'none'}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'})}
 const draw=(from)=>{s.innerHTML=open==null?`<div class="ls">${D.map((d,i)=>`<button data-i="${i}"><b>${d[0]}</b>${wave(i)}</button>`).join('')}</div>`:`<div class="one"><button class="go" data-back>Back</button><h3>${D[open][1]}</h3><p>High water ${D[open][2]}</p>${wave(open)}</div>`;if(from!=null)flip(from,s.querySelectorAll('svg')[open==null?s._i:0])}
 s.onclick=e=>{const b=e.target.closest('button');if(!b)return;if('back'in b.dataset){const r=$('.one svg',s).getBoundingClientRect();s._i=open;open=null;draw(r);s.querySelectorAll('button')[s._i].focus({preventScroll:true})}else{const r=$('svg',b).getBoundingClientRect();open=+b.dataset.i;draw(r);$('[data-back]',s).focus({preventScroll:true})}};draw()}
{ // 4 easing
 const s=st('ease'),E=[['Linear','linear'],['Ease-out','cubic-bezier(.2,.8,.2,1)'],['Ease-in-out','cubic-bezier(.65,0,.35,1)'],['Slam','cubic-bezier(.7,0,1,.4)']];s.innerHTML=`<div class="tr">${E.map(e=>`<div><span>${e[0]}</span><i><u></u></i></div>`).join('')}</div>`;const b=btn('ease','Race them');let at=0
 b.onclick=()=>{at=1-at;s.querySelectorAll('i').forEach((t,n)=>{const u=t.firstChild,W=t.clientWidth-u.offsetWidth,a=[0,W][1-at],z=[0,W][at];const go=()=>u.style.transform=`translateX(${z}px)`;if(still.matches)return go();u.getAnimations().forEach(x=>x.cancel());go();u.animate([{transform:`translateX(${a}px)`},{transform:`translateX(${z}px)`}],{duration:900,easing:E[n][1]})})}}
{ // 5 loop
 const s=st('loop');s.innerHTML=`<svg viewBox="0 0 800 420" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Five bands of sea rolling at different speeds"></svg>`;const g=$('svg',s),b=btn('loop','Start the sea'),T=[C.sea,C.swell,C.deep,C.sea,C.ink];let on=0,ph=0,l
 const draw=()=>{g.innerHTML=`<rect width="800" height="420" fill="${C.dusk}"/><circle cx="600" cy="92" r="44" fill="${C.foam}"/>`+T.map((c,i)=>{const y=130+i*i*11+i*22,A=4+i*4.5,n=7-i;let d='M0 420';for(let x=0;x<=800;x+=8)d+=`L${x} ${(y+Math.sin((x/800*n+ph*(i%2?1:-1)*(1+(i>2)))*6.2832)*A).toFixed(1)}`;return`<path d="${d}V420Z" fill="${c}"/>`}).join('')}
 const k=t=>{if(!on)return;ph=(ph+(t-(l??t))/8000)%1;l=t;draw();requestAnimationFrame(k)};const set=v=>{on=v;l=undefined;b.textContent=on?'Hold the sea':'Start the sea';if(on)requestAnimationFrame(k)};b.onclick=()=>set(!on);new IntersectionObserver(e=>{if(!e[0].isIntersecting&&on)set(0)}).observe(s);draw()}
{ // 6 logo
 const s=st('logo');s.innerHTML='<svg viewBox="-20 -20 394 230" role="img" aria-label="Neap"></svg>';const g=$('svg',s),b=btn('logo','Play it');let stop
 const f=(l,w)=>{const k=mark(l,{low:78,high:180});const y=200-w*150;let d=`M-300 400V${y}`;for(let x=-300;x<=700;x+=10)d+=`L${x} ${(y+Math.sin(x*.03+w*9)*4).toFixed(1)}`;d+='V400Z';const p=`<path transform="translate(0 ${190-k.h})" d="${k.d}" fill-rule="evenodd"/>`;g.innerHTML=`<clipPath id="wv"><path d="${d}"/></clipPath><g fill="${C.foam}">${p}</g><path d="${d}" fill="${C.sea}"/><g clip-path="url(#wv)" fill="${C.ink}">${p}</g>`}
 const run=()=>{stop?.();stop=play(2600,u=>{const a=cl(u/.14),z=cl((u-.2)/.62),e=1-(1-z)**3,back=z>0?Math.sin(z*Math.PI*2.2)*(1-z)*.05:0;f(cl(.12-.12*Math.sin(a*Math.PI/2)+e+back),e*.62)})};b.onclick=run;f(1,.62)}
