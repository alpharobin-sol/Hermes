// Neap wordmark. One rule: the stroke never changes, only the height does, and the limpet (A) never moves.
const r=n=>+n.toFixed(2)
export function mark(level=.5,{s=20,low=78,high=190,gap=11,limpet=78}={}){
  const h=low+(high-low)*level,W=high,b=W;let x=0,d='';const t=b-h
  // N: straight legs, a diagonal as thick as the legs
  const n=84,k=s*1.28;d+=`M${x} ${r(b)}V${r(t)}H${r(x+k)}L${r(x+n-s)} ${r(b-s*1.35)}V${r(t)}H${x+n}V${r(b)}H${r(x+n-k)}L${x+s} ${r(t+s*1.35)}V${r(b)}Z`;x+=n+gap
  const e=64,m=t+(h-s)/2;d+=`M${x} ${r(b)}V${r(t)}H${x+e}V${r(t+s)}H${x+s}V${r(m)}H${x+e-7}V${r(m+s)}H${x+s}V${r(b-s)}H${x+e}V${r(b)}Z`;x+=e+gap-1
  // A: the limpet, a low cone with a slightly off-centre peak
  const a=98,l=b-limpet,ax=x;const L=u=>r(b-limpet*u);d+=`M${x} ${r(b)}L${x+31} ${L(.86)}C${x+36} ${L(.965)} ${x+41} ${L(1)} ${x+48} ${L(1)}C${x+55} ${L(1)} ${x+61} ${L(.96)} ${x+66} ${L(.85)}C${x+78} ${L(.58)} ${x+90} ${L(.27)} ${x+a} ${r(b)}Z`;x+=a+gap-1
  const p=76,bh=Math.max(s*2+12,h*.6),R=Math.min(bh/2,30),q=R-Math.min(s,R-4);d+=`M${x} ${r(b)}V${r(t)}H${r(x+p-R)}A${R} ${R} 0 0 1 ${x+p} ${r(t+R)}V${r(t+bh-R)}A${R} ${R} 0 0 1 ${r(x+p-R)} ${r(t+bh)}H${x+s}V${r(b)}ZM${x+s} ${r(t+s)}V${r(t+bh-s)}H${r(x+p-R)}A${q} ${q} 0 0 0 ${x+p-s} ${r(t+bh-R)}V${r(t+R)}A${q} ${q} 0 0 0 ${r(x+p-R)} ${r(t+s)}Z`
  x+=p;return{d,w:x,h:W,top:t,limpet:{x:ax,w:a,y:l,h:limpet}}
}
export const svg=(lv,c='#0f2420',o={})=>{const m=mark(lv,o);return`<svg viewBox="0 0 ${m.w} ${m.h}" fill="${c}" fill-rule="evenodd"><path d="${m.d}"/></svg>`}
