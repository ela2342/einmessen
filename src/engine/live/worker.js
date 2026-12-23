// Live-analysis worker (module worker, architecture §13.1). Browser only; created by live/client.js.
// Messages: { op: 'start', fs, port } | { op: 'stop' } | { op: 'subscribe', id, opts } | { op: 'unsubscribe', id } |
// { op: 'update', id, opts } | { op: 'reset', layer } | { op: 'setMicCal', micCal }. Posts { id, event } (typed arrays transferred) or { error }.
import { LiveCore } from './live.js';
import { transferablesOf } from '../rpc-core.js';

let core = null, port = null;
const subs = new Map();
const emit = (id, ev) => self.postMessage({ id, event: ev }, [...transferablesOf(ev)]);
self.onmessage = ({ data: m }) => {
  try {
    if (m.op === 'start') {
      port?.close?.();
      core = new LiveCore({ fs: m.fs, emit });
      for (const [id, o] of subs) core.subscribe(id, o);
      port = m.port;
      port.onmessage = ({ data }) => { if (data?.type === 'chunk') core.push(data.frame, data.data); };
      port.start?.();
    } else if (m.op === 'stop') { port?.close?.(); port = null; core = null; }
    else if (m.op === 'subscribe') { subs.set(m.id, m.opts); core?.subscribe(m.id, m.opts); }
    else if (m.op === 'update') { if (subs.has(m.id)) subs.set(m.id, { ...subs.get(m.id), ...m.opts }); core?.update(m.id, m.opts); }
    else if (m.op === 'unsubscribe') { subs.delete(m.id); core?.unsubscribe(m.id); }
    else if (m.op === 'reset') core?.reset(m.layer);
    else if (m.op === 'setMicCal') core?.setMicCal(m.micCal);
  } catch (e) { self.postMessage({ id: m.id ?? null, error: { code: e.code ?? 'internal', message: e.message } }); }
};
