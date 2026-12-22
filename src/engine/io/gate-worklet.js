// Output gate on the audio thread (architecture §3.1, AD A-1): dead-man switch independent of the main thread.
// Loaded with audioWorklet.addModule(); browser only (registerProcessor at top level). Messages on node.port:
// { type: 'arm' } | { type: 'heartbeat' } | { type: 'stop', reason } | { type: 'disarm' }. Posts { type: 'tripped' | 'armed' | 'disarmed' }.
import { GateCore } from './gate-core.js';
import { GATE_PROCESSOR_NAME } from './gate-constants.js';

class GateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new GateCore(sampleRate);
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'arm') this.core.arm(currentTime);
      else if (data?.type === 'heartbeat') this.core.heartbeat(currentTime);
      else if (data?.type === 'stop') this.core.stop(data.reason ?? 'stop');
      else if (data?.type === 'disarm') this.core.disarm();
    };
  }
  process(inputs, outputs) {
    this.core.process(inputs[0] ?? [], outputs[0], currentTime);
    for (const e of this.core.takeEvents()) this.port.postMessage({ ...e, atS: currentTime });
    return true;
  }
}
registerProcessor(GATE_PROCESSOR_NAME, GateProcessor);
