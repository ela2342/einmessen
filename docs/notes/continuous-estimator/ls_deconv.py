# (b) The owner's version: every output plays its own non-repeating full-band pink noise, all at once.
# Separation by least squares against the KNOWN played signals x_c:
#   B1 "frame LS": per frequency bin, solve Y_f = sum_c X_c,f H_c over frames f (rectangular frames, length F).
#   B2 "exact LS": solve y[n] = sum_c sum_m h_c[m] x_c[n-m] for the taps h_c (Th taps each) over a window of T s,
#                  by preconditioned conjugate gradients (overlap-save FFTs; per-bin C×C preconditioner).
import numpy as np, sys, time
ITERS=int(sys.argv[1]) if len(sys.argv)>1 else 60
EPS=float(sys.argv[2]) if len(sys.argv)>2 else 1e-2
MODE=sys.argv[3] if len(sys.argv)>3 else 'all'
rng=np.random.default_rng(7); fs=48000; C=3; Th=32768
def ir(rt):
    n=int(0.6*fs); t=np.arange(n)/fs; h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; h[200+rng.integers(400)]+=1; return h
H=[ir(0.5) for _ in range(C)]
Tmax=20.0; N=int(Tmax*fs)+Th
def pink(n, lo=16, hi=21000):
    K=n//2+1; f=np.arange(K)*fs/n; X=np.zeros(K,complex); s=(f>lo)&(f<hi)
    X[s]=np.exp(2j*np.pi*rng.random(s.sum()))/np.sqrt(f[s]); x=np.fft.irfft(X,n); return x/np.std(x)
