'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let cachedJava = null;

function probeJava(cmd) {
  try {
    const res = spawnSync(cmd, ['-version'], { encoding: 'utf8', timeout: 5000 });
    if (res.error) return null;
    const output = [res.stderr, res.stdout].filter(Boolean).join('');
    const match = output.match(/(?:version\s*")([0-9]+)(?:\.([0-9]+))?/i);
    let major = 0;
    if (match) {
      major = match[1] === '1' && match[2] ? parseInt(match[2], 10) : parseInt(match[1], 10);
    }
    const lines = output.split(/\r?\n/);
    const verLine = lines.find((l) => /version\s*"/i.test(l)) || lines[0] || 'unknown';
    return { cmd, major, versionStr: verLine.trim() };
  } catch (_) {
    return null;
  }
}

function resolveJavaRequirement(explicitCmd = null) {
  const override = explicitCmd || process.env.JAVA_CMD || null;
  if (override) {
    const probe = probeJava(override);
    if (!probe) {
      throw new Error(`지정된 Java 실행 파일을 실행할 수 없습니다: "${override}"`);
    }
    if (probe.major < 17) {
      throw new Error(`vnu.jar 실행에는 Java 17 이상이 필요합니다(감지된 버전: Java ${probe.major}, 경로: "${override}").`);
    }
    return { ok: true, ...probe };
  }

  if (cachedJava) return cachedJava;

  const candidates = [];
  if (process.env.JAVA_HOME) {
    const isWin = process.platform === 'win32';
    const binJava = path.join(process.env.JAVA_HOME, 'bin', isWin ? 'java.exe' : 'java');
    if (fs.existsSync(binJava)) candidates.push(binJava);
  }
  candidates.push('java');

  let firstBelow17 = null;
  for (const candidate of candidates) {
    const probe = probeJava(candidate);
    if (!probe) continue;
    if (probe.major >= 17) {
      cachedJava = { ok: true, ...probe };
      return cachedJava;
    }
    if (!firstBelow17) firstBelow17 = probe;
  }

  if (firstBelow17) {
    throw new Error(`vnu.jar 실행에는 Java 17 이상이 필요합니다(감지된 버전: Java ${firstBelow17.major}).`);
  }
  throw new Error('PATH 또는 JAVA_HOME에서 Java 17 이상 런타임을 찾을 수 없습니다.');
}

function resolveVnuJar(explicitPath = null) {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    return fs.existsSync(resolved) ? resolved : null;
  }
  try {
    const mod = require('vnu-jar');
    const jarPath = String(mod);
    if (jarPath && fs.existsSync(jarPath)) return jarPath;
  } catch (_) {
    // optional dependency may not be installed
  }
  return null;
}

function classifyMessage(msg) {
  const m = msg?.message || '';

  if (/Duplicate ID/i.test(m)) return 'duplicate-id';
  if (/Attribute .* already specified/i.test(m) || /Duplicate attribute/i.test(m)) return 'duplicate-attr';

  if (
    /Unclosed element/i.test(m)
    || /End tag .* seen, but there were (?:open|unclosed) elements/i.test(m)
    || /there were unclosed elements/i.test(m)
    || /Stray end tag/i.test(m)
    || /Stray start tag/i.test(m)
    || /End tag for .* which is not finished/i.test(m)
    || /End of file seen and there were open elements/i.test(m)
    || /No .* element in scope but a .* end tag seen/i.test(m)
    || /Self-closing syntax .* used on a non-void HTML element/i.test(m)
    || /End tag .* did not match the name of the most recent open element/i.test(m)
    || /Saw a start tag .* without seeing an opening/i.test(m)
    || /Start tag .* seen but an element of the same type was already open/i.test(m)
    || /End tag .* seen without seeing a start tag/i.test(m)
    || /Unclosed children of/i.test(m)
    || /^End tag\s+[“"']br[”"']\.?$/i.test(m)
  ) {
    return 'unclosed';
  }

  if (
    /Element .* not allowed as child of element/i.test(m)
    || /Cannot appear as a child of/i.test(m)
    || /Cannot appear as a descendant of/i.test(m)
    || /is not permitted as a descendant of/i.test(m)
    || /cannot be a descendant of/i.test(m)
    || /must not appear as a descendant of/i.test(m)
    || /Start tag .* seen in/i.test(m)
    || /Nested forms are not allowed/i.test(m)
    || /violates nesting rules/i.test(m)
    || /heading cannot be a child/i.test(m)
    || /cannot contain an interactive element/i.test(m)
    || /An .* start tag seen with an already-open .* element/i.test(m)
  ) {
    return 'nesting';
  }

  if (/is obsolete/i.test(m)) return 'obsolete';
  return 'other';
}

function processVnuMessages(messages = [], ignorePatterns = []) {
  const nonDocErrors = messages.filter((m) => m.type === 'non-document-error');
  if (nonDocErrors.length > 0) {
    throw new Error(`vnu non-document-error: ${nonDocErrors.map((m) => m.message).join('; ')}`);
  }

  const isIgnored = (text) => ignorePatterns.some((p) => (
    p instanceof RegExp ? p.test(text) : String(text).includes(String(p))
  ));

  const truncated = messages.some((m) => /Cannot recover after last error/i.test(m.message || ''));
  const active = messages.filter((m) => {
    const text = m.message || '';
    if (/Cannot recover after last error/i.test(text)) return false;
    return !isIgnored(text);
  });

  const classified = {
    unclosed: [],
    nesting: [],
    'duplicate-attr': [],
    'duplicate-id': [],
    obsolete: [],
    other: [],
    warning: [],
  };

  for (const msg of active) {
    if (msg.type === 'info' && msg.subType === 'warning') {
      if (/is obsolete/i.test(msg.message || '')) classified.obsolete.push(msg);
      else classified.warning.push(msg);
    } else if (msg.type === 'error') {
      const cat = classifyMessage(msg);
      classified[cat].push(msg);
    }
  }

  const kwcagViolationCount = classified.unclosed.length
    + classified.nesting.length
    + classified['duplicate-attr'].length
    + classified['duplicate-id'].length;

  return {
    totalErrors: active.filter((m) => m.type === 'error').length,
    totalWarnings: classified.warning.length,
    kwcagViolationCount,
    classified,
    truncated,
  };
}

function extractDuplicateIdsFromMessages(dupIdMessages = []) {
  const ids = new Set();
  for (const m of dupIdMessages) {
    const text = typeof m === 'string' ? m : (m?.message || '');
    const match = text.match(/Duplicate ID\s+[“"']([^”"']+)[”"']/i);
    if (match) ids.add(match[1]);
  }
  return ids;
}

function filterRuntimeDuplicateIds(domIdCounts, rawDuplicateIds) {
  const rawSet = rawDuplicateIds instanceof Set ? rawDuplicateIds : new Set(rawDuplicateIds || []);
  const runtimeDups = [];
  if (!domIdCounts || typeof domIdCounts !== 'object') return runtimeDups;

  if (Array.isArray(domIdCounts)) {
    for (const entry of domIdCounts) {
      if (!entry || typeof entry !== 'object') continue;
      const id = String(entry.id || '');
      const count = Number(entry.count) || 0;
      if (id && count >= 2 && !rawSet.has(id)) {
        runtimeDups.push({
          id,
          count,
          elements: Array.isArray(entry.elements) ? entry.elements : [],
        });
      }
    }
    return runtimeDups;
  }

  for (const [id, item] of Object.entries(domIdCounts)) {
    const count = typeof item === 'number' ? item : item?.count;
    if (count >= 2 && !rawSet.has(id)) {
      runtimeDups.push({
        id,
        count,
        elements: (item && Array.isArray(item.elements)) ? item.elements : [],
      });
    }
  }
  return runtimeDups;
}

function findControlChars(htmlString) {
  const hits = [];
  const text = String(htmlString || '');
  let line = 1;
  let col = 1;

  for (let i = 0; i < text.length; i += 1) {
    const cp = text.charCodeAt(i);
    if (cp === 10) {
      line += 1;
      col = 1;
      continue;
    }
    if (cp === 9 || cp === 13) {
      col += 1;
      continue;
    }
    if ((cp >= 0 && cp <= 31) || cp === 127) {
      const hex = cp.toString(16).toUpperCase().padStart(4, '0');
      const start = Math.max(0, i - 20);
      const end = Math.min(text.length, i + 21);
      const extract = text.slice(start, end).replace(/[\u0000-\u001F\u007F]/g, (ch) => (
        `<U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}>`
      ));
      hits.push({ code: `U+${hex}`, line, column: col, extract });
      if (hits.length >= 50) break;
    }
    col += 1;
  }

  return hits;
}

function runVnuValidator(htmlString, { javaCmd = null, vnuJarPath = null, timeoutMs = 30000, ignorePatterns = [] } = {}) {
  const jarPath = resolveVnuJar(vnuJarPath);
  if (!jarPath) {
    throw new Error('vnu.jar not found. Install optional dependency "vnu-jar" or configure rules.vnuJarPath.');
  }
  const javaInfo = resolveJavaRequirement(javaCmd);

  const tmpFile = path.join(os.tmpdir(), `kwcag_vnu_${Date.now()}_${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmpFile, htmlString, 'utf8');

  try {
    const res = spawnSync(javaInfo.cmd, ['-jar', jarPath, '--format', 'json', tmpFile], {
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
      timeout: timeoutMs,
    });

    if (res.error) {
      if (res.error.code === 'ETIMEDOUT') {
        throw new Error(`vnu.jar timed out after ${timeoutMs}ms.`);
      }
      throw new Error(`Failed to execute vnu.jar: ${res.error.message}`);
    }

    const rawErr = res.stderr || '';
    const rawOut = res.stdout || '';
    const errBrace = rawErr.indexOf('{');
    const outBrace = rawOut.indexOf('{');
    const jsonSource = errBrace !== -1 ? rawErr.slice(errBrace) : outBrace !== -1 ? rawOut.slice(outBrace) : null;

    if (!jsonSource) {
      throw new Error(`Unable to parse vnu.jar JSON output (exit ${res.status}): ${(rawErr || rawOut).slice(0, 200)}`);
    }

    const parsed = JSON.parse(jsonSource);
    return processVnuMessages(parsed.messages || [], ignorePatterns);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch (_) {}
  }
}

function collectDomIdsInPage() {
  const counts = new Map();
  document.querySelectorAll('[id]').forEach((el) => {
    const id = el.getAttribute('id');
    if (!id) return;
    let entry = counts.get(id);
    if (!entry) {
      entry = { id, count: 0, elements: [] };
      counts.set(id, entry);
    }
    entry.count += 1;
    if (entry.elements.length < 5) {
      entry.elements.push(el.tagName.toLowerCase());
    }
  });
  return Array.from(counts.values());
}

function formatMarkupMessage(rawMessage) {
  const m = String(rawMessage || '').trim();
  let match;

  if ((match = m.match(/^Duplicate ID\s+[“"']([^”"']+)[”"']/i))) {
    return `중복 ID "${match[1]}"가 문서 내에 2회 이상 선언되었습니다.`;
  }
  if ((match = m.match(/Attribute\s+[“"']([^”"']+)[”"']\s+already specified/i))
    || (match = m.match(/Duplicate attribute\s+[“"']([^”"']+)[”"']/i))) {
    return `동일 요소에 "${match[1]}" 속성이 중복 선언되었습니다.`;
  }
  if ((match = m.match(/^Unclosed element\s+[“"']([^”"']+)[”"']/i))) {
    return `<${match[1]}> 태그가 닫히지 않았습니다.`;
  }
  if ((match = m.match(/^Stray end tag\s+[“"']([^”"']+)[”"']/i))) {
    return `시작 태그 없이 종료 태그 </${match[1]}>가 선언되었습니다.`;
  }
  if ((match = m.match(/^Stray start tag\s+[“"']([^”"']+)[”"']/i))) {
    return `허용되지 않는 위치에 시작 태그 <${match[1]}>가 선언되었습니다.`;
  }
  if ((match = m.match(/^End tag\s+[“"']([^”"']+)[”"']\s+seen, but there were (?:open|unclosed) elements/i))) {
    return `</${match[1]}> 종료 태그 시점에 닫히지 않은 하위 요소가 남아 있습니다.`;
  }
  if ((match = m.match(/^End tag for\s+[“"']([^”"']+)[”"']\s+seen, but there were unclosed elements/i))) {
    return `</${match[1]}> 종료 시점에 닫히지 않은 하위 요소가 있습니다.`;
  }
  if ((match = m.match(/^Element\s+[“"']([^”"']+)[”"']\s+not allowed as child of element\s+[“"']([^”"']+)[”"']/i))) {
    return `<${match[1]}> 요소는 <${match[2]}> 요소의 자식으로 중첩할 수 없습니다.`;
  }
  if ((match = m.match(/The element\s+[“"']([^”"']+)[”"']\s+must not appear as a descendant of the\s+[“"']([^”"']+)[”"']\s+element/i))) {
    return `<${match[1]}> 요소는 <${match[2]}> 요소 내부에 중첩할 수 없습니다.`;
  }
  if ((match = m.match(/^Style rule\s+[“"']([^”"']+)[”"']\s+not allowed outside an\s+[“"']@scope[”"']\s+rule in a\s+[“"']style[”"']\s+element in\s+[“"']body[”"']/i))) {
    return `<body> 내부 <style>의 스타일 규칙("${match[1]}")이 HTML 표준에 맞지 않습니다 (<head>로 이동 권장).`;
  }
  if (/^A\s+[“"']style[”"']\s+element in\s+[“"']body[”"']/i.test(m)) {
    return '<body> 내부의 <style> 요소는 <head> 영역으로 이동해야 합니다.';
  }
  if ((match = m.match(/^The\s+[“"']([^”"']+)[”"']\s+attribute on the\s+[“"']([^”"']+)[”"']\s+element is obsolete/i))) {
    return `<${match[2]}> 요소의 "${match[1]}" 속성은 HTML5에서 폐지되었습니다.`;
  }
  if ((match = m.match(/^The\s+[“"']([^”"']+)[”"']\s+element is obsolete/i))) {
    return `<${match[1]}> 요소는 HTML5에서 폐지되었습니다.`;
  }
  if ((match = m.match(/^Attribute\s+[“"']([^”"']+)[”"']\s+not allowed on element\s+[“"']([^”"']+)[”"']/i))) {
    return `<${match[2]}> 요소에서 허용되지 않는 속성("${match[1]}")입니다.`;
  }
  if ((match = m.match(/^[“"']([^”"']+)[”"']\s+start tag in table body/i))) {
    return `<tbody> 내부에 <tr> 없이 <${match[1]}> 시작 태그가 직접 선언되었습니다.`;
  }
  if ((match = m.match(/^Start tag\s+[“"']([^”"']+)[”"']\s+seen in\s+[“"']([^”"']+)[”"']/i))) {
    return `<${match[2]}> 내부의 허용되지 않는 위치에 <${match[1]}> 시작 태그가 선언되었습니다.`;
  }
  if ((match = m.match(/^Bad value\s+[“"']([^”"']*)[”"']\s+for attribute\s+[“"']([^”"']+)[”"']\s+on element\s+[“"']([^”"']+)[”"']/i))) {
    return `<${match[3]}> 요소의 "${match[2]}" 속성 값("${match[1]}")이 올바르지 않습니다.`;
  }
  if ((match = m.match(/^CSS:\s*[“"']([^”"']+)[”"']:\s*only\s+[“"']0[”"']\s+can be a\s+[“"']unit[”"']/i))) {
    return `CSS "${match[1]}" 속성 값에 단위가 누락되었습니다(0이 아닌 숫자에는 px 등 단위 필요).`;
  }

  return `[HTML 문법] ${m}`;
}

function toStandardIssues({ vnuResult, controlChars, runtimeDuplicates, viewport = 'desktop', url = null }) {
  const issues = [];
  const defectCats = ['unclosed', 'nesting', 'duplicate-attr', 'duplicate-id'];

  for (const cat of defectCats) {
    for (const msg of vnuResult.classified[cat] || []) {
      issues.push({
        auditor: 'markup',
        ruleId: `markup-${cat}`,
        kwcag: ['32-1'],
        wcag: ['4.1.1'],
        severity: 'defect',
        viewport,
        url,
        selector: msg.lastLine ? `line:${msg.lastLine}:${msg.lastColumn || 1}` : null,
        message: formatMarkupMessage(msg.message),
        evidence: {
          category: cat,
          rawMessage: msg.message,
          line: msg.lastLine ?? null,
          column: msg.lastColumn ?? null,
          extract: msg.extract ? String(msg.extract).trim().slice(0, 150) : null,
        },
      });
    }
  }

  for (const msg of vnuResult.classified.obsolete || []) {
    issues.push({
      auditor: 'markup',
      ruleId: 'markup-obsolete',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      severity: 'review',
      viewport,
      url,
      selector: msg.lastLine ? `line:${msg.lastLine}:${msg.lastColumn || 1}` : null,
      message: formatMarkupMessage(msg.message),
      evidence: {
        category: 'obsolete',
        rawMessage: msg.message,
        line: msg.lastLine ?? null,
        column: msg.lastColumn ?? null,
      },
    });
  }

  for (const msg of vnuResult.classified.other || []) {
    issues.push({
      auditor: 'markup',
      ruleId: 'markup-other-error',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      severity: 'review',
      viewport,
      url,
      selector: msg.lastLine ? `line:${msg.lastLine}:${msg.lastColumn || 1}` : null,
      message: formatMarkupMessage(msg.message),
      evidence: {
        category: 'other',
        rawMessage: msg.message,
        line: msg.lastLine ?? null,
        column: msg.lastColumn ?? null,
      },
    });
  }

  if (vnuResult.truncated) {
    issues.push({
      auditor: 'markup',
      ruleId: 'markup-check-truncated',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      severity: 'review',
      viewport,
      url,
      selector: null,
      message: '복구할 수 없는 문법 오류로 마크업 검사가 중단되었습니다. 이후 오류는 집계되지 않았으므로 앞선 오류를 수정한 뒤 다시 점검하세요.',
      evidence: { category: 'truncated' },
    });
  }

  for (const dup of runtimeDuplicates || []) {
    issues.push({
      auditor: 'markup',
      ruleId: 'markup-runtime-duplicate-id',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      severity: 'review',
      viewport,
      url,
      selector: `#${dup.id}`,
      message: `런타임 DOM에서 중복 ID "${dup.id}"가 ${dup.count}회 생성되었습니다.`,
      evidence: dup,
    });
  }

  for (const hit of controlChars || []) {
    issues.push({
      auditor: 'markup',
      ruleId: 'markup-control-char',
      kwcag: ['32-1'],
      wcag: ['4.1.1'],
      severity: 'review',
      viewport,
      url,
      selector: `line:${hit.line}:${hit.column}`,
      message: `HTML 원문에 비인쇄 제어문자(${hit.code})가 포함되어 있습니다.`,
      evidence: hit,
    });
  }

  return issues;
}

const auditor = {
  id: 'markup',
  order: 10,
  supportedViewports: ['desktop'],
  mutatesPage: false,
  dependsOn: [],
  async preflight(config) {
    const rules = config?.rules || {};
    const jarPath = resolveVnuJar(rules.vnuJarPath || null);
    if (!jarPath) {
      return {
        ok: false,
        reason: 'vnu.jar를 찾을 수 없습니다(선택 의존성 "vnu-jar" 설치 필요).',
      };
    }
    try {
      const javaInfo = resolveJavaRequirement(rules.javaCmd || null);
      return {
        ok: true,
        meta: { javaVersion: javaInfo.versionStr, vnuJarPath: jarPath },
      };
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  },
  async auditPage({ page, url, viewport, rawHtml, config }) {
    const rules = config?.rules || {};
    const html = typeof rawHtml === 'string' && rawHtml.length > 0 ? rawHtml : await page.content();

    const controlChars = findControlChars(html);
    const vnuResult = runVnuValidator(html, {
      javaCmd: rules.javaCmd || null,
      vnuJarPath: rules.vnuJarPath || null,
      timeoutMs: config?.options?.timeoutMs || 30000,
      ignorePatterns: rules.markupIgnorePatterns || [],
    });

    const rawDupIds = extractDuplicateIdsFromMessages(vnuResult.classified['duplicate-id']);
    const domIdCounts = await page.evaluate(collectDomIdsInPage);
    const runtimeDuplicates = filterRuntimeDuplicateIds(domIdCounts, rawDupIds);

    const issues = toStandardIssues({
      vnuResult,
      controlChars,
      runtimeDuplicates,
      viewport,
      url,
    });

    return {
      issues,
      data: {
        kwcagViolationCount: vnuResult.kwcagViolationCount,
        totalErrors: vnuResult.totalErrors,
        truncated: vnuResult.truncated,
        controlCharCount: controlChars.length,
        runtimeDuplicateCount: runtimeDuplicates.length,
      },
      meta: {
        kwcagViolationCount: vnuResult.kwcagViolationCount,
        truncated: vnuResult.truncated,
        controlCharCount: controlChars.length,
        runtimeDuplicateCount: runtimeDuplicates.length,
      },
    };
  },
};

module.exports = {
  auditor,
  resolveJavaRequirement,
  resolveVnuJar,
  classifyMessage,
  formatMarkupMessage,
  processVnuMessages,
  extractDuplicateIdsFromMessages,
  filterRuntimeDuplicateIds,
  findControlChars,
  runVnuValidator,
  toStandardIssues,
};
