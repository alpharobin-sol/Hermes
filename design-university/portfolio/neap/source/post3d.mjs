import {Scene,PerspectiveCamera,WebGLRenderer,LatheGeometry,Vector2,Mesh,MeshPhysicalMaterial,CanvasTexture,CylinderGeometry,Group,DirectionalLight,Color,PMREMGenerator,MeshBasicMaterial,PlaneGeometry,PCFSoftShadowMap,ShadowMaterial,ACESFilmicToneMapping,SRGBColorSpace} from 'three'
// Same measurements as the Blender model, in centimetres
export function post(canvas,bg){
  const g=new WebGLRenderer({canvas,antialias:true,alpha:true});g.setPixelRatio(Math.min(devicePixelRatio,2));g.toneMapping=ACESFilmicToneMapping;g.toneMappingExposure=1.05;g.outputColorSpace=SRGBColorSpace;g.shadowMap.enabled=true;g.shadowMap.type=PCFSoftShadowMap
  const s=new Scene,c=new PerspectiveCamera(17,1,1,300),P=new Group;s.add(P)
  // A little studio to reflect: two softboxes in a dim warm room
  const room=new Scene;room.background=new Color(bg).multiplyScalar(.5);const soft=(w,h,x,y,z,k)=>{const m=new Mesh(new PlaneGeometry(w,h),new MeshBasicMaterial({color:new Color(k,k,k*.96)}));m.position.set(x,y,z);m.lookAt(0,0,0);room.add(m)};soft(6,9,-9,6,6,14);soft(2,9,9,3,-4,9);soft(12,3,0,11,0,3)
  const pm=new PMREMGenerator(g);s.environment=pm.fromScene(room,.03).texture
  const M=(color,o={})=>new MeshPhysicalMaterial({color,roughness:.42,clearcoat:.35,clearcoatRoughness:.2,...o}),R=3,T=14.2,v=(x,y)=>new Vector2(x,y),arc=(cx,cy,r,a,b)=>Array.from({length:9},(_,i)=>{const t=a+(b-a)*i/8;return v(cx+r*Math.cos(t),cy+r*Math.sin(t))}),q=Math.PI/2
  const add=(geo,m,y=0)=>{const o=new Mesh(geo,m);o.position.y=y;o.castShadow=o.receiveShadow=true;P.add(o);return o}
  const e0=.25;add(new LatheGeometry([v(0,0),...arc(R-e0,e0,e0,-q,0),v(R,7),...arc(R-e0,T-e0,e0,0,q),v(0,T)],128),M('#14332d',{roughness:.55,clearcoat:.12}))
  // The same printed scale as the Blender post, drawn in the brand's own figures
  const label=()=>{const k=document.createElement('canvas'),S=8;k.width=60*S;k.height=142*S;const x=k.getContext('2d'),Y=m=>k.height-(26+102*(m+.3)/2.3)*S;x.fillStyle='#eef1ea';for(const m of[0,1,2]){x.fillRect(0,Y(m)-5,k.width,10);x.font='800 272px "Neap Tide"';x.fillText(m,28,Y(m)+224)}for(const m of[.25,.5,.75,1.25,1.5,1.75])x.fillRect(m%1==.5?328:392,Y(m)-4,k.width,8);const t=new CanvasTexture(k);t.colorSpace=SRGBColorSpace;t.anisotropy=8;return t}
  const w=6/R,lab=add(new CylinderGeometry(R+.015,R+.015,T,48,1,true,-w/2,w),M('#ffffff',{map:label(),transparent:true,roughness:.5,clearcoat:0}),T/2);lab.castShadow=false;const bk=lab.clone();bk.rotation.y=Math.PI;P.add(bk)
  const pr=[[0,3.1],[.45,3.08],[.85,2.99],[1.18,2.79],[1.6,2.38],[2.3,1.58],[3.1,.72],[3.65,.14],[3.8,0],[3.72,-.12],[3.4,-.1],[0,0]].map(([r,y])=>[r*.875*(1+.02*Math.sin(y*15)*Math.min(1,r/1.2)),y*.86]).reverse(),pts=[];for(let i=0;i<pr.length-1;i++)for(let u=0;u<6;u++)pts.push(v(pr[i][0]+(pr[i+1][0]-pr[i][0])*u/6,pr[i][1]+(pr[i+1][1]-pr[i][1])*u/6));pts.push(v(0,2.67))
  const L=new LatheGeometry(pts,360),p=L.attributes.position;for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),r=Math.hypot(x,z),t=Math.atan2(z,x),k=Math.min(1,Math.max(0,(r-.6)/1.2)),a=1+k*(.055*Math.abs(Math.sin(t*9+.35*Math.sin(t*2)))**.55+.03*Math.abs(Math.sin(t*17+1))*(.5+.5*Math.sin(t*5+2))+.018*Math.sin(t*2+.6)-.045);p.setXYZ(i,x*a-1*Math.max(0,y/3.1),y,z*a)}L.computeVertexNormals()
  add(L,M('#b9cdbf',{roughness:.82,clearcoat:.06,clearcoatRoughness:.5,envMapIntensity:.7}),T)
  const e=.24,ri=R+.10,ro=R+.85,h=.36,ring=add(new LatheGeometry([...arc(ro-e,h-e,e,0,q),...arc(ri+e,h-e,e,q,2*q),...arc(ri+e,-h+e,e,2*q,3*q),...arc(ro-e,-h+e,e,3*q,4*q),v(ro,h-e)],128),M('#ff4a10',{clearcoat:0,roughness:.55}))
  const sun=new DirectionalLight('#fff4e6',2.6);sun.position.set(-11,30,17);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.radius=7;sun.shadow.bias=-.0006;sun.shadow.normalBias=.04;Object.assign(sun.shadow.camera,{left:-16,right:16,top:22,bottom:-6});s.add(sun)
  const fl=new Mesh(new PlaneGeometry(90,90),new ShadowMaterial({opacity:.32,color:'#0b2b25'}));fl.rotation.x=-q;fl.receiveShadow=true;s.add(fl)
  let yaw=.0,vy=0,goal=.5,cur=.5,raf=0,vis=false,drag=null;const still=matchMedia('(prefers-reduced-motion:reduce)')
  const size=()=>{const w=canvas.clientWidth,h=canvas.clientHeight;if(!w)return;g.setSize(w,h,false);c.aspect=w/h;c.position.set(0,16,w/h<.8?100:84);c.lookAt(0,8.2,0);c.updateProjectionMatrix();kick()}
  const frame=()=>{raf=0;if(still.matches){cur=goal;vy=0}else{cur+=(goal-cur)*.14;if(!drag){yaw+=vy;vy*=.94}}ring.position.y=2.6+10.2*cur;P.rotation.y=yaw;g.render(s,c);if(vis&&(Math.abs(goal-cur)>.0004||Math.abs(vy)>.0004))kick()}
  const kick=()=>{if(!raf)raf=requestAnimationFrame(frame)}
  canvas.addEventListener('pointerdown',e=>{drag=e.clientX;canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(drag==null)return;const q=(e.clientX-drag)*.009;yaw+=q;vy=Math.max(-.05,Math.min(.05,q));drag=e.clientX;kick()});for(const n of['pointerup','pointercancel'])canvas.addEventListener(n,()=>{drag=null;kick()})
  new IntersectionObserver(([e])=>{vis=e.isIntersecting;if(vis)kick()}).observe(canvas);new ResizeObserver(size).observe(canvas);size()
  return{set:l=>{goal=l;kick()},state:()=>({raf,yaw,cur})}}
