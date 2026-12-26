import numpy as np
rng=np.random.default_rng(2)
fs=48000; L=65536; C=3; P=12   # periods
def ir(rt,delay,g):
    n=int(0.6*fs); t=np.arange(n)/fs
    h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; h[delay]+=g; return h
H=[ir(0.5,200,1.0), ir(0.5,350,0.8), np.zeros(int(0.6*fs))]
K=L//2+1; k=np.arange(K); f=k*fs/L
x=[]
for c in range(C):
    X=np.zeros(K,complex); sel=(k%C==c)&(f>16)&(f<21000)
    X[sel]=np.exp(2j*np.pi*rng.random(sel.sum()))/np.sqrt(f[sel])   # pink multisine on its own bins
    x.append(np.fft.irfft(X,L))
for ppm in (0,20):
    n=P*L; t=np.arange(n)
    xs=[np.tile(xc,P) for xc in x]
    y=sum(np.convolve(xs[c],H[c])[:n] for c in range(C))
    if ppm:   # mic clock drift: resample y
        tt=t*(1+ppm*1e-6); y=np.interp(tt,t,y)
    Y=np.mean([np.fft.rfft(y[p*L:(p+1)*L]) for p in range(2,P)],0)   # skip first periods (settling)
    ref=np.fft.rfft(H[0],L)
    sel0=(k%C==0)&(f>40)&(f<16000); sel2=(k%C==2)&(f>40)&(f<16000)
    X0=np.fft.rfft(x[0]); H0=Y[sel0]/X0[sel0]
    err=10*np.log10(np.mean(abs(H0-ref[sel0])**2)/np.mean(abs(ref[sel0])**2))
    # crosstalk: energy in ch2's bins (silent) relative to ch0's
    leak=10*np.log10(np.mean(abs(Y[sel2])**2)/np.mean(abs(Y[sel0])**2))
    print(f"drift {ppm} ppm: ch0 error {err:.1f} dB; energy in silent ch2 bins {leak:.1f} dB re ch0")
