// App singletons, set once at boot (app.js): the store, its hook, and the services. Views import from here.
import { createStore, initialState } from './state/store.js';
import { makeUseStore } from './state/hooks.js';

export const store = createStore(initialState());
export const useStore = makeUseStore(store);
export const services = {};   // filled by app.js: session, audio, …

let toastSeq = 0;
/** Confirmation toast (ux-spec §6.2: never for errors), 4 s. */
export function toast(text) {
  const id = ++toastSeq;
  store.set((s) => ({ ...s, ui: { ...s.ui, toasts: [...s.ui.toasts, { id, text }] } }));
  setTimeout(() => store.set((s) => ({ ...s, ui: { ...s.ui, toasts: s.ui.toasts.filter((t) => t.id !== id) } })), 4000);
}

export function setUi(patch) { store.set((s) => ({ ...s, ui: { ...s.ui, ...patch } })); }

/** Guidance setting (ux-spec §3.6): only adds text, never changes behaviour. Stored per browser. */
export function setLearning(on) {
  setUi({ learning: !!on, guidanceAsked: true });
  if (services.db) services.db.setSetting('guidance', on ? 'learning' : 'pro');
}

/** Trigger a browser download of a Blob. */
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
