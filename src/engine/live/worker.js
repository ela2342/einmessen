// Live-analysis worker (module worker, architecture §13.1/§13.2). Browser only; created by live/client.js.
// Messages: { op: 'start', fs, port } | { op: 'stop' } | { op: 'startProgramme', fs, channels, ownOutput, port } |
// { op: 'stopProgramme' } | { op: 'subscribe', id, opts } | { op: 'update', id, opts } | { op: 'resetAveraging', id } | { op: 'unsubscribe', id } |
// { op: 'reset', layer } | { op: 'setMicCal', micCal } | { op: 'captureAmbient', reply, seconds } | { op: 'cancelAmbient' }.
// Posts { id, event } (typed arrays transferred), { reply, result } or { error }.
import { LiveCore, PROGRAMME_LAYERS } from './live.js';
import { ProgrammeCore } from './programme.js';
import { transferablesOf } from '../rpc-core.js';

let core = null, port = null, prog = null, pport = null, micCal = null, input = null;
const subs = new Map();
const isProg = (o) => PROGRAMME_LAYERS.includes(o.layer);
const emit = (id, ev) => self.postMessage({ id, event: ev }, [...transferablesOf(ev)]);
self.onmessage = ({ data: m }) => {
  try {
    if (m.op === 'start') {
      port?.close?.();
      core = new LiveCore({ fs: m.fs, emit, ambientAgeOffsetMs: m.ambientAgeOffsetMs ?? 0 });
      for (const [id, o] of subs) if (!isProg(o)) core.subscribe(id, o);
      core.setMicCal(micCal, input); core.link(prog);
      port = m.port;
      port.onmessage = ({ data }) => { if (data?.type === 'chunk') core.push(data.frame, data.data); };
      port.start?.();
    } else if (m.op === 'stop') { port?.close?.(); port = null; core = null; }
    else if (m.op === 'startProgramme') {
      pport?.close?.();
      prog = new ProgrammeCore({ fs: m.fs, channels: m.channels, ownOutput: m.ownOutput, sharedWithMic: !!m.sharedWithMic, emit });
      for (const [id, o] of subs) if (isProg(o)) prog.subscribe(id, o);
      core?.link(prog);
      pport = m.port;
      pport.onmessage = ({ data }) => { if (data?.type === 'chunk') prog.push(data.frame, data.channels ?? [data.data]); };
      pport.start?.();
    } else if (m.op === 'stopProgramme') { pport?.close?.(); pport = null; prog = null; core?.link(null); }
    else if (m.op === 'subscribe') { subs.set(m.id, m.opts); if (isProg(m.opts)) prog?.subscribe(m.id, m.opts); else core?.subscribe(m.id, m.opts); }
    else if (m.op === 'update') { if (subs.has(m.id)) subs.set(m.id, { ...subs.get(m.id), ...m.opts }); core?.update(m.id, m.opts); }
    else if (m.op === 'resetAveraging') core?.resetAveraging(m.id);
    else if (m.op === 'unsubscribe') { subs.delete(m.id); core?.unsubscribe(m.id); prog?.unsubscribe(m.id); }
    else if (m.op === 'reset') { core?.reset(m.layer); if (!m.layer || PROGRAMME_LAYERS.includes(m.layer)) prog?.reset(); }
    else if (m.op === 'setMicCal') { micCal = m.micCal; input = m.input ?? null; core?.setMicCal(m.micCal, input); }
    else if (m.op === 'captureAmbient') {
      if (!core) { self.postMessage({ reply: m.reply, result: null, error: { code: 'not-open', message: 'no mic stream' } }); return; }
      core.captureAmbient(m.seconds).then((result) => self.postMessage({ reply: m.reply, result }, [...transferablesOf(result)]));
    } else if (m.op === 'cancelAmbient') {
      core?.cancelAmbient();                                           // the pending captureAmbient reply carries { cancelled: true }
    }
  } catch (e) { self.postMessage({ id: m.id ?? null, error: { code: e.code ?? 'internal', message: e.message } }); }
};
