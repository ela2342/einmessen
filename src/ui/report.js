// ux-spec v1.149 §3.10 (10): how to report a bug, shown wherever a text says "report it". One constant for the target;
// the texts only say {reportTarget}. Owner: the public issue tracker. In the UI it renders as a link (reportParts);
// files and exports (README.txt, meta.json, logs) keep the plain text.
export const REPORT_URL = 'https://github.com/ela2342/einmessen/issues';
export const REPORT_URL_TEXT = 'github.com/ela2342/einmessen/issues';
export const REPORT_TARGET = `the einmessen issue tracker (${REPORT_URL_TEXT})`;
export const REPORT_LINE = `To report it: export the session file (Session → Export session file), note what you did just before, and send both to ${REPORT_TARGET}.`;

/** A text → [string | { link: url, text }] parts, so a UI text can render the issue tracker as a link (pure). */
export function reportParts(text) {
  const t = String(text ?? '');
  const i = t.indexOf(REPORT_URL_TEXT);
  if (i < 0) return [t];
  return [t.slice(0, i), { link: REPORT_URL, text: REPORT_URL_TEXT }, ...reportParts(t.slice(i + REPORT_URL_TEXT.length))].filter((x) => x !== '');
}
