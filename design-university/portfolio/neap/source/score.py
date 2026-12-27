import numpy as np,glob,soundfile as sf
from scipy.signal import butter,sosfilt,resample_poly
from PIL import Image
SR=48000;B=.625;L=int(21.2*SR);rng=np.random.default_rng(3);mix=np.zeros((L,2));mus=np.zeros((L,2))
f=lambda n:440*2**((n-69)/12)
def filt(x,lo=None,hi=None):
  if lo:x=sosfilt(butter(2,lo,'hp',fs=SR,output='sos'),x,axis=0)
  if hi:x=sosfilt(butter(2,hi,'lp',fs=SR,output='sos'),x,axis=0)
  return x
def put(bus,x,t,g=1,pan=0):
  i=int(t*SR);n=min(len(x),L-i)
  if n<=0 or i<0:return
  if x.ndim==1:x=np.stack([x*np.cos((pan+1)*np.pi/4),x*np.sin((pan+1)*np.pi/4)],1)*1.2
  bus[i:i+n]+=x[:n]*g
def reed(n,d,swoop=1.0,br=1):  # a squeezebox: two reeds a few cents apart, bellows swell, a slide into pitch
  t=np.arange(int((d+.12)*SR))/SR;pit=f(n)*2**(-swoop*np.exp(-t*26)/12);vib=1+.0035*np.sin(2*np.pi*5.4*t)*np.clip(t*3-.6,0,1);x=0
  for c in(-7,6):
    ph=2*np.pi*np.cumsum(pit*vib*2**(c/1200))/SR
    x=x+sum(np.sin(ph*k)*(1/k**.85)*(1 if k%2 else .55)*np.exp(-k*f(n)/9000) for k in range(1,16) if f(n)*k<14000)
  e=np.clip(t/.028,0,1)*np.clip((d+.1-t)/.1,0,1)*(.8+.2*np.sin(np.pi*np.clip(t/d,0,1)));return filt(x*e*.13*br,180)
def bass(n,d=.5):  # upright, plucked
  t=np.arange(int(1.1*SR))/SR;x=sum(np.sin(2*np.pi*f(n)*k*t)*np.exp(-t*(3.2+k*1.7))/k**1.05 for k in range(1,9));x+=.25*filt(rng.normal(size=len(t)),700,3000)*np.exp(-t*110);return x*np.clip((d+.1-t)/.1,0,1)*.42
def drum(f0=56,d=.34):t=np.arange(int(d*SR))/SR;return np.sin(2*np.pi*(f0*t+34*(1-np.exp(-t*38))/38*2.2))*np.exp(-t*11)+.12*rng.normal(size=len(t))*np.exp(-t*190)
def clap():t=np.arange(int(.2*SR))/SR;n=filt(rng.normal(size=len(t)),900,6500);return n*(np.exp(-t*30)+sum(np.exp(-np.abs(t-q)*900) for q in(0,.011,.021)))*.4
def surf(d,peak,lo=500,hi=8000):t=np.arange(int(d*SR))/SR;e=np.where(t<peak,(t/peak)**2.2,np.exp(-(t-peak)*5/(d-peak)));return np.stack([filt(rng.normal(size=len(t)),lo,hi) for _ in(0,1)],1)*e[:,None]*.2
# D dorian. i - IV - i - VII, then i - IV - V - i
bars=[('Dm',38,[62,65,69]),('Dm',38,[62,65,69]),('G',43,[62,67,71]),('C',36,[60,64,67]),('Dm',38,[62,65,69]),('G',43,[62,67,71]),('Am',45,[60,64,69]),('Dm',38,[62,65,69])]
for i,(n,b,ch) in enumerate(bars):
  T=i*4*B;full=i>=2
  for j,(s,o) in enumerate(((0,0),(1.5,7),(2,12),(3.5,7)) if full else ((0,0),(2.5,7))):put(mus,bass(b+o,.55 if full else .9),T+s*B,.95)
  if full:
    for s in(0,2,2.75):put(mus,drum(),T+s*B,.82 if s!=2.75 else .5)
    for s in(1,3):put(mus,clap(),T+s*B,.62,.12)
    for s in np.arange(0,4,.5):put(mus,surf(.26,.05,3500,13000),T+(s+(.06 if s%1 else 0))*B,.95 if s%1 else .5)   # the sea is the hi-hat
    for s in(.5,1.5,2.5,3.5):  # chord stabs off the beat, as a squeezebox plays them
      for k,c in enumerate(ch):put(mus,reed(c,.17,.3,.55),T+s*B,.8,(-.45,0,.45)[k])
  elif i==1:
    for s in(0,2,3,3.5):put(mus,drum(50),T+s*B,.42+.1*s/3)
