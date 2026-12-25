# (a) Today's periodic noise + Hadamard sign pattern, analysed with a sliding window:
# for each hop, the newest clean one-period window in each of the last M segments, M×N solve per bin.
import numpy as np
rng=np.random.default_rng(4); fs=48000; L=65536; C=3; M=4; hop=1024
def ir(rt):
    n=int(0.6*fs); t=np.arange(n)/fs; h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; h[200]+=1; return h
H=[ir(0.5) for _ in range(C)]; Th=len(H[0])
K=L//2+1; k=np.arange(K); f=k*fs/L
X=[]; x=[]
for c in range(C):
    Xc=np.zeros(K,complex); sel=(f>16)&(f<21000)
    Xc[sel]=np.exp(2j*np.pi*rng.random(sel.sum()))/np.sqrt(f[sel]); X.append(Xc); x.append(np.fft.irfft(Xc,L))
Hd=np.array([[(-1)**bin(i&j).count('1') for j in range(4)] for i in range(4)])
rows=[1,2,3]; S=3*M; seg=2*L        # segment = 2 periods (cyclic prefix)
sig=np.array([[Hd[s%M][rows[c]] for s in range(S)] for c in range(C)])
n=S*seg
xs=[np.concatenate([sig[c,s]*np.tile(x[c],2) for s in range(S)]) for c in range(C)]
y0=sum(np.convolve(xs[c],H[c])[:n] for c in range(C))
import sys
def pinkn(nn):
    KK=nn//2+1; ff=np.arange(KK)*fs/nn; Z=np.zeros(KK,complex); s_=(ff>16)&(ff<21000)
    Z[s_]=np.exp(2j*np.pi*rng.random(s_.sum()))/np.sqrt(ff[s_]); z=np.fft.irfft(Z,nn); return z/np.std(z)
NOISE='noise' in sys.argv
y=y0+(pinkn(n)*np.std(y0)*10**(-10/20) if NOISE else 0)
bands=[(40,200),(200,2000),(2000,16000)]; bandE=[]
band=(f>40)&(f<16000); Ht=[np.fft.rfft(h,L) for h in H]
errs=[]; clean_hops=0; total_hops=0
for t in range(M*seg, n-L, hop):                 # current time t (window end)
    total_hops+=1
    cur=t//seg
    # newest clean window in segment s: start in [s*seg+Th, s*seg+L] and end ≤ t
    starts=[]
    for s in range(cur-M+1,cur+1):
        lo=s*seg+Th; hi=min(s*seg+L, t-L)
        if hi<lo: starts=None; break
        starts.append((s,hi))
    if starts is None: continue
    if starts[-1][0]==cur: clean_hops+=1
    A=np.array([[sig[c,s] for c in range(C)] for s,_ in starts])   # M×C sign matrix
    Ys=np.array([np.fft.rfft(y[st:st+L])*np.exp(-2j*np.pi*k*(st%L)/L) for s,st in starts])  # undo circular shift
    sol=np.linalg.lstsq(A,Ys,rcond=None)[0]       # C×K
    be=[]
    for lo,hi in bands:
        sb=(f>=lo)&(f<hi); be.append(max(10*np.log10(np.sum(abs(sol[c,sb]/X[c][sb]-Ht[c][sb])**2)/np.sum(abs(Ht[c][sb])**2)) for c in range(C)))
    bandE.append(be)
    for c in range(C):
        Hc=sol[c,band]/X[c][band]; errs.append(np.max(abs(Hc-Ht[c][band]))/np.sqrt(np.mean(abs(Ht[c][band])**2)))
print(f"(a) max rel error over all hops {20*np.log10(max(errs)):.0f} dB; hops with a new window from the current segment: {clean_hops}/{total_hops} = {100*clean_hops/total_hops:.0f} %")
print(f"    latency: the solve spans the last {M} segments = {M*seg/fs:.1f} s; clean region per segment {(L-Th)/fs:.2f} s of {seg/fs:.2f} s")
be=np.array(bandE); print("    band error (worst channel) 40-200 / 200-2k / 2k-16k Hz: worst "+" / ".join(f"{v:.0f}" for v in be.max(0))+", median "+" / ".join(f"{v:.0f}" for v in np.median(be,0))+(" (room noise 10 dB below the speakers)" if NOISE else ""))
