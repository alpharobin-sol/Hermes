import bpy,math,sys,random
from mathutils import Vector
a=sys.argv;shot=a[1];out=a[2];W,H,SPP=int(a[3]),int(a[4]),int(a[5]);lvl=float(a[6]) if len(a)>6 else .55
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene;s.render.engine='CYCLES';c=s.cycles;c.samples=SPP;c.use_denoising=True;c.max_bounces=8;c.sample_clamp_indirect=6
s.render.resolution_x,s.render.resolution_y=W,H;s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast'
def lin(h):
  v=[int(h[i:i+2],16)/255 for i in(1,3,5)];return[*[x/12.92 if x<=.04045 else((x+.055)/1.055)**2.4 for x in v],1]
def mat(n,col,rough=.5,coat=0,bump=0,scale=200,sss=0,metal=0,rn=0):
  m=bpy.data.materials.new(n);m.use_nodes=True;N=m.node_tree.nodes;L=m.node_tree.links;b=N['Principled BSDF'];b.inputs['Base Color'].default_value=lin(col);b.inputs['Roughness'].default_value=rough;b.inputs['Coat Weight'].default_value=coat;b.inputs['Coat Roughness'].default_value=.06;b.inputs['Metallic'].default_value=metal
  if sss:b.inputs['Subsurface Weight'].default_value=sss;b.inputs['Subsurface Radius'].default_value=(.004,.003,.002)
  if bump or rn:
    t=N.new('ShaderNodeTexNoise');t.inputs['Scale'].default_value=scale;t.inputs['Detail'].default_value=6;co=N.new('ShaderNodeTexCoord');L.new(co.outputs['Object'],t.inputs['Vector'])
    if bump:q=N.new('ShaderNodeBump');q.inputs['Strength'].default_value=bump;q.inputs['Distance'].default_value=.0006;L.new(t.outputs['Fac'],q.inputs['Height']);L.new(q.outputs['Normal'],b.inputs['Normal'])
    if rn:r=N.new('ShaderNodeMapRange');r.inputs['From Min'].default_value=.4;r.inputs['From Max'].default_value=.62;r.inputs['To Min'].default_value=rough-rn;r.inputs['To Max'].default_value=rough+rn;L.new(t.outputs['Fac'],r.inputs['Value']);L.new(r.outputs['Result'],b.inputs['Roughness'])
  return m
def mesh(n,v,f,m,smooth=True,bev=0):
  me=bpy.data.meshes.new(n);me.from_pydata(v,[],f);me.update();o=bpy.data.objects.new(n,me);s.collection.objects.link(o);me.materials.append(m)
  for p in me.polygons:p.use_smooth=smooth
  if bev:b=o.modifiers.new('b','BEVEL');b.width=bev;b.segments=4;b.limit_method='ANGLE'
  return o
def lathe(n,prof,m,seg=160,rf=None,z0=0):
  v=[];f=[];P=len(prof)
  for i in range(seg):
    t=2*math.pi*i/seg
    for(r,z) in prof:
      k=rf(t,r,z) if rf else 1;v.append((r*k*math.cos(t),r*k*math.sin(t),z+z0))
  for i in range(seg):
    for j in range(P-1):A=i*P+j;B=((i+1)%seg)*P+j;f.append((A,B,B+1,A+1))
  return mesh(n,v,f,m)
foam=mat('ceramic','#e9ede2',.42,.35,.12,90);ink=mat('glaze','#0f2f29',.22,1,.10,60);orange=mat('rubber','#ff4a10',.5,0,.18,900,.06);dark=mat('mark','#0f2420',.4,.3)
# post: 24mm radius, 150mm tall, foot with a soft lip
R=.024;TOP=.150
def rnd(r0,z0,r1,z1,rad,n=7,conv=1):return[]
prof=[(0,0),(.041,0)]+[(.041+.003*math.sin(t),.003-.003*math.cos(t)) for t in[i*math.pi/12 for i in range(1,7)]]+[(.044,.009)]+[(.041+.003*math.cos(t),.009+.003*math.sin(t)) for t in[i*math.pi/12 for i in range(1,7)]]+[(R+.004,.012)]+[(R+.004-.004*math.sin(t),.016-.004*math.cos(t)) for t in[i*math.pi/12 for i in range(1,7)]]+[(R,.05),(R,.1),(R,TOP)]
lathe('post',prof,foam)
# tide staff marks: painted blocks, alternating, 10mm steps, facing the camera
def patch(z0,z1,t0,t1):
  v=[];f=[];n=10;r=R+.00012
  for i in range(n+1):
    t=t0+(t1-t0)*i/n
    for z in(z0,z1):v.append((r*math.cos(t),r*math.sin(t),z))
  for i in range(n):f.append((2*i,2*i+2,2*i+3,2*i+1))
  mesh('m',v,f,dark)
