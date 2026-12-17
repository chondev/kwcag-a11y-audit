'use strict';

const fs = require('node:fs');
const path = require('node:path');

function formatJson(suiteResult) {
  return `${JSON.stringify(suiteResult, null, 2)}\n`;
}

function writeJsonReport(suiteResult, filePath) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, formatJson(suiteResult), 'utf8');
  return resolved;
}

module.exports = {
  formatJson,
  writeJsonReport,
};
