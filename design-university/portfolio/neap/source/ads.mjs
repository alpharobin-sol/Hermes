import {mark} from './mark.mjs';import {C,pat} from './art.mjs'
const lv=h=>(h+.6)/2.8,L=(h,c,w)=>{const m=mark(lv(h));return`<svg class="lg" style="width:${w}px" viewBox="0 0 ${m.w} ${m.h}"><path fill="${c}" fill-rule="evenodd" d="${m.d}"/></svg>`}
// Three hours of one day. The post says how high; the line says what to do about it.
const A={a:['P-ad1','07:24','Kettle on.',.8,C.ink,'50% 50%'],b:['P-ad2','09:00','Not yet.',.97,C.ink,'50% 50%'],c:['P-ad3','12:24','Go on, then.',1.8,C.ink,'50% 50%']}
const st=h=>Math.round(138-lv(h)*78)
const k=location.hash.slice(1);document.body.className=k
if(A[k]){const[f,t,s,h,c,pos]=A[k],w=st(h);document.body.innerHTML=`<img src="${window.EXT?f+window.EXT:f+'.png'}" style="object-position:${pos}"><h1 class="big num" style="--w:${w}%;color:${c}">${t}<br>${s}</h1>${L(h,c,270)}`;document.fonts.ready.then(()=>{const e=document.querySelector('h1');e.style.fontSize='100px';e.style.fontSize=Math.min(196,100*952/e.offsetWidth)+'px'})}
if(k=='end'){document.body.innerHTML=`<svg viewBox="0 0 1600 900" width="1600" height="900"><rect width="1600" height="900" fill="${C.ink}"/><g fill="${C.foam}"><rect y="372" width="1600" height="16"/>${[0,1,2].map(i=>`<rect x="${i==1?1360:1450}" y="${84+i*96}" width="${i==1?240:150}" height="12"/>`).join('')}<text x="84" y="832" font-size="560" font-family="Neap Tide" font-weight="800" style="font-stretch:120%">0</text></g><rect x="-60" y="336" width="1720" height="88" rx="44" fill="${C.float}"/></svg><h1 class="big">The tide’s out.<br>So’s the thread.</h1><p>Anyone selling below this line isn’t us.</p>`}
