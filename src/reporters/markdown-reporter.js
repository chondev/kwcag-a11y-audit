'use strict';

const fs = require('node:fs');
const path = require('node:path');

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function formatCodeList(codes) {
  if (!Array.isArray(codes) || codes.length === 0) return '-';
  return codes.map((c) => `\`${escapeCell(c)}\``).join(', ');
}

function formatMarkdown(suiteResult) {
  const lines = [];
  const meta = suiteResult.meta || {};
  const summary = suiteResult.summary || {};
  const preflight = suiteResult.preflight || {};
  const pages = suiteResult.pages || [];
  const suiteIssues = suiteResult.suiteIssues || [];

  lines.push('# KWCAG 2.2 Accessibility Audit Report', '');
  lines.push(`- **Schema Version**: \`${suiteResult.schemaVersion || '1.0.0'}\``);
  lines.push(`- **Started**: ${meta.startedAt || '-'}`);
  lines.push(`- **Finished**: ${meta.finishedAt || '-'}`);
  lines.push(`- **Elapsed**: ${meta.elapsedMs ?? 0} ms`);
  lines.push(`- **Viewports**: ${(meta.viewports || []).join(', ') || '-'}`);
  lines.push(`- **Checks**: ${(meta.checks || []).join(', ') || '-'}`);
  lines.push(`- **Execution Status**: \`${suiteResult.executionStatus || 'UNKNOWN'}\``);
  lines.push(`- **Evaluation Status**: \`${suiteResult.evaluationStatus || 'UNKNOWN'}\``);
  if (suiteResult.statusReason) {
    lines.push(`- **Status Reason**: ${escapeCell(suiteResult.statusReason)}`);
  }
  lines.push('');

  lines.push('## 1. Summary', '');
  lines.push('| Metric | Count |');
  lines.push('|---|---:|');
  lines.push(`| Pages Total | ${summary.pagesTotal ?? 0} |`);
  lines.push(`| Pages OK | ${summary.pagesOk ?? 0} |`);
  lines.push(`| Pages Error | ${summary.pagesError ?? 0} |`);
  lines.push(`| Issues Total | ${summary.total ?? 0} |`);
  lines.push(`| Defects (\`defect\`) | **${summary.defect ?? 0}** |`);
  lines.push(`| Manual Review (\`review\`) | ${summary.review ?? 0} |`);
  lines.push(`| Info (\`info\`) | ${summary.info ?? 0} |`);
  lines.push('');

  if (suiteResult.baselineDiff) {
    const bs = suiteResult.baselineDiff.summary || {};
    lines.push('## Baseline Diff', '');
    if (suiteResult.baselineDiff.baselineFile) {
      lines.push(`- **Baseline**: \`${escapeCell(suiteResult.baselineDiff.baselineFile)}\``);
    }
    lines.push('| Diff Metric | Count |');
    lines.push('|---|---:|');
    lines.push(`| New Defects | **${bs.newDefects ?? 0}** |`);
    lines.push(`| New Reviews | ${bs.newReviews ?? 0} |`);
    lines.push(`| New Info | ${bs.newInfo ?? 0} |`);
    lines.push(`| Resolved Issues | ${bs.resolvedTotal ?? 0} |`);
    lines.push(`| Unchanged Issues | ${bs.unchangedTotal ?? 0} |`);
    lines.push('');

    const newDefects = (suiteResult.baselineDiff.newIssues || []).filter((i) => i.severity === 'defect');
    if (newDefects.length > 0) {
      lines.push('### New Defects', '');
      lines.push('| Auditor | Rule | Viewport | URL | Selector | Message |');
      lines.push('|---|---|---|---|---|---|');
      for (const issue of newDefects) {
        lines.push(
          `| \`${escapeCell(issue.auditor)}\` | \`${escapeCell(issue.ruleId)}\` | \`${escapeCell(issue.viewport)}\` | ${escapeCell(issue.url || '-')} | ${issue.selector ? `\`${escapeCell(issue.selector)}\`` : '-'} | ${escapeCell(issue.message)} |`
        );
      }
      lines.push('');
    }
  }

  const preflightEntries = Object.entries(preflight).filter(([, state]) => !state.ok);
  if (preflightEntries.length > 0) {
    lines.push('## 2. Preflight Notices', '');
    lines.push('| Auditor | Status | Reason |');
    lines.push('|---|---|---|');
    for (const [id, state] of preflightEntries) {
      lines.push(`| \`${escapeCell(id)}\` | \`${escapeCell(state.status)}\` | ${escapeCell(state.reason)} |`);
    }
    lines.push('');
  }

  const byAuditor = Object.entries(summary.byAuditor || {});
  if (byAuditor.length > 0) {
    lines.push('## 3. Issues by Auditor', '');
    lines.push('| Auditor | Defect | Review | Info | Total |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const [id, counts] of byAuditor) {
      lines.push(`| \`${escapeCell(id)}\` | ${counts.defect} | ${counts.review} | ${counts.info} | ${counts.total} |`);
    }
    lines.push('');
  }

  const byKwcag = Object.entries(summary.byKwcag || {});
  if (byKwcag.length > 0) {
    lines.push('## 4. Issues by KWCAG 2.2 Item', '');
    lines.push('| KWCAG | Defect | Review | Info | Total |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const [code, counts] of byKwcag) {
      lines.push(`| \`${escapeCell(code)}\` | ${counts.defect} | ${counts.review} | ${counts.info} | ${counts.total} |`);
    }
    lines.push('');
  }

  if (suiteIssues.length > 0) {
    lines.push('## 5. Suite-Level Issues', '');
    lines.push('| Severity | Auditor | Rule | KWCAG | Message |');
    lines.push('|---|---|---|---|---|');
    for (const issue of suiteIssues) {
      lines.push(
        `| \`${escapeCell(issue.severity)}\` | \`${escapeCell(issue.auditor)}\` | \`${escapeCell(issue.ruleId)}\` | ${formatCodeList(issue.kwcag)} | ${escapeCell(issue.message)} |`
      );
    }
    lines.push('');
  }

  lines.push('## 6. Page Results', '');
  if (pages.length === 0) {
    lines.push('_No pages were audited._', '');
  } else {
    for (const page of pages) {
      const heading = `### [${page.viewport}] ${page.url}`;
      lines.push(heading, '');
      lines.push(
        `- **Status**: \`${page.status}\` | **HTTP**: ${page.httpStatus ?? '-'} | **Title**: ${escapeCell(page.title || '-')} | **Elapsed**: ${page.elapsedMs ?? 0} ms`
      );
      if (page.error) {
        lines.push(`- **Error**: ${escapeCell(page.error)}`);
      }
      if (page.skippedAuditors && page.skippedAuditors.length > 0) {
        const skippedText = page.skippedAuditors
          .map((item) => `\`${item.auditor}\` (${item.reason})`)
          .join(', ');
        lines.push(`- **Skipped Auditors**: ${skippedText}`);
      }
      lines.push('');

      if (page.issues && page.issues.length > 0) {
        lines.push('| Severity | Auditor | Rule | KWCAG | Selector | Message |');
        lines.push('|---|---|---|---|---|---|');
        for (const issue of page.issues) {
          lines.push(
            `| \`${escapeCell(issue.severity)}\` | \`${escapeCell(issue.auditor)}\` | \`${escapeCell(issue.ruleId)}\` | ${formatCodeList(issue.kwcag)} | ${issue.selector ? `\`${escapeCell(issue.selector)}\`` : '-'} | ${escapeCell(issue.message)} |`
          );
        }
        lines.push('');
      } else if (page.status === 'ok') {
        lines.push('_No issues reported for this page._', '');
      }
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

function writeMarkdownReport(suiteResult, filePath) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, formatMarkdown(suiteResult), 'utf8');
  return resolved;
}

module.exports = {
  formatMarkdown,
  writeMarkdownReport,
};
