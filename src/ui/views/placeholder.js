// Temporary views until U4–U8 are built: the shell's empty states (ux-spec §6.1), no functionality.
import { html } from '../html.js';
import { Empty } from '../components/ui.js';

const NAMES = { setup: 'Setup', measure: 'Measure', analyze: 'Analyze', design: 'Design', export: 'Export' };

export function Placeholder({ route }) {
  return {
    rail: html`<div class="section-title">${NAMES[route]}</div><div class="panel-pad dim small">Left panel</div>`,
    main: html`<${Empty} icon="◌" line=${`${NAMES[route]} view: not built yet (worker-ui U4–U8).`} />`,
    inspector: html`<div class="section-title">Inspector</div><div class="panel-pad dim small">Parameters and metrics</div>`,
  };
}