base=-math.pi/2
for k in range(12):
  z=.022+k*.01;w=.62 if k%4==0 else .34
  if k%2==0:patch(z,z+.01,base-.62+0,base-.62+w)
  patch(z+.0045,z+.0055,base+.1,base+(.5 if k%4==0 else .3))
# limpet cap: ribbed, peak off centre
pr=[(.0,.031),(.0045,.0308),(.0085,.0299),(.0118,.0279),(.0160,.0238),(.0230,.0158),(.0310,.0072),(.0365,.0014),(.0380,0),(.0372,-.0012),(.0340,-.0010),(0,.0)]
import bisect
fine=[]
for i in range(len(pr)-1):
  for u in range(6):fine.append((pr[i][0]+(pr[i+1][0]-pr[i][0])*u/6,pr[i][1]+(pr[i+1][1]-pr[i][1])*u/6))
fine.append(pr[-1])
def ribs(t,r,z):
  g=min(1,max(0,(r-.006)/.012));q=abs(math.sin(t*9+.35*math.sin(t*2)))**.55;q2=abs(math.sin(t*17+1))
  return 1+g*(.075*q+.02*q2-.05)
cap=lathe('limpet',fine,ink,seg=540,rf=ribs,z0=TOP)
for v in cap.data.vertices:v.co.x-= .0075*max(0,(v.co.z-TOP)/.031)
# the ring, which is the sea
rz=.026+(.128-.026)*lvl;rr=[];ri,ro,hh,q=R+.0011,R+.0098,.0042,.0026
for cx,cz,a0 in((ro-q,hh-q,0),(ri+q,hh-q,1),(ri+q,-hh+q,2),(ro-q,-hh+q,3)):
  for i in range(7):t=(a0+i/6)*math.pi/2;rr.append((cx+q*math.cos(t),cz+q*math.sin(t)))
rr.append(rr[0]);RING=lathe('ring',rr,orange,z0=rz)
def area(loc,to,size,power,col=(1,1,1),sy=None):
  l=bpy.data.lights.new('a','AREA');l.energy=power;l.size=size;l.color=col
  if sy:l.shape='RECTANGLE';l.size_y=sy
  o=bpy.data.objects.new('a',l);s.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler();return o
def sun(d,pw,ang,col):
  l=bpy.data.lights.new('s','SUN');l.energy=pw;l.angle=math.radians(ang);l.color=col;o=bpy.data.objects.new('s',l);s.collection.objects.link(o);o.rotation_euler=Vector(d).to_track_quat('-Z','Y').to_euler();return o
def cam(loc,to,mm,f,focus=None,roll=0):
  k=bpy.data.cameras.new('c');k.lens=mm;k.sensor_width=36;k.clip_start=.005;k.dof.use_dof=True;k.dof.aperture_fstop=f;k.dof.focus_distance=(Vector(focus or to)-Vector(loc)).length;o=bpy.data.objects.new('c',k);s.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler();s.camera=o
def world(col,st):
  w=bpy.data.worlds.new('w');s.world=w;w.use_nodes=True;b=w.node_tree.nodes['Background'];b.inputs[0].default_value=lin(col);b.inputs[1].default_value=st
def sweep(col,rough=.6,rn=0,dist=.5,bump=0,sc=40):
  v=[];f=[];pts=[(-1.2,0)]+[(dist,0)]+[(dist+.3*math.sin(t),.3-.3*math.cos(t)) for t in[i*math.pi/24 for i in range(1,13)]]+[(dist+.3,2)]
  for(y,z) in pts:v+=[(-2,y,z),(2,y,z)]
  for i in range(len(pts)-1):f.append((2*i,2*i+1,2*i+3,2*i+2))
  return mesh('sweep',v,f,mat('bg',col,rough,0,bump,sc,rn=rn))
def box(x0,x1,y0,y1,z0,z1,m,bev=0,sm=False):
  v=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)];return mesh('b',v,[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)],m,sm,bev)
if shot=='studio':   # key: 40cm softbox high left. rim: strip behind right. 85mm f/8
  sweep('#a9cfc0',.55);world('#b9d8cc',.10);area((-.55,-.45,.62),(0,0,.09),.32,11,(1,.95,.88));area((.5,.35,.35),(0,0,.1),.06,5,(.85,1,.96),.5);area((.8,-.7,.2),(0,0,.1),.6,1.6)
  cam((0,-1.05,.19),(0,0,.093),85,8)
