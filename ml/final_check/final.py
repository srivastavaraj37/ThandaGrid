import subprocess,sys,re,glob,numpy as np
import os
for w,pats in dict(middle=['e_middle?.txt','q_middle_*.txt'],easy=['q_easy_*.txt'],picky=['q_picky_*.txt']).items():
    with open(f'z_{w}.txt','w') as f:
        for p in pats:
            for g in sorted(glob.glob(p)): f.write(open(g).read())
