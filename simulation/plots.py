import json, os, numpy as np
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
plt.rcParams.update({"font.size":13,"axes.spines.top":False,"axes.spines.right":False})
RED, GRN, BLU, GREY, AMB = "#C8453F", "#1D7A55", "#2F6DB5", "#9AA3A0", "#C08A00"
R = json.load(open("room_results.json")); F = json.load(open("feeder_results.json"))
h = np.arange(1440)/60
def roll(x,w=9): x=np.asarray(x); xp=np.pad(x,w//2,mode="edge"); return np.convolve(xp,np.ones(w)/w,mode="valid")[:len(x)]

# 1. one room, one May day in Delhi
Pb, Tb = R["Delhi"]["24"]["may_day"]["base"]; Pt, Tt = R["Delhi"]["24"]["may_day"]["tg"]
fig, ax = plt.subplots(2,1,figsize=(12,7.2),dpi=200,sharex=True,gridspec_kw={"height_ratios":[1,1.1]})
hs = 17 + np.arange(840)/60; idx = np.arange(840)
a=ax[0]; a.plot(hs,np.array(Tb)[idx],color=RED,lw=2.4,label="24 C all night")
a.plot(hs,np.array(Tt)[idx],color=GRN,lw=2.4,label="ThandaGrid, family likes 24 C")
a.axhline(26,color=GREY,lw=1,ls=":"); a.text(30.9,26.3,"evening peak limit, 26 C",fontsize=10.5,color=GREY,ha="right")
a.axvspan(19,23,color="#FBE9E7",alpha=.6,zorder=0)
a.set_ylabel("Room temperature (C)"); a.legend(frameon=False,loc="upper right",fontsize=11,bbox_to_anchor=(1,1.02)); a.set_ylim(20,36)
a.set_title("One bedroom in Delhi, a May evening and night",loc="left",fontweight="bold")
a=ax[1]; a.plot(hs,roll(np.array(Pb)[idx])/1000,color=RED,lw=2.4); a.plot(hs,roll(np.array(Pt)[idx])/1000,color=GRN,lw=2.4)
a.axvspan(19,23,color="#FBE9E7",alpha=.6,zorder=0); a.text(21,1.6,"grid peak 7 to 11 PM",ha="center",color=RED,fontsize=11)
a.set_ylabel("AC power (kW)"); a.set_ylim(0,1.8)
a.set_xticks(range(17,32,2)); a.set_xticklabels([f"{(x%24)%12 or 12} {'PM' if 12<=x%24<24 else 'AM'}" for x in range(17,32,2)])
fig.tight_layout(); os.makedirs("fig", exist_ok=True); fig.savefig("fig/room_day.png")

# 2. four cities
cities = list(R); x = np.arange(4); w=.36
fig, ax = plt.subplots(1,2,figsize=(13,5),dpi=200)
kb=[R[c]["24"]["base"]["kwh"] for c in cities]; kt=[R[c]["24"]["tg"]["kwh"] for c in cities]
a=ax[0]; a.bar(x-w/2,kb,w,color=RED,label="24 C all night"); a.bar(x+w/2,kt,w,color=GRN,label="ThandaGrid")
for i in range(4): a.text(x[i]+w/2,kt[i]+15,f"-{100*(1-kt[i]/kb[i]):.0f}%",ha="center",color=GRN,fontweight="bold",fontsize=12)
a.set_xticks(x,cities); a.set_ylabel("kWh per AC, April to September"); a.set_ylim(0,1050); a.set_title("Season energy",loc="left",fontweight="bold"); a.legend(frameon=False)
pb=[R[c]["24"]["base"]["peak_kw_may"] for c in cities]; pt=[R[c]["24"]["tg"]["peak_kw_may"] for c in cities]
a=ax[1]; a.bar(x-w/2,pb,w,color=RED); a.bar(x+w/2,pt,w,color=GRN)
for i in range(4): a.text(x[i]+w/2,pt[i]+.01,f"-{100*(1-pt[i]/pb[i]):.0f}%",ha="center",color=GRN,fontweight="bold",fontsize=12)
a.set_xticks(x,cities); a.set_ylabel("Average kW per AC, 7 to 11 PM, May"); a.set_title("Evening peak",loc="left",fontweight="bold")
fig.tight_layout(); fig.savefig("fig/cities.png")

# 3. feeder of 1000 ACs
b,t,tn,hp = (np.array(F[k]) for k in ("base","tg","tg_nostagger","help"))
fig, a = plt.subplots(figsize=(12,5.2),dpi=200)
a.axvspan(19,23,color="#FBE9E7",alpha=.6,zorder=0)
a.plot(hs,roll(b[idx]),color=RED,lw=2.6,label="Baseline, every family on its own setting")
a.plot(hs,roll(tn[idx]),color=AMB,lw=1.8,ls="--",label="ThandaGrid without spreading the 11 PM step")
a.plot(hs,roll(t[idx]),color=GRN,lw=2.6,label="ThandaGrid")
a.plot(hs,roll(hp[idx]),color=BLU,lw=1.8,label="ThandaGrid, every home says yes to a help request")
ib=np.argmax(roll(b)[120:360])+120; it=np.argmax(roll(t)[120:360])+120; ir=np.argmax(roll(tn)[360:420])+360
a.annotate(f"{roll(b)[ib]:.0f} kW",xy=(hs[ib],roll(b)[ib]),xytext=(hs[ib]-2.6,roll(b)[ib]+40),color=RED,fontweight="bold",arrowprops=dict(arrowstyle="-",color=RED))
a.annotate(f"{roll(t)[it]:.0f} kW",xy=(hs[it],roll(t)[it]),xytext=(hs[it]-2.6,roll(t)[it]-330),color=GRN,fontweight="bold",arrowprops=dict(arrowstyle="-",color=GRN))
a.annotate("rebound if all homes\nstep down at 11 PM together",xy=(hs[ir],roll(tn)[ir]),xytext=(hs[ir]+2.4,roll(tn)[ir]+150),color=AMB,fontsize=11,arrowprops=dict(arrowstyle="-",color=AMB))
a.set_xticks(range(17,32,2)); a.set_xticklabels([f"{(x%24)%12 or 12} {'PM' if 12<=x%24<24 else 'AM'}" for x in range(17,32,2)])
a.set_ylabel("Feeder AC load (kW)"); a.set_ylim(0,max(b.max(),tn.max())*1.25); a.legend(frameon=False,loc="upper right",fontsize=11)
a.set_title("1,000 AC homes on one Delhi feeder, a May evening",loc="left",fontweight="bold")
fig.tight_layout(); fig.savefig("fig/feeder.png")
rb=roll(b); rt=roll(t); rn=roll(tn)
stats=dict(base_peak=float(rb[120:360].max()), tg_peak=float(rt[120:360].max()), rebound_nostagger=float(rn[360:420].max()), rebound_stagger=float(rt[360:420].max()))
json.dump(stats, open("feeder_stats.json","w")); print(stats)
