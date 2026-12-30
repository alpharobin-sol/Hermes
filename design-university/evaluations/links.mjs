// node links.mjs : asks for every address in the knowledge base once and prints what answered. A refusal to a script (401, 403, 429) is not a dead page.
import fs from 'fs';import {execFile} from 'child_process'
const root=new URL('..',import.meta.url).pathname,F=['SOURCE_LIBRARY.md','DESIGN_PRINCIPLES.md','HERMES_DESIGN_BIBLE.md','KNOWLEDGE.md'],U=[...new Set(F.filter(f=>fs.existsSync(root+f)).flatMap(f=>[...fs.readFileSync(root+f,'utf8').matchAll(/\]\((https?:[^)\s]+)\)/g)].map(m=>m[1])))]
const ask=u=>new Promise(r=>execFile('curl',['-sL','-o','/dev/null','-m','20','-A','Mozilla/5.0','-w','%{http_code}',u],(e,o)=>r([+o||0,u])))
const out=[];for(let i=0;i<U.length;i+=8)out.push(...await Promise.all(U.slice(i,i+8).map(ask)))
const g={};for(const[c,u]of out)(g[c]??=[]).push(u);for(const c in g){console.log(c,g[c].length);if(+c!=200)g[c].forEach(u=>console.log('   ',u))}
