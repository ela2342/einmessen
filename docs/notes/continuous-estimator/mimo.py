import numpy as np
rng=np.random.default_rng(1)
fs=48000; N=65536; hop=N//2; C=3
def ir(rt,delay,g):
    n=int(0.6*fs); t=np.arange(n)/fs
    h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; h[delay]+=g; return h
H=[ir(0.5,200,1.0), ir(0.5,350,0.8), np.zeros(int(0.6*fs))]   # third output silent: crosstalk floor
def pink(n):
    w=rng.standard_normal(n); W=np.fft.rfft(w); f=np.fft.rfftfreq(n,1/fs); f[0]=f[1]; W/=np.sqrt(f); return np.fft.irfft(W,n)
import sys
NOISE=float(sys.argv[1])
for T in (10,30,60):
    n=T*fs
    x=[pink(n) for _ in range(C)]
    y=sum(np.convolve(x[c],H[c])[:n] for c in range(C))
    y+=rng.standard_normal(n)*np.std(y)*10**(-NOISE/20)   # room noise 30 dB below signal
    w=np.hanning(N); K=N//2+1
    Gxx=np.zeros((K,C,C),complex); Gyx=np.zeros((K,C),complex)
    for s in range(0,n-N,hop):
        X=np.stack([np.fft.rfft(w*xc[s:s+N]) for xc in x],1); Y=np.fft.rfft(w*y[s:s+N])
        Gxx+=X[:,:,None]*X[:,None,:].conj(); Gyx+=Y[:,None]*X.conj()
    Hest=np.einsum('kc,kcd->kd',Gyx,np.linalg.inv(Gxx))
    f=np.fft.rfftfreq(N,1/fs); band=(f>40)&(f<16000)
    for c in range(2):
        Ht=np.fft.rfft(H[c],N)
        err=10*np.log10(np.mean(abs(Hest[band,c]-Ht[band])**2)/np.mean(abs(Ht[band])**2))
        print(f"T={T}s ch{c}: error {err:.1f} dB re signal")
    leak=10*np.log10(np.mean(abs(Hest[band,2])**2)/np.mean(abs(np.fft.rfft(H[0],N)[band])**2))
    print(f"T={T}s silent ch2 reads {leak:.1f} dB re ch0 (crosstalk+noise floor)")
