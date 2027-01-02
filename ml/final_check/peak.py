# the feeder of simulation/feeder.py with the evening settings the puck's own code chose (e_middle*.txt)
import numpy as np, sys, glob
import feeder as F
from concurrent.futures import ProcessPoolExecutor
rows=np.array([list(map(int,l.split())) for f in sorted(glob.glob(sys.argv[1] if len(sys.argv)>1 else 'e_middle?.txt')) for l in open(f)])
r=np.random.default_rng(int(__import__("os").environ.get("SD","5"))); own=F.base_sp; night=np.zeros((F.N,7),int)
for c in np.unique(own):
    pool=rows[rows[:,0]==c]
    if not len(pool): pool=rows[np.abs(rows[:,0]-c)==np.abs(rows[:,0]-c).min()]
    i=own==c; night[i]=pool[r.integers(len(pool),size=i.sum())]
ED=[19,22,23,25,26,28]
old=F.setting
def setting(mode,hk,stagger=True):
    if mode in('base','tg','help','tg_nostagger'): return old('tg' if mode=='tg_nostagger' else mode,hk,stagger)
    t=hk+24 if hk<12 else hk; s=own.astype(float)
    for k,e in enumerate(ED): s=np.where(t>=e+F.slot,night[:,k+1],s)
    if mode=='brainhelp':
        o=own.astype(float); h=np.where(o>=27,o,np.minimum(o+3,27)); s=np.where((t>=18.5)&(t<24+F.slot),np.maximum(s,h),s)
    return s
F.setting=setting
def one(m): return F.run(m)
if __name__=='__main__':
    M=['base','tg','help','brain','brainhelp']
    with ProcessPoolExecutor(3) as ex: R=dict(zip(M,ex.map(one,M)))
    pk=lambda a:float(F.roll(a)[120:360].max()); anyp=lambda a:float(F.roll(a).max()); b=pk(R['base']); kw=R['base'].sum()
    print('mean own',own.mean(),'mean evening settings',night[:,1:].mean(0).round(2))
    for m in M: a=R[m]; print(f"{m:10s} peak 7-11 PM {pk(a):.0f} kW ({100*(1-pk(a)/b):.1f}% lower) | highest of the whole night {anyp(a):.0f} ({100*(1-anyp(a)/anyp(R['base'])):.1f}%) | 7-11 PM energy {100*(1-a[120:360].sum()/R['base'][120:360].sum()):.1f}% | night energy {100*(1-a.sum()/kw):.1f}% less")
