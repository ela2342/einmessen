// Engine worker entry (module worker). Browser only: never imported by index.js; created by client.js.
import { createEngineCore } from './rpc-core.js';

const core = createEngineCore();
self.onmessage = ({ data }) => {
  // capture requests carry a MessagePort (from the capture worklet) in the transfer list
  if (data?.op === 'capture' && data.args && !data.args.port) data.args.port = data.ports?.[0];
  core.handle(data, (msg, transfer = []) => self.postMessage(msg, transfer));
};
