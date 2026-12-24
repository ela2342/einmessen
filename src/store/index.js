// Public API of src/store (architecture §2, §6). The UI imports only this module from src/store/.
export { openDb, StoreError, DB_NAME, DB_VERSION, SCHEMA_VERSION, STORES, MIGRATIONS, upgradeRecord } from './db.js';
export { exportSession, importSession, CodecError, SESSION_FORMAT, SESSION_FORMAT_VERSION, ID_REFERENCES, safeName } from './codec.js';
export { encodeWavFloat32, decodeWav, WavError } from './wav.js';
export { writeZip, readZip, crc32, ZipError } from './zip.js';
export { buildFilterZip, buildMeta, buildReadme, planFiles, gainsStatement, sharedDrivers, driversOf, validateTaps, SUB_FEED, PLAYBACK_CONDITIONS, SAFETY_NOTE, LAYOUTS, ExportError, FILTER_FORMAT, FILTER_FORMAT_VERSION } from './export-filters.js';
export { generatorBlock, generatorText } from './provenance.js';
