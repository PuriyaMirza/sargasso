"""Gulf floor diagnostic (2026-11-30): why the Gulf index stays above zero.

Run from pipeline/: uv run python ../docs/validation/gulf-diagnostic.py
Prints: (1) above vs below each pixel's median, (2) share by distance from
land, Oct-Dec 2025, (3) calendar-month means, (4)-(5) candidate fixes vs USF
2025. Writes gulf-octdec-2025.png. Uses the plain median for "before"
numbers: if run after the wobble filter, sections 1-3 still describe the
median-based index because this script computes its own background.
"""
import json, warnings
from pathlib import Path
import numpy as np
from PIL import Image
from sargasso_pipeline import encode, regions, monthly
D=Path(__file__).resolve().parents[2]/'public'/'data'; OUT=Path(__file__).parent
idx=json.load(open(D/'monthly.json')); present=[m for m in idx['months'] if not m.get('missing')]
lat,lon,area=monthly.png_grid(present[0]['bounds'],present[0]['width'],present[0]['height'])
keys=[m['month'] for m in present]
stack=np.stack([encode.decode(encode.load_png(D/'monthly'/f'{k}.png'))[::-1] for k in keys]).astype(np.float32)
with warnings.catch_warnings():
    warnings.simplefilter('ignore'); base=np.nanmedian(stack,axis=0)
masks=regions.region_masks(lat,lon); G=masks['gulf']; C=masks['caribbean']
land=~np.isfinite(base)
# distance to land in pixels (~6.7 km) by repeated dilation
dist=np.full(land.shape,99,np.int16); cur=land.copy(); dist[land]=0
for d in range(1,41):
    n=cur.copy()
    n[1:]|=cur[:-1]; n[:-1]|=cur[1:]; n[:,1:]|=cur[:,:-1]; n[:,:-1]|=cur[:,1:]
    dist[n&~cur]=d; cur=n
def stats(k,mask):
    a=stack[keys.index(k)]; v=mask&np.isfinite(a)&np.isfinite(base); x=(a-base)[v]; w=area[v]
    pos=(np.maximum(x,0)*w).sum()/w.sum()*1e4; neg=(np.maximum(-x,0)*w).sum()/w.sum()*1e4; signed=(x*w).sum()/w.sum()*1e4
    return pos,neg,signed,v
print("1) Above vs below usual (Gulf), index units")
print("month   above  below  net")
for k in ['2025-01','2025-03','2025-07','2025-08','2025-10','2025-11','2025-12']:
    p,n,s,_=stats(k,G); print(k,f"{p:6.2f} {n:6.2f} {s:6.2f}")
print("   Caribbean for comparison:")
for k in ['2025-07','2025-11']:
    p,n,s,_=stats(k,C); print(k,f"{p:6.2f} {n:6.2f} {s:6.2f}")
print("\n2) Share of Gulf 'above usual' by distance from land, Oct-Dec 2025 mean")
bins=[(1,2,'<=13 km'),(3,8,'20-55 km'),(9,99,'>60 km')]
tot={b[2]:[0,0] for b in bins}
for k in ['2025-10','2025-11','2025-12']:
    a=stack[keys.index(k)]; v=G&np.isfinite(a)&np.isfinite(base); e=np.maximum(a-base,0)*area
    for lo,hi,name in bins:
        m=v&(dist>=lo)&(dist<=hi); tot[name][0]+=e[m].sum(); tot[name][1]+=area[m].sum()
allE=sum(t[0] for t in tot.values()); allA=sum(t[1] for t in tot.values())
for name,(e,a) in tot.items(): print(f"  {name:9s} area {a/allA*100:5.1f}%  contribution {e/allE*100:5.1f}%  index there {e/a*1e4:5.2f}")
print("\n3) Gulf index by calendar month, mean over all months (all water / >60 km offshore)")
off=G&(dist>=9)
for mo in range(1,13):
    ks=[k for k in keys if int(k[5:])==mo]; al=[];of=[]
    for k in ks:
        al.append(stats(k,G)[0]); of.append(stats(k,off)[0])
    print(f"  {mo:2d}  {np.mean(al):5.2f}  {np.mean(of):5.2f}")
# quantization: code step in index units
print("\nPNG step in index units:", round((0.006/254)*1e4,3))
# map of Oct-Dec 2025 excess in Gulf box
r0,r1=np.where(G.any(1))[0][[0,-1]]; c0,c1=np.where(G.any(0))[0][[0,-1]]
e=np.nanmean([np.maximum(stack[keys.index(k)]-base,0) for k in ['2025-10','2025-11','2025-12']],axis=0)
sub=e[r0:r1+1,c0:c1+1][::-1]; v=np.clip(np.nan_to_num(sub)/np.nanpercentile(e[G],99),0,1)
rgb=np.zeros(sub.shape+(3,),np.uint8); rgb[...,0]=v*255; rgb[...,1]=v*200; rgb[...,2]=46
rgb[~np.isfinite(sub)]=(60,60,55)
Image.fromarray(rgb).resize((sub.shape[1]*3,sub.shape[0]*3),Image.NEAREST).save(OUT/'gulf-octdec-2025.png')

print("\n4) Trying fixes against USF 2025 (rank correlation; Oct->Nov direction; Gulf Oct-Dec level)")
usf={'gulf':[0.05,0.05,0.05,0.2,0.4,1.1,2.5,1.9,0.6,0.01,0.005,0.005],
     'caribbean':[0.15,0.6,1.2,5.9,8.9,10.7,17.5,12.5,4.5,0.83,0.19,0.45],
     'cwa':[3.5,1.9,6.5,19,24,22,18,6.0,1.7,0.36,0.67,4.1]}
dev=stack-base
with warnings.catch_warnings():
    warnings.simplefilter('ignore'); sigma=1.4826*np.nanmedian(np.abs(dev),axis=0)
def rank(v):
    v=np.asarray(v); o=v.argsort(); r=np.empty(len(v)); r[o]=np.arange(len(v))
    for x in np.unique(v): r[v==x]=r[v==x].mean()
    return r
def sp(a,b): a,b=rank(a),rank(b); return np.corrcoef(a,b)[0,1]
k25=[f'2025-{m:02d}' for m in range(1,13)]
def index(k,mask,buffer=0,ksig=0):
    a=stack[keys.index(k)]; v=mask&np.isfinite(a)&np.isfinite(base)&(dist>buffer)
    e=np.maximum(a-base-ksig*sigma,0)[v]; w=area[v]; return (e*w).sum()/w.sum()*1e4
for name,buf,ks in [('current',0,0),('coast buffer 20 km',3,0),('noise cut 2 sigma',0,2),('both',3,2)]:
    row=[]
    for r in ['gulf','caribbean','cwa']:
        vals=[index(k,masks[r],buf,ks) for k in k25]
        row.append(f"{r} {sp(usf[r],vals):.2f} {'down' if vals[10]<vals[9] else 'UP'}")
    g=[index(k,G,buf,ks) for k in k25]
    print(f"  {name:20s} | "+" | ".join(row)+f" | Gulf Oct-Dec {np.mean(g[9:]):.2f} vs Jul {g[6]:.2f}")
print("\n5) Gulf 2025 month by month: USF / current / both")
for i,k in enumerate(k25):
    print(f"  {k}  {usf['gulf'][i]:5.2f}  {index(k,G):5.2f}  {index(k,G,3,2):5.2f}")
