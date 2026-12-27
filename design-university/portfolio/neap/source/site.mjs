import {mark} from './mark.mjs';import {scene} from './film.mjs';import {pat,C} from './art.mjs';import {level,height,hm,now,windowFor,curve,rising,next} from './tide.mjs'
const $=q=>document.querySelector(q),N=now(),still=matchMedia('(prefers-reduced-motion:reduce)').matches
const logo=(l,o={})=>{const m=mark(l,o);return{m,s:`<svg viewBox="0 0 ${m.w} ${m.h}" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${m.d}"/></svg>`}}
const l0=level(N.m);$('.logo').innerHTML=logo(l0).s
// Hero: the word stands in the sea at today's height, and runs through the day as you scroll away
const W=()=>innerWidth,word=$('#word');let lastW=0
function hero(m){const l=level(m),o=innerWidth<820?{s:20,low:74,high:236,limpet:74}:{s:17,low:58,high:132,gap:13,limpet:58},k=mark(l,o),y=k.h-o.limpet*(.18+.62*l)
 word.innerHTML=`<svg viewBox="0 0 ${k.w} ${k.h}" aria-hidden="true"><defs><clipPath id="wv"><path d="M-200 ${y}q40-3 80 0${'t80 0'.repeat(14)}V${k.h+2}H-200Z"/></clipPath></defs><path d="${k.d}" fill="${C.ink}" fill-rule="evenodd"/><rect x="-200" width="${k.w+400}" height="${k.h+1}" clip-path="url(#wv)" fill="${C.deep}"/><path d="${k.d}" fill="${C.sea}" fill-rule="evenodd" clip-path="url(#wv)"/></svg>`
 $('#cap').textContent=`${hm(m)} at San Francisco. The water is ${height(m).toFixed(1)} m and ${rising(m)?'rising':'falling'}. ${next(m).k=='H'?'High':'Low'} water is at ${hm(next(m).m)}.`}
hero(N.m);let q=0;if(!still)addEventListener('scroll',()=>{if(q)return;q=requestAnimationFrame(()=>{q=0;const u=Math.min(1,scrollY/(innerHeight*.8));if(scrollY<innerHeight*1.4){const goal=(windowFor(Math.floor(N.m/1440))?.high??N.m+360);hero(N.m+(goal-N.m)*u)}})},{passive:true})
addEventListener('resize',()=>{if(innerWidth!=lastW){lastW=innerWidth;hero(N.m);chart()}})
const ch=$('#chart');let cm=Math.floor(N.m/1440)*1440+12*60
const K={shell:C.sea,rib:C.ink};function chart(m=cm){cm=m;const d=Math.floor(m/1440),a=d*1440,w=ch.clientWidth,h=ch.clientHeight,win=windowFor(d),top=h*.36,Y=q=>h-24-(h-24-top)*level(q),x=w*(m-a)/1440,y=Y(m)
 let p='';for(let i=0;i<=144;i++)p+=(i?'L':'M')+(w*i/144).toFixed(1)+' '+Y(a+i*10).toFixed(1)
 const inn=win&&m>=win.a&&m<=win.b,pw=Math.min(190,Math.max(104,innerWidth*.13)),flip=x>w*(w<600?.45:.6)
 const dyn=`<svg aria-hidden="true"><path d="${p}V${h}H0Z" fill="${C.deep}"/>${win?`<clipPath id="cw"><path d="${p}V${h}H0Z"/></clipPath><rect clip-path="url(#cw)" x="${w*(win.a-a)/1440}" width="${w*(win.b-win.a)/1440}" height="${h}" fill="${C.float}"/>`:''}${win?`<text x="${w*(win.high-a)/1440}" y="${Y(win.high)+34}" text-anchor="middle" font-size="${w<600?15:21}" font-weight="600" fill="${C.ink}">${w<600?'':'Swim'}</text>`:''}<path d="M${x} ${y}V${h}" stroke="${C.foam}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="9" fill="${C.foam}"/><g fill="${C.swell}" font-size="15" font-weight="600">${(w<600?[6,12,18]:[3,6,9,12,15,18,21]).filter(t=>Math.abs(w*t/24-x)>44).map(t=>`<text x="${w*t/24}" y="${h-10}" text-anchor="middle" fill="${win&&t*60+a>win.a-20&&t*60+a<win.b+20?C.ink:C.swell}">${hm(t*60)}</text>`).join('')}</g></svg><p class="tip num" style="${flip?`right:${w-x}px;text-align:right`:`left:${Math.max(x,20)}px`}"><b>${hm(m)}</b>${height(m).toFixed(1)} m. ${inn?'Go on, then.':win&&m<win.a?`Your window opens at ${hm(win.a)}.`:'You’ve missed it.'}</p><svg class="pin" viewBox="0 0 200 141" style="width:${pw}px;height:${pw*.705}px;inset:auto;left:${Math.min(w-pw-8,Math.max(8,flip?x+14:x-pw-14))}px;top:${y-pw*.705-6}px" aria-hidden="true">${win?'':''}${inn?pat({...K,lift:30,look:flip?-1:1}):level(m)<.4?pat(K):pat({...K,lift:14,lookY:-1})}</svg>`
 let g=ch.firstElementChild;if(!g||g.tagName!='DIV'){ch.innerHTML=`<div></div><input type="range" min="${a}" max="${a+1434}" step="6" value="${m}" aria-label="Time of day">`;ch.lastChild.addEventListener('input',e=>chart(+e.target.value));g=ch.firstElementChild}
 g.innerHTML=dyn;ch.lastChild.setAttribute('aria-valuetext',`${hm(m)}, ${height(m).toFixed(1)} metres`)}
chart()
$('#plates').innerHTML=scene(.4)
$('#pat').innerHTML=`<svg viewBox="0 0 200 141">${pat({lift:32,look:-1,lookY:-.4,feel:1.3})}</svg>`
const r=$('#pr'),d0=Math.floor(N.m/1440)*1440;let api;r.value=N.m-d0;const lab=()=>{const m=d0+ +r.value;$('#pt').textContent=`${hm(m)}, ${height(m).toFixed(1)} m`;r.setAttribute('aria-valuetext',$('#pt').textContent);api?.set((height(m)+.3)/2.3)};r.addEventListener('input',lab);lab()
new IntersectionObserver((e,o)=>{if(!e[0].isIntersecting)return;o.disconnect();const s=document.createElement('script');s.src='post3d.js';s.onload=()=>{try{api=window.neapPost.post($('#gl'),C.sea);window.__post=api;lab()}catch{fall()}};s.onerror=fall;document.body.append(s)},{rootMargin:'600px'}).observe($('.stage'))
function fall(){$('#gl').hidden=true;$('.stage img').hidden=false}
document.fonts?.load('800 100px "Neap Tide"').then(()=>chart())
