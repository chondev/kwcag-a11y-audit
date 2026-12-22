'use strict';

const MASK = '***';
const ESCAPE_RE = /[.*+?^${}()|[\]\\/-]/g;
// Resident registration number: valid month/day, then a 1-8 gender digit.
const RRN_RE = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[-–—\s]?[1-8]\d{6}(?!\d)/g;
// Identifiers and rule codes never hold page content; masking them would corrupt the report.
const STRUCTURAL_KEYS = new Set([
  'auditor', 'ruleId', 'kwcag', 'wcag', 'severity', 'viewport', 'phase', 'status', 'scenario', 'schemaVersion',
]);

function escapeHtml(text, apostrophe) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, apostrophe);
}

function secretPatterns(secret) {
  const raw = String(secret);
  const trimmed = raw.trim();
  const plain = new Set([raw, trimmed, trimmed.replace(/\s+/g, ' ')]);
  // Auditors shorten long texts, so the beginning of a long value must be masked too.
  if (trimmed.length >= 8) {
    for (let len = trimmed.length - 1; len >= Math.max(6, Math.ceil(trimmed.length / 2)); len -= 1) {
      plain.add(trimmed.slice(0, len));
    }
  }
  const variants = new Set();
  for (const text of plain) {
    variants.add(text);
    variants.add(escapeHtml(text, '&#39;'));
    variants.add(escapeHtml(text, "'"));
    variants.add(JSON.stringify(text).slice(1, -1));
    try {
      variants.add(encodeURI(text));
      variants.add(encodeURIComponent(text));
      variants.add(encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`));
      variants.add(new URLSearchParams([['', text]]).toString().slice(1));
    } catch (_) {
      // A lone surrogate cannot be URL-encoded.
    }
  }
  const patterns = [...variants]
    .filter((text) => text.trim().length >= 2)
    .map((text) => ({ length: text.length, source: text.replace(ESCAPE_RE, '\\$&') }));
  // 01012345678 is often displayed as 010-1234-5678.
  const digits = trimmed.replace(/[-\s]/g, '');
  if (/^\d{6,}$/.test(digits)) {
    patterns.push({ length: digits.length * 2, source: digits.split('').join('[-–—.\\s]?') });
  }
  return patterns;
}

function createRedactor(secrets = []) {
  const sources = secrets
    .flatMap(secretPatterns)
    .sort((a, b) => b.length - a.length)
    .map((p) => p.source);
  const secretRe = sources.length > 0 ? new RegExp([...new Set(sources)].join('|'), 'gi') : null;

  const text = (value) => {
    const masked = secretRe ? value.replace(secretRe, MASK) : value;
    return masked.replace(RRN_RE, MASK);
  };

  const deep = (value) => {
    if (typeof value === 'string') return text(value);
    if (Array.isArray(value)) return value.map(deep);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, STRUCTURAL_KEYS.has(key) ? item : deep(item)])
      );
    }
    return value;
  };

  return { text, deep };
}

module.exports = { createRedactor, MASK };