if shot in('ad1','ad2','ad3'): # one set, three hours: the light climbs with the water
  bg,sw,kz,ky,kp,kc={'ad1':('#eeb48c','#f3c3a2',.20,-.35,9,(1,.80,.60)),'ad2':('#a9cfc0','#b9d8cc',.48,-.45,11,(1,.94,.86)),'ad3':('#ff5a1f','#f3c3a2',.80,-.30,15,(1,.97,.92))}[shot]
  sweep(bg,.55);world(sw,.10);area((-.62,ky,kz),(0,0,.08),.16,kp,kc);area((.5,.35,.35),(0,0,.1),.06,5,(.85,1,.96),.5);area((.8,-.7,.2),(0,0,.1),.6,1.4)
  cam((0,-1.05,.20),(0,0,.121),85,8)
if shot=='ledge':
  world('#a9cfc0',.28);g=mat('slate','#1f3a34',.3,.2,.5,30,rn=.12);box(-1.5,1.5,-.8,.22,-.05,0,g,.006);box(-3,3,.62,.7,-1,3,mat('wall','#c9d8cd',.9))
  SUN=sun((.80,.42,-.30),8.5,.6,(1,.66,.40));area((-.2,-.9,.6),(0,0,.1),.8,1.3,(.8,.95,1))
  b=mat('bar','#0f2420',.6)
  for y in(-.95,-.62,-.24):box(-.92,-.90,y-.018,y+.018,0,1.2,b)
  box(-.92,-.90,-1.4,.6,.545,.57,b)
  random.seed(5);dr=mat('w','#ffffff',.0);q=dr.node_tree.nodes['Principled BSDF'].inputs;q['Transmission Weight'].default_value=1;q['IOR'].default_value=1.33
  for i in range(150):
    x,y=random.uniform(-.2,.22),random.uniform(-.34,.12)
    if x*x+y*y<.0027:continue
    r=random.choice([.0008,.0012,.0016,.0024,.0036]);bpy.ops.mesh.primitive_uv_sphere_add(radius=r,location=(x,y,0),segments=20,ring_count=10);o=bpy.context.object;o.scale=(random.uniform(.8,1.4),random.uniform(.8,1.2),.5);o.data.materials.append(dr);[setattr(p,'use_smooth',True) for p in o.data.polygons]
  cam((.10,-.60,.13),(-.05,0,.083),58,4,(0,-.02,.1))
if shot=='macro':    # 100mm f/2.8, focus on the ring's front edge
  sweep('#ff5a1f',.6,dist=.35);world('#f3c3a2',.12);area((-.4,-.25,.45),(0,0,.12),.18,5.5,(1,.96,.9));area((.35,.2,.25),(0,0,.12),.05,2.6,(.8,1,.95),.4)
  cam((.115,-.33,.235),(.004,0,.128),100,16,(.012,-R-.009,rz))
if len(a)>7:  # animation: a[7]=start a[8]=end a[9]=step a[10]=total
  import json;s.render.image_settings.file_format='JPEG';s.render.image_settings.quality=95;s.render.use_persistent_data=True
  P=json.load(open('tide6.json'))['predictions'];V=[float(p['v']) for p in P]
  st,en,sp,tot=map(int,a[7:11]);f0,t0=s.camera.location.copy(),lvl
  import os
  for f in range(st,en,sp):
    if os.path.exists(f'{out}/{f:04d}.jpg'):continue
    u=f/(tot-1);e=u*u*(3-2*u)
    if shot=='ledge':
      h=74+e*59;k=int(h);v=V[k]+(V[min(k+1,len(V)-1)]-V[k])*(h-k);L=(v+.3)/2.3
      az=math.radians(8+e*62);el=math.radians(9+e*23);d=Vector((math.cos(az)*math.cos(el),math.sin(az)*math.cos(el),-math.sin(el)));SUN.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
      SUN.data.color=(1,.52+.4*e,.26+.56*e);SUN.data.energy=6+4*e;s.camera.location=f0+Vector((-.012*u,.05*u,0))
    else:
      L=.60+.36*e;q=min(1,max(0,(u-.12)/.5));q=q*q*(3-2*q);s.camera.location=f0+Vector((-.03*u,0,-.012*u))
      zz=.026+.102*L;tg=Vector((.004,-.03,.166)).lerp(Vector((.01,-R-.009,zz)),q);s.camera.data.dof.focus_distance=(tg-s.camera.location).length;s.camera.data.dof.aperture_fstop=4
    RING.location.z=(.026+.102*L)-rz
    s.render.filepath=f'{out}/{f:04d}.jpg';bpy.ops.render.render(write_still=True)
  sys.exit()
s.render.filepath=out;s.render.image_settings.file_format='PNG';bpy.ops.render.render(write_still=True)
