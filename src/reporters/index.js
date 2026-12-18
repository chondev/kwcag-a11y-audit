'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { formatJson, writeJsonReport } = require('./json-reporter');
const { formatMarkdown, writeMarkdownReport } = require('./markdown-reporter');
const { formatHtml, writeHtmlReport } = require('./html-reporter');
const { getRemediationGuide } = require('./remediation-guides');
const {
  buildSingleIssuePrompt,
  buildBatchIssuesPrompt,
  groupIssuesForBatchPrompt,
} = require('./agent-prompt');

function buildTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function writeReports(suiteResult, { outputDir, formats = ['json', 'markdown'], prefix = 'a11y-report' } = {}) {
  const resolvedDir = path.resolve(outputDir || './a11y-results');
  fs.mkdirSync(resolvedDir, { recursive: true });

  const stamp = buildTimestamp();
  const baseName = `${prefix}-${stamp}`;
  const written = {};

  for (const format of formats) {
    if (format === 'json') {
      written.json = writeJsonReport(suiteResult, path.join(resolvedDir, `${baseName}.json`));
    } else if (format === 'markdown' || format === 'md') {
      written.markdown = writeMarkdownReport(suiteResult, path.join(resolvedDir, `${baseName}.md`));
    } else if (format === 'html') {
      written.html = writeHtmlReport(suiteResult, path.join(resolvedDir, `${baseName}.html`));
    }
  }

  return written;
}

module.exports = {
  buildTimestamp,
  formatJson,
  writeJsonReport,
  formatMarkdown,
  writeMarkdownReport,
  formatHtml,
  writeHtmlReport,
  getRemediationGuide,
  buildSingleIssuePrompt,
  buildBatchIssuesPrompt,
  groupIssuesForBatchPrompt,
  writeReports,
};
