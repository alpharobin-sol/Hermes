import {mark} from './mark.mjs';import {C,pat} from './art.mjs'
const lv=h=>(h+.6)/2.8,L=(h,c,w)=>{const m=mark(lv(h));return`<svg class="lg" style="width:${w}px" viewBox="0 0 ${m.w} ${m.h}"><path fill="${c}" fill-rule="evenodd" d="${m.d}"/></svg>`}
// Three hours of one day. The post says how high; the line says what to do about it.
const A={a:['P-ad1','07:24','Kettle on.',.8,C.ink,'50% 50%'],b:['P-ad2','09:00','Not yet.',.97,C.ink,'50% 50%'],c:['P-ad3','12:24','Go on, then.',1.8,C.ink,'50% 50%']}
const st=h=>Math.round(138-lv(h)*78)
const k=location.hash.slice(1);document.body.className=k
if(A[k]){const[f,t,s,h,c,pos]=A[k],w=st(h);document.body.innerHTML=`<img src="${window.EXT?f+window.EXT:f+'.png'}" style="object-position:${pos}"><h1 class="big num" style="--w:${w}%;color:${c}">${t}<br>${s}</h1>${L(h,c,270)}`;document.fonts.ready.then(()=>{const e=document.querySelector('h1');e.style.fontSize='100px';e.style.fontSize=Math.min(196,100*952/e.offsetWidth)+'px'})}
if(k=='end'){document.body.innerHTML=`<h1 class="big">You’ve hit<br>low water.</h1><p>Anyone selling below this line isn’t us.</p><i></i><svg class="pt" viewBox="0 0 200 141">${pat({})}</svg>`}
