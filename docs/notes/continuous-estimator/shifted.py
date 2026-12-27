# (c) One periodic pink sequence x (period L); output k plays x[n − k·Δ]. The mic sum is L-periodic; any L-long window
# (sliding, 1024 hop) deconvolved against X gives all N impulse responses side by side, output k in slot [kΔ, kΔ+Δ).
# Compared in the same sim with (a) today's Hadamard sign pattern (M=4, L=65536, 2-period segments) and
# (b) non-repeating noise + exact least squares (10 s window, 32768 taps per output).
# Modes: sep (separation vs Δ and RT, all three methods), noise, dist (where harmonic distortion lands),
#        drift1 / drift2 (drift: write the mic signal, the engine resampler corrects it in node, then analyse).
import numpy as np, sys, os
fs=48000; N=3; MODE=sys.argv[1]; OUT=os.environ.get('AE_OUT','/tmp/ae_calc/shift')
bands=[(40,200),(200,2000),(2000,16000)]
def Tref(f):  # reference band of every estimate: 2nd-order Butterworth high-pass 20 Hz, 4th-order low-pass 20 kHz (short, causal)
    s=1j*f/20; hp=s*s/(s*s+np.sqrt(2)*s+1); s=1j*f/20000; lp=1/((s*s+0.7654*s+1)*(s*s+1.8478*s+1)); return hp*lp
def shape(f):  # stimulus: pink with the same band edges (magnitude)
    g=np.zeros_like(f); s=f>0; g[s]=1/np.sqrt(f[s]); return g*abs(Tref(f))
def periodic_pink(L,rng):
    K=L//2+1; f=np.arange(K)*fs/L; X=shape(f)*np.exp(2j*np.pi*rng.random(K)); X[0]=0; X[-1]=X[-1].real
    x=np.fft.irfft(X,L); s=np.std(x); return x/s, X/s
def long_pink(n,rng):
    x,_=periodic_pink(1<<int(np.ceil(np.log2(n))),rng); return x[:n]
def make_irs(rt,rng,length_s=None):
    n=int((length_s or 3*rt)*fs); t=np.arange(n)/fs; out=[]
    for k in range(N):
        h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; d=200+137*k; h[:d]=0; h[d]+=1; out.append(h)
    return out
def conv(x,h):
    n=len(x)+len(h)-1; F=1<<int(np.ceil(np.log2(n))); return np.fft.irfft(np.fft.rfft(x,F)*np.fft.rfft(h,F),F)[:len(x)]
