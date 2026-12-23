// Preact binding for the app store: useStore(selector) re-renders only when the selected value changes (Object.is).
import { useEffect, useReducer, useRef } from 'preact/hooks';

export function makeUseStore(store) {
  return function useStore(selector) {
    const [, force] = useReducer((n) => n + 1, 0);
    const sel = useRef(selector); sel.current = selector;
    const value = selector(store.get());
    const last = useRef(value); last.current = value;
    useEffect(() => {
      // A selector can throw for a state its component is about to leave (e.g. session → null on delete): treat that as
      // "changed"; the parent re-renders first and unmounts it. Never let it break store.set (it aborted session close).
      const check = (s) => { let v; try { v = sel.current(s); } catch { force(); return; } if (!Object.is(v, last.current)) force(); };
      const unsub = store.subscribe(check);
      check(store.get());   // catch changes between render and subscription (effects run after paint)
      return unsub;
    }, []);
    return value;
  };
}
