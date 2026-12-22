// SafetyError: every refusal to produce sound. `code` is a stable string (contracts/measurement.js lists them).
export class SafetyError extends Error {
  constructor(code, message, details = undefined) {
    super(message ?? code);
    if (details !== undefined) this.details = details;
    this.name = 'SafetyError';
    this.code = code;
  }
}
