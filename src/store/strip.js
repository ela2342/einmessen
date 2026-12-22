// DesignResult.diagnostics is transient (architecture §4.3): it may hold Uint8Array masks and Float64 taps and is
// never persisted or exported. Every store write/export path strips it here.
export function stripDiagnostics(design) {
  if (!design || !design.result || !('diagnostics' in design.result)) return design;
  const { diagnostics, ...result } = design.result;   // eslint-disable-line no-unused-vars
  return { ...design, result };
}