hook=[(8,69,.5),(8.5,74,.75),(9.5,72,.5),(10,74,1),(11,67,.75),(12,67,.5),(12.5,72,.75),(13.5,71,.5),(14,67,.5),(14.5,69,1.3),(16,69,.5),(16.5,74,.75),(17.5,76,.5),(18,77,.9),(19,74,.8),(20,74,.5),(20.5,79,.75),(21.5,77,.5),(22,76,.5),(22.5,74,1.2),(24,72,.5),(24.5,76,.5),(25,81,1.1),(26.5,79,.5),(27,76,.9),(28,74,1),(29,77,.5),(29.5,76,.5),(30,72,.5),(30.5,73,1.3)]
for b,n,d in hook:
  x=reed(n,d*B*.93,1.6);put(mus,x,b*B,1.15,-.08)
  for k,g in((1,.24),(2,.1)):put(mus,x,(b+.75*k)*B,g,(.6,-.6)[k-1])
for n in(50,57,62,65,69,74):put(mus,reed(n,.75,.6,.8),20,.75,(n%5-2)/4)
put(mus,bass(26,1.1),20,1.1);put(mus,drum(48,.6),20,1)
for n in(50,57):  # opening drone
  put(mus,reed(n,4.6,.2,.5)*np.clip(np.arange(int(4.72*SR))/SR/2.2,0,1),.2,.5,(n-53)/12)
# the picture's own sounds, each peak on its frame
def lib(name,pk,g=.5,pan=0,rate=1,cut=None):
  x,sr=sf.read(glob.glob(f'../w/sfx/**/*{name}.wav',recursive=True)[0],always_2d=True);x=x[:,:2] if x.shape[1]>1 else np.repeat(x,2,1)
  if sr!=SR:x=resample_poly(x,SR,sr)
  if rate!=1:i=np.arange(0,len(x)-1,rate);x=x[i.astype(int)]
  e=np.abs(x).max(1);e=np.convolve(e,np.ones(240)/240,'same');p=e.argmax()/SR;x=x/np.abs(x).max()
  if cut:x=x[:int(cut*SR)]*np.clip((cut-np.arange(int(cut*SR))[:len(x)]/SR)/.1,0,1)[:,None]
  st=pk-p
  if st<0:x=x[int(-st*SR):];st=0
  put(mix,x,st,g,pan)
lib('Bubble Single_01',.05,.35);lib('Woodblock_01',.70,.5,-.4);lib('Woodblock_02',1.32,.5,-.2)
put(mix,surf(3.6,2.6,250,6000),2.2,1.5);lib('Liquid_01',4.7,.5)
lib('Slide Appear_01',5.02,.3);lib('Dial Turn_02',7.5,.34);lib('Woodblock_01',8.2,.4,-.4);lib('Woodblock_02',8.82,.4,-.3)
lib('PopUp Wobbly_01',10.68,.55);lib('Bubble Triple_01',11.12,.3,.2);lib('Soft Click_02',11.46,.45)
lib('Wave_01',12.5,.42);put(mix,surf(.7,.1,600,9000),13.12,.9,);put(mix,surf(.7,.1,600,9000),13.75,.9);put(mix,surf(.7,.1,600,9000),14.37,.8);lib('Woodblock_01',13.2,.4)
put(mix,surf(3.2,2.4,250,6500),15.1,1.5);lib('Liquid Impact_01',17.5,.62);lib('Sub Impact_01',17.5,.4);lib('Sub Impact_02',20.0,.35)
# room: a short bright plate from decaying noise
n=int(1.1*SR);ir=np.stack([filt(rng.normal(size=n),300,7500) for _ in(0,1)],1)*np.exp(-np.arange(n)/SR*5.5)[:,None];ir/=np.sqrt((ir**2).sum(0))
fft=lambda x:np.fft.rfft(x,2*L,axis=0);wet=np.fft.irfft(fft(filt(mus,220))*fft(ir),2*L,axis=0)[:L]
x=mus*.5+wet*.10+mix*.62;x=np.tanh(x*1.25/np.percentile(np.abs(x),99.7)*.8);end=np.arange(L)/SR;x*=np.clip((21.1-end)/.7,0,1)[:,None];x*=.9/np.abs(x).max()
sf.write('score.wav',x,SR)
m=x.mean(1);S=np.abs(np.fft.rfft(m))**2;q=np.fft.rfftfreq(len(m),1/SR)
print({k:round(10*np.log10(S[(q>=a)&(q<b)].sum()/S.sum()),1) for k,a,b in(('20-120',20,120),('120-500',120,500),('500-2k',500,2000),('2-6k',2000,6000),('6-16k',6000,16000))})
print('rms/0.5s',[round(20*np.log10(np.sqrt((m[int(i*.5*SR):int((i*.5+.5)*SR)]**2).mean())+1e-6)) for i in range(42)])
