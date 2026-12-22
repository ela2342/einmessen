// htm bound to Preact: html`<div class=${x}>…</div>` (no JSX, no build step; D-012).
import { h } from 'preact';
import htm from 'htm';
export const html = htm.bind(h);