x=[pink(N) for _ in range(C)]
y0=sum(np.convolve(x[c],H[c])[:N] for c in range(C))
noise=pink(N)*np.std(y0)*10**(-10/20)          # room noise: pink, 10 dB below the speakers' total at the mic
Fe=1<<16; fe=np.arange(Fe//2+1)*fs/Fe; Ht=[np.fft.rfft(h,Fe) for h in H]
bands=[(40,200),(200,2000),(2000,16000)]
def err(Hest):  # relative error per band, dB, worst channel
    out=[]
    for lo,hi in bands:
        s=(fe>=lo)&(fe<hi)
        out.append(max(10*np.log10(np.sum(abs(Hest[c][s]-Ht[c][s])**2)/np.sum(abs(Ht[c][s])**2)) for c in range(C)))
    return out
def exact_ls(y,T,iters=40,precond=True,log=False,end=None,h0=None):
    n=int(T*fs); n0=Th if end is None else end-n; xs=[xc[n0-Th+1:n0+n] for xc in x]; yw=y[n0:n0+n]
    Nf=1<<int(np.ceil(np.log2(n+Th))); Xs=np.array([np.fft.rfft(v,Nf) for v in xs])
    def A(h):  # h: C×Th -> residual-space n
        Y=np.sum(Xs*np.fft.rfft(h,Nf,axis=1),axis=0); return np.fft.irfft(Y,Nf)[Th-1:Th-1+n]
    def AH(r):
        rp=np.zeros(Nf); rp[Th-1:Th-1+n]=r; R=np.fft.rfft(rp)
        return np.fft.irfft(np.conj(Xs)*R,Nf,axis=1)[:,:Th]
    # preconditioner: the C×C cross-power per bin, smoothed to the taps' resolution (grid 2·Th), inverted
    Np=2*Th; b=Nf//Np; Rxx=np.einsum('ik,jk->kij',np.conj(Xs[:,:-1]),Xs[:,:-1]).reshape(Np//2,b,C,C).mean(1)
    Rxx=np.concatenate([Rxx,Rxx[-1:]]); eps=EPS*np.mean(np.trace(Rxx,axis1=1,axis2=2).real)
    Pinv=np.linalg.inv(Rxx+eps*np.eye(C))
    def P(g):
        G=np.fft.rfft(g,Np,axis=1); return np.fft.irfft(np.einsum('kij,jk->ik',Pinv,G),Np,axis=1)[:,:Th]
    if not precond: P=lambda g:g
    h=np.zeros((C,Th)) if h0 is None else h0.copy(); r=AH(yw-A(h)); z=P(r); p=z.copy(); rz=np.sum(r*z); hist=[]
    for it in range(iters):
        q=AH(A(p)); a=rz/np.sum(p*q); h+=a*p; r-=a*q; z=P(r); rzn=np.sum(r*z); p=z+(rzn/rz)*p; rz=rzn
        if log: hist.append(err([np.fft.rfft(h[c],Fe) for c in range(C)]))
    return h,hist
def frame_ls(y,T,F=65536):
    n=int(T*fs); n0=Th; hop=F//2; K=F//2+1
    Rxx=np.zeros((K,C,C),complex); Rxy=np.zeros((K,C),complex); nf=0
    for s in range(n0,n0+n-F+1,hop):
        X=np.array([np.fft.rfft(xc[s:s+F]) for xc in x]); Y=np.fft.rfft(y[s:s+F])
        Rxx+=np.einsum('ik,jk->kij',np.conj(X),X); Rxy+=(np.conj(X)*Y).T; nf+=1
    if nf<C: return None,nf
    eps=1e-9*np.mean(np.trace(Rxx,axis1=1,axis2=2).real)
    Hf=np.linalg.solve(Rxx+eps*np.eye(C),Rxy[...,None])[...,0].T   # C×K on grid F
    hf=np.fft.irfft(Hf,F,axis=1)[:,:Th]
    return [np.fft.rfft(hf[c],Fe) for c in range(C)],nf
ITERS=int(sys.argv[1]) if len(sys.argv)>1 else 60
EPS=float(sys.argv[2]) if len(sys.argv)>2 else 1e-2
MODE=sys.argv[3] if len(sys.argv)>3 else 'all'
fmt=lambda e:" / ".join(f"{v:5.0f}" for v in e)
print("relative error of each speaker's estimate (worst of 3), dB, bands 40-200 / 200-2k / 2k-16k Hz")
if MODE=='conv':
    for T in (5.0,10.0,20.0):
        _,hist=exact_ls(y0,T,iters=ITERS,precond=True,log=True)
        _,hist0=exact_ls(y0,T,iters=ITERS,precond=False,log=True)
        print(f"convergence, exact LS, T={T:.0f} s, no room noise, after k iterations (preconditioned | plain CG):")
        for k in sorted(set([5,10,20,40,80,120,160,ITERS])):
            if k<=ITERS: print(f"   k={k:3d}: {fmt(hist[k-1])}   |   {fmt(hist0[k-1])}")
    sys.exit()
if MODE=='slide':
    # continuous: a 10 s window slides by 0.1 s; each hop warm-starts from the previous taps, K iterations
    y=y0+noise; T=10.0; hopS=4800
    for K in (1,2,4):
        end=Th+int(T*fs); h,_=exact_ls(y,T,iters=60,end=end); errs=[]; t0=time.time(); nh=0
        while end+hopS<=N:
            end+=hopS; h,_=exact_ls(y,T,iters=K,end=end,h0=h); nh+=1
            errs.append(err([np.fft.rfft(h[c],Fe) for c in range(C)]))
        e=np.array(errs); print(f"slide T=10 s, hop 0.1 s, {K} iteration(s)/hop, room noise: worst over {nh} hops {fmt(e.max(0))}, median {fmt(np.median(e,0))}  ({(time.time()-t0)/nh*1000:.0f} ms/hop numpy)")
    sys.exit()
if MODE=='fdaf':
    # cheap continuous alternative: multichannel partitioned-block frequency-domain adaptive filter (as in echo
    # cancellers; here the "far-end" signals are the known played noises). B=1024 hop, P=Th/B partitions per output.
    B=1024; P=Th//B; Kb=B+1
    for label,y in (("no room noise",y0),("room noise 10 dB below",y0+noise)):
      for mu in (0.5,0.2,0.05):
        W=np.zeros((P,C,Kb),complex); Xd=np.zeros((P,C,Kb),complex); pw=np.ones(Kb)*1e-3; out=[]
        for b0 in range(B, N-B, B):
            Xn=np.array([np.fft.rfft(x[c][b0-B:b0+B]) for c in range(C)]); Xd=np.roll(Xd,1,axis=0); Xd[0]=Xn
            yh=np.fft.irfft(np.einsum('pck,pck->k',W,Xd),2*B)[B:]; e=y[b0:b0+B]-yh
            E=np.fft.rfft(np.concatenate([np.zeros(B),e])); pw=0.9*pw+0.1*np.sum(abs(Xn)**2,0)
            G=np.conj(Xd)*(E/(pw*C*P/4+1e-9))
            g=np.fft.irfft(G,2*B,axis=2); g[...,B:]=0; W+=mu*np.fft.rfft(g,axis=2)
            t=(b0+B)/fs
            if abs(t*2-round(t*2))<B/fs and round(t*2)%2==0 and t>0.9:
                hh=np.fft.irfft(W,2*B,axis=2)[...,:B].transpose(1,0,2).reshape(C,Th)
                out.append((round(t),err([np.fft.rfft(hh[c],Fe) for c in range(C)])))
        print(f"FDAF {label}, mu={mu}: "+"  ".join(f"{t}s:{fmt(e)}" for t,e in out if t in (2,5,10,20)))
    sys.exit()
for label,y in (("no room noise",y0),("room noise 10 dB below the speakers",y0+noise)):
    print(f"-- {label}")
    for T in (2,3,5,10,20):
        t0=time.time(); h,_=exact_ls(y,T,iters=ITERS); dt=time.time()-t0
        e2=err([np.fft.rfft(h[c],Fe) for c in range(C)])
        Hf,nf=frame_ls(y,T)
        e1=fmt(err(Hf)) if Hf is not None else "   (fewer frames than speakers)"
        print(f"   T={T:4.0f} s  exact LS {fmt(e2)}   frame LS (F=65536, {nf} frames) {e1}")
