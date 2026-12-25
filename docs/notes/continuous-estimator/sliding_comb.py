# Sliding-window comb estimator: exactness per hop, and IR time-aliasing per output vs period length.
import numpy as np
rng=np.random.default_rng(3); fs=48000; C=3
def ir(rt):
    n=int(1.2*fs); t=np.arange(n)/fs
    h=rng.standard_normal(n)*np.exp(-6.91*t/rt)*0.05; h[200]+=1.0; return h
def comb(L,c,phase_seed):
    K=L//2+1; k=np.arange(K); f=k*fs/L; X=np.zeros(K,complex)
    sel=(k%C==c)&(f>16)&(f<21000); r=np.random.default_rng(phase_seed)
    X[sel]=np.exp(2j*np.pi*r.random(sel.sum()))/np.sqrt(f[sel]); return np.fft.irfft(X,L),X
for L in (65536,131072):
    for rt in (0.5,0.8):
        H=[ir(rt) for _ in range(C)]
        xs=[comb(L,c,10+c) for c in range(C)]
        P=6; n=P*L
        y=sum(np.convolve(np.tile(xs[c][0],P),H[c])[:n] for c in range(C))
        K=L//2+1; k=np.arange(K); f=k*fs/L; band=(f>40)&(f<16000)
        errs=[]
        for s in range(2*L, 2*L+40*1024, 1024):        # sliding windows, hop 1024 (≈ 21 ms)
            Y=np.fft.rfft(y[s:s+L])
            for c in range(C):
                sel=(k%C==c)&band
                Xs=xs[c][1][sel]*np.exp(2j*np.pi*k[sel]*s/L)   # known circular shift → linear phase
                Hs=Y[sel]/Xs; Ht=np.fft.rfft(H[c],L)[sel]      # true H at those bins (exact sampling)
                # compare with H's DFT of the IR folded to period L (what a periodic excitation measures)
                hp=np.zeros(L); 
                for j in range(0,len(H[c]),L): seg=H[c][j:j+L]; hp[:len(seg)]+=seg
                Ht=np.fft.rfft(hp)[sel]
                errs.append(np.max(abs(Hs-Ht))/np.sqrt(np.mean(abs(Ht)**2)))
        # time aliasing of each output's IR: its bins are spaced C·fs/L → IR period L/C samples
        per=L//C; e_tail=np.mean([np.sum(h[per:]**2)/np.sum(h**2) for h in H])
        print(f"L={L} ({L/fs:.2f} s) RT={rt}s: sliding max rel error {20*np.log10(max(errs)+1e-300):.0f} dB; per-output IR period {per/fs:.2f} s, energy aliased {10*np.log10(e_tail):.1f} dB")