Fe=1<<18; fe=np.arange(Fe//2+1)*fs/Fe
TFe=Tref(fe)
def spec(h,bl=True): return np.fft.rfft(h,Fe)*(1 if bl else TFe)
def rel_db(E,R):  # per band: energy of E relative to energy of R
    return [10*np.log10(np.sum(abs(E[(fe>=lo)&(fe<hi)])**2)/np.sum(abs(R[(fe>=lo)&(fe<hi)])**2)+1e-30) for lo,hi in bands]
fmt=lambda e:" / ".join(f"{v:5.0f}" for v in e)
def deconv_window(w,X,start,L):  # one L-long window starting at sample `start` of an L-periodic signal
    W=np.fft.rfft(w); reg=1e-9*np.max(abs(X))**2; T=Tref(np.arange(L//2+1)*fs/L)
    return np.roll(np.fft.irfft(W*np.conj(X)/(abs(X)**2+reg)*T,L),start%L)
# ---------- (c)
def c_play(x,D,n):  # played signals, output k = x[n − kΔ] (periodic), n samples
    reps=n//len(x)+2; xt=np.tile(x,reps); return [np.roll(xt,k*D)[:n] for k in range(N)]
def c_est(y,X,L,D,start,nwin=1):
    acc=np.zeros(L)
    for i in range(nwin): acc+=deconv_window(y[start+i*L:start+(i+1)*L],X,start+i*L,L)
    hc=acc/nwin; return [hc[k*D:(k+1)*D] for k in range(N)]
# ---------- (a)
HD=np.array([[(-1)**bin(i&j).count('1') for j in range(4)] for i in range(4)]); ROWS=[1,2,3]; MA=4
def a_play(xs,La,S):
    return [np.concatenate([HD[s%MA][ROWS[c]]*np.tile(xs[c],2) for s in range(S)]) for c in range(N)]
def a_est(y,Xs,La,s0):  # segments s0..s0+3, window = the second period of each segment
    seg=2*La; A=np.array([[HD[s%MA][ROWS[c]] for c in range(N)] for s in range(s0,s0+MA)])
    Ys=np.array([np.fft.rfft(y[s*seg+La:s*seg+2*La]) for s in range(s0,s0+MA)])
    sol=np.linalg.lstsq(A,Ys,rcond=None)[0]; reg=1e-9*np.max(abs(Xs[0]))**2; T=Tref(np.arange(La//2+1)*fs/La)
    return [np.fft.irfft(sol[c]*np.conj(Xs[c])/(abs(Xs[c])**2+reg)*T,La) for c in range(N)]
# ---------- (b)
def b_est(y,xs,n0,T,Th=32768,iters=60):
    n=int(T*fs); xw=[v[n0-Th+1:n0+n] for v in xs]; yw=y[n0:n0+n]; Nf=1<<int(np.ceil(np.log2(n+Th)))
    Xs=np.array([np.fft.rfft(v,Nf) for v in xw])
    A=lambda h: np.fft.irfft(np.sum(Xs*np.fft.rfft(h,Nf,axis=1),axis=0),Nf)[Th-1:Th-1+n]
    def AH(r):
        rp=np.zeros(Nf); rp[Th-1:Th-1+n]=r; return np.fft.irfft(np.conj(Xs)*np.fft.rfft(rp),Nf,axis=1)[:,:Th]
    Np=2*Th; b=Nf//Np; R=np.einsum('ik,jk->kij',np.conj(Xs[:,:-1]),Xs[:,:-1]).reshape(Np//2,b,N,N).mean(1)
    R=np.concatenate([R,R[-1:]]); Pinv=np.linalg.inv(R+1e-2*np.mean(np.trace(R,axis1=1,axis2=2).real)*np.eye(N))
    P=lambda g: np.fft.irfft(np.einsum('kij,jk->ik',Pinv,np.fft.rfft(g,Np,axis=1)),Np,axis=1)[:,:Th]
    h=np.zeros((N,Th)); r=AH(yw); z=P(r); p=z.copy(); rz=np.sum(r*z)
    for _ in range(iters):
        q=AH(A(p)); a=rz/np.sum(p*q); h+=a*p; r-=a*q; z=P(r); rzn=np.sum(r*z); p=z+(rzn/rz)*p; rz=rzn
    return [np.fft.irfft(np.fft.rfft(v,Fe)*TFe,Fe) for v in h]   # same reference band as (a)/(c)
# ---------- analysis helper: own error (only speaker k playing) and crosstalk (only j playing, read in slot k)
def report(name,est_from_single,H):
    Ht=[spec(h,False) for h in H]; own=[]; xt=[]
    for j in range(N):
        e=est_from_single(j)
        own.append(rel_db(spec(e[j])-Ht[j],Ht[j]))
        for k in range(N):
            if k!=j: xt.append(rel_db(spec(e[k]),Ht[k]))
    print(f"   {name:34s} own error {fmt(np.max(own,0))}   crosstalk {fmt(np.max(xt,0))}")
rng=np.random.default_rng(11)
if MODE=='sep':
    print("separation, no room noise. dB relative to the speaker's own response; bands 40-200 / 200-2k / 2k-16k Hz;")
    print("own error = its estimate vs its true full response (tail cut included); crosstalk = another speaker's sound in its estimate (worst pair)")
    for rt in (0.5,0.8):
        H=make_irs(rt,rng); Hn=len(H[0]); print(f"-- RT {rt} s (responses {Hn/fs:.1f} s long)")
        for L,D in ((65536,int(0.3*fs)),(65536,65536//3),(131072,int(0.6*fs)),(131072,131072//3),(262144,int(1.2*fs)),(262144,262144//3)):
            x,X=periodic_pink(L,rng); n=Hn+3*L; xs=c_play(x,D,n); start=Hn+L//2+333
            def single(j): y=conv(xs[j],H[j]); return c_est(y,X,L,D,start)
            report(f"(c) L={L} ({L/fs:.2f} s) Δ={D/fs:.2f} s",single,H)
        La=65536; xa=[periodic_pink(La,rng) for _ in range(N)]; S=MA+2+Hn//(2*La)+1
        xsa=a_play([v[0] for v in xa],La,S); s0=S-MA
        def single_a(j): y=conv(xsa[j],H[j]); return a_est(y,[v[1] for v in xa],La,s0)
        report("(a) Hadamard M=4, L=65536",single_a,H)
        T=10.0; nb=Hn+int(T*fs)+32768; xb=[long_pink(nb,rng) for _ in range(N)]
        def single_b(j): y=conv(xb[j],H[j]); return b_est(y,xb,Hn,T)
        report("(b) exact LS, T=10 s, 32768 taps",single_b,H)
if MODE=='noise':
    rt=0.5; H=make_irs(rt,rng); Hn=len(H[0]); Ht=[spec(h,False) for h in H]
    print(f"room noise 10 dB below the speakers, about 10 s of listening, RT {rt} s: worst speaker's error")
    for L in (65536,131072,262144):
        D=L//3; x,X=periodic_pink(L,rng); nwin=max(1,int(10*fs)//L); n=Hn+(nwin+1)*L; xs=c_play(x,D,n)
        y0=sum(conv(xs[k],H[k]) for k in range(N)); y=y0+long_pink(n,rng)*np.std(y0[Hn:])*10**(-0.5)
        e=c_est(y,X,L,D,Hn,nwin); print(f"   (c) L={L}, {nwin} windows: {fmt(np.max([rel_db(spec(e[k])-Ht[k],Ht[k]) for k in range(N)],0))};"
              f" one window (1 update): {fmt(np.max([rel_db(spec(v)-Ht[k],Ht[k]) for k,v in enumerate(c_est(y,X,L,D,Hn,1))],0))}")
if MODE=='dist':
    # speaker 0 distorts: f(x) = x + a2·x² + a3·x³ on its played signal (x at RMS 1); only the distortion part is fed to
    # the mic, so we see where those products land: in speaker 0's own estimate or in the others'.
    rt=0.5; H=make_irs(rt,rng); Hn=len(H[0]); Ht=[spec(h,False) for h in H]; a2=a3=0.01
    def land(name,est):
        for part,fn in (("2nd order",lambda v:a2*v**2),("3rd order",lambda v:a3*v**3)):
            e=est(fn); print(f"   {name:24s} {part}: in its own estimate {fmt(rel_db(spec(e[0]),Ht[0]))}   in the others' {fmt(np.max([rel_db(spec(e[k]),Ht[k]) for k in (1,2)],0))}")
    L=131072; D=L//3; x,X=periodic_pink(L,rng); n=Hn+3*L; xs=c_play(x,D,n)
    land("(c) L=131072",lambda fn: c_est(conv(fn(xs[0]),H[0]),X,L,D,Hn+L//2))
    La=65536; xa=[periodic_pink(La,rng) for _ in range(N)]; S=MA+2+Hn//(2*La)+1; xsa=a_play([v[0] for v in xa],La,S)
    land("(a) Hadamard M=4",lambda fn: a_est(conv(fn(xsa[0]),H[0]),[v[1] for v in xa],La,S-MA))
    T=10.0; nb=Hn+int(T*fs)+32768; xb=[long_pink(nb,rng) for _ in range(N)]
    land("(b) exact LS, T=10 s",lambda fn: b_est(conv(fn(xb[0]),H[0]),xb,Hn,T))
    print(f"   (reference: the 2nd and 3rd harmonics themselves are about {20*np.log10(a2/np.sqrt(2)*np.sqrt(2)):.0f} dB and {20*np.log10(a3*np.sqrt(15)/1):.0f} dB re the signal for Gaussian noise)")
if MODE in ('drift1','drift2'):
    rt=0.5; L=131072; D=L//3; rng=np.random.default_rng(5); H=make_irs(rt,rng); Hn=len(H[0]); x,X=periodic_pink(L,rng)
    n=Hn+5*L; xs=c_play(x,D,n); y=sum(conv(xs[k],H[k]) for k in range(N)); Ht=[spec(h,False) for h in H]
    if MODE=='drift1':
        # the mic has its own clock: mic[j] = y(j/(1+ε)). Reference resampler: Kaiser sinc, half-width 256, β 14.
        hw=256; beta=14.0
        for ppm in (20,100):
            e=ppm*1e-6; m=len(y)-2*hw; out=np.zeros(m)
            for c0 in range(0,m,8192):
                j=np.arange(c0,min(m,c0+8192)); t=j/(1+e); i0=np.floor(t).astype(int); fr=t-i0
                off=np.arange(-hw+1,hw+1); idx=i0[:,None]+off[None,:]; xx=fr[:,None]-off[None,:]
                k=np.sinc(xx)*np.i0(beta*np.sqrt(np.clip(1-(xx/hw)**2,0,None)))/np.i0(beta)
                ok=(idx>=0)&(idx<len(y)); out[j-c0+c0]=np.sum(np.where(ok,y[np.clip(idx,0,len(y)-1)],0)*k,axis=1)
            out.astype('<f8').tofile(f"{OUT}/mic_{ppm}.f64")
            # drift read from the recording itself: slot-0 peak lag in two windows 2 periods apart (parabolic sub-sample)
            def lag(st):
                h=c_est(out,X,L,D,st)[0]; i=int(np.argmax(abs(h))); a,b,c=h[i-1],h[i],h[i+1]; return i+0.5*(a-c)/(a-2*b+c)
            est=(lag(Hn+L//4+2*L)-lag(Hn+L//4))/(2*L); np.array([est],'<f8').tofile(f"{OUT}/eps_{ppm}.f64")
        np.array([Hn],'<i8').tofile(f"{OUT}/meta.i64")
    else:
        print(f"drift (mic on its own clock), (c) L={L}, Δ={D/fs:.2f} s, RT {rt} s, no room noise: worst speaker's error, bands as above")
        start=Hn+L+777
        e=c_est(y,X,L,D,start); print(f"   no drift (reference)              {fmt(np.max([rel_db(spec(e[k])-Ht[k],Ht[k]) for k in range(N)],0))}")
        for ppm in (20,100):
            mic=np.fromfile(f"{OUT}/mic_{ppm}.f64",'<f8'); cor=np.fromfile(f"{OUT}/cor_{ppm}.f64",'<f8')
            est=np.fromfile(f"{OUT}/eps_{ppm}.f64",'<f8')[0]; cest=np.fromfile(f"{OUT}/core_{ppm}.f64",'<f8')
            tau=ppm*1e-6*(start+L/2); ph=np.exp(2j*np.pi*fe*tau/fs)
            rows=[("uncorrected",c_est(mic,X,L,D,start),1),("uncorrected, delay re-aligned",c_est(mic,X,L,D,start),ph),
                  ("engine resampler, ε known",c_est(cor,X,L,D,start),1),(f"engine resampler, ε read {est*1e6:.2f} ppm",c_est(cest,X,L,D,start),1),
                  (f"  same, constant residual delay re-aligned",c_est(cest,X,L,D,start),np.exp(2j*np.pi*fe*(ppm*1e-6-est)*(start+L/2)/fs))]
            for lab,e,p in rows:
                print(f"   {ppm:3d} ppm {lab:36s} {fmt(np.max([rel_db(spec(e[k])*p-Ht[k],Ht[k]) for k in range(N)],0))}")
