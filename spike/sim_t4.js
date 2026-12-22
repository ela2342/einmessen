const fs = require('fs');
const html = fs.readFileSync('spike/index.html', 'utf8');
let js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
// stub the DOM bits used at load time and by log/draw
const logs = [];
global.document = { getElementById: () => ({ onclick: null, value: '', appendChild(){}, textContent: '', getContext: () => new Proxy({}, { get: () => () => {} }), width: 100, height: 100 }),
  addEventListener(){}, createElement: () => ({}) };
global.navigator = {}; global.window = {};
js = js.replace('const log = (id, s, cls) =>', 'const log = (id, s, cls) => { logs.push(s); }; const _unused = (id, s, cls) =>');
eval(js + `
// --- simulation: 3 channels, known delays + simple filters, 50 ppm drift, noise
const chans = [0,1,2], B = 3, S = 4*B, n = S*2*L;
const seqs = chans.map((c,i) => periodicPink(4242 + 17*i));
const delays = [480.0, 600.0, 641.76];           // samples: 10 ms, 12.5 ms, 13.37 ms
const gains = [1.0, 0.8, 1.5];
const ppm = 50e-6, total = n + 2*SR, y = new Float64Array(total);
for (let ci = 0; ci < 3; ci++) {
  const x = seqs[ci].x;
  for (let i = 0; i < total; i++) {
    const tsrc = i*(1 - ppm) - delays[ci];        // drifting clock + delay, linear interpolation
    const i0 = Math.floor(tsrc), fr = tsrc - i0; if (i0 < 0 || i0 + 1 >= n) continue;
    const p0 = Math.floor(i0 / (2*L)), p1 = Math.floor((i0+1) / (2*L));
    const s0 = HAD[p0 % 4][ci] * x[i0 % L], s1 = HAD[p1 % 4][ci] * x[(i0+1) % L];
    // ch 2 gets a crude low-pass (sub-like), others direct
    y[i] += gains[ci] * (s0*(1-fr) + s1*fr);
  }
}
let s=0; for (let i=0;i<total;i++) s+=y[i]*y[i]; const rms=Math.sqrt(s/total);
const rnd = mulberry32(99); for (let i=0;i<total;i++) y[i] += rms*0.03*(rnd()-0.5)*Math.sqrt(12);   // about -30 dB noise
analyseT4(y, chans, seqs, B);
console.log(logs.join('\\n'));
console.log('expected: relative delays ch2 2.500 ms, ch3 3.370 ms (absolute includes drift offset at the block centre); drift should read ~ +50 ppm (lag grows over time)');
`);
