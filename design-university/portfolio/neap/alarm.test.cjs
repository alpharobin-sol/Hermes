// Every day of the week view, at four real times and all three window settings: the button must name that day and hour, and save what it says.
const {chromium}=require('playwright'),BASE=process.env.BASE||'http://localhost:8130/neap/'
;(async()=>{const b=await chromium.launch();let n=0,none=0;const bad=[]
 await Promise.all(['2026-12-27T15:14:00Z','2026-12-27T19:30:00Z','2026-12-28T04:42:00Z','2026-12-30T14:00:00Z'].map(async at=>{const p=await b.newPage({viewport:{width:390,height:844}});p.on('pageerror',e=>bad.push(e.message));await p.clock.setFixedTime(new Date(at));await p.goto(BASE+'app.html');const today=await p.evaluate(()=>new Date().toLocaleDateString('en-GB',{weekday:'short',timeZone:'America/Los_Angeles'}));const today0=Math.floor((+new Date(at)-8*36e5-Date.UTC(2026,11,27))/864e5),clock=(+new Date(at)-8*36e5-Date.UTC(2026,11,27))/6e4
  for(const h of['30','60','120']){await p.click('[data-t=you]');await p.check(`input[value="${h}"]`,{force:true});for(let d=0;d<7;d++){await p.click('[data-t=week]');const r=p.locator(`#app [data-day="${d}"]`),t=await r.innerText(),w=t.match(/(\d\d):(\d\d) to/),name=d==today0?'':t.trim().split('\n')[0].trim()
   await r.click();if(!w)continue;const mins=+w[1]*60+ +w[2]-60,due=d*1440+mins>clock,hh=String(mins/60|0).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');n++
   const btn=p.locator('#app [data-a=alert]'),got=await btn.count()?await btn.innerText():'';const want=`Wake me ${name?name+' ':''}${hh}`
   if(!due){none++;if(got==want)bad.push(`${at} ${h} day ${d}: offered an alarm already past`);continue}
   if(got!=want){bad.push(`${at} ${h} day ${d}: wanted "${want}", got "${got}"`);continue}
   await btn.click();await p.click('[data-t=you]');const s=await p.locator('#app fieldset').nth(1).innerText(),long=new Date(Date.UTC(2026,11,27+d)).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'});if(!s.includes(`${long} at ${hh}`))bad.push(`saved "${s.slice(0,60)}" for ${long} ${hh}`)}}await p.close()}))
 await b.close();console.log(`${n} windows, ${none} already past, ${bad.length} wrong`);bad.slice(0,8).forEach(x=>console.log(' ',x));process.exit(bad.length?1:0)})()
