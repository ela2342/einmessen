// Shared constants (architecture §2, change-controlled by the architect). No imports, no side effects.

export const SAMPLE_RATE = 48000;

export const SCHEMA_VERSIONS = Object.freeze({
  measurement: 1,
  designParams: 1,
  designResult: 1,
  session: 1,
  micCal: 1,
});

export const STIMULUS_VERSION = 1;

export const CHANNEL_KINDS = Object.freeze(['main', 'sub']);
export const DEFAULT_ROLES = Object.freeze(['L', 'R', 'Sub']);
export const MEASUREMENT_SOURCES = Object.freeze(['einmessen', 'rew-import', 'sim']);
export const MEASUREMENT_STATUS = Object.freeze(['ok', 'invalid', 'aborted']);
export const QUALITY_GRADES = Object.freeze(['good', 'ok', 'weak', 'unusable']);
export const SIGNAL_TYPES = Object.freeze(['pink', 'multinoise']);
export const POLICY_KINDS = Object.freeze(['strict', 'owner-unlock']);
