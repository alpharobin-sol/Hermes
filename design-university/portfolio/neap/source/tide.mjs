import D from './tide.json'
export const station=D.station,DAYS=8,LO=-.6,HI=2.2
const M=1440
export const hm=m=>{m=((Math.round(m)%M)+M)%M;return String(m/60|0).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
export const height=m=>{const i=Math.max(0,Math.min(D.v.length-1.001,m/D.step)),k=i|0;return D.v[k]+(D.v[k+1]-D.v[k])*(i-k)}
export const level=m=>(height(m)-LO)/(HI-LO)
const base=Date.UTC(2026,11,27)
const toMin=s=>(Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10),+s.slice(11,13),+s.slice(14,16))-base)/6e4
export const turns=D.hilo.map(([t,v,k])=>({m:toMin(t),v,k}))
export const date=d=>new Date(base+d*M*6e4)
export const dayName=(d,o={weekday:'short'})=>date(d).toLocaleDateString('en-GB',{...o,timeZone:'UTC'})
export const SUN=[7*60+24,16*60+57] // San Francisco, late December
// The swim window: around high water, in daylight, for as long as the swimmer likes to be near it
export function windowFor(day,half=60){return turns.filter(t=>t.k=='H'&&t.m>=day*M&&t.m<(day+1)*M).map(t=>({high:t.m,v:t.v,a:Math.max(t.m-half,day*M+SUN[0]),b:Math.min(t.m+half,day*M+SUN[1])})).find(w=>w.b-w.a>=30)||null}
export const next=m=>turns.find(t=>t.m>m)
// The next turn decides, never two rounded readings: before low water the sea is falling
export const rising=m=>next(m)?.k=='H'
export const slack=m=>turns.some(t=>Math.abs(t.m-m)<=15)
export function now(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const m=toMin(`${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`);return m>=0&&m<DAYS*M-60?{m,live:true}:{m:11*60+10,live:false}}
export function curve(a,b,w,h,pad=0){let d='';for(let i=0;i<=120;i++){const m=a+(b-a)*i/120;d+=(i?'L':'M')+(w*i/120).toFixed(1)+' '+(h-pad-(h-2*pad)*level(m)).toFixed(1)}return d}
