// Preact binding for the app store: useStore(selector) re-renders only when the selected value changes (Object.is).
import { useEffect, useReducer, useRef } from 'preact/hooks';

export function makeUseStore(store) {
  return function useStore(selector) {
    const [, force] = useReducer((n) => n + 1, 0);
    const sel = useRef(selector); sel.current = selector;
    const value = selector(store.get());
    const last = useRef(value); last.current = value;
    useEffect(() => {
      const check = (s) => { if (!Object.is(sel.current(s), last.current)) force(); };
      const unsub = store.subscribe(check);
      check(store.get());   // catch changes between render and subscription (effects run after paint)
      return unsub;
    }, []);
    return value;
  };
}
