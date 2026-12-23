// Expo Router 57 requires query-string 7 (CommonJS). decode-uri-component 0.5 is ESM.
// Remove this adapter when the router moves to an ESM-compatible query-string.
const fs = require('node:fs');
const file = require.resolve('query-string');
const original = fs.readFileSync(file, 'utf8');
const legacy = "const decodeComponent = require('decode-uri-component');";
const updated = "const decodeComponent = require('decode-uri-component').default;";
if (original.includes(legacy)) fs.writeFileSync(file, original.replace(legacy, updated));
if (require('query-string').parse('ad=Ali%20Can').ad !== 'Ali Can')
  throw new Error('Expo Router sorgu parametresi çözülemedi');
