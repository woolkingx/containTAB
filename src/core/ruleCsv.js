/**
 * ruleCsv.js — Pure CSV serialization and parsing for portable rule export/import.
 */

import { isValidPattern, normalizePatternInput } from './rulePattern.js';

export function csvEscape(value = '') {
  const text = String(value ?? '');
  if (!/[",\n\r]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

export function parseCsvLine(line) {
  const columns = [];
  let value = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      columns.push(value.trim());
      value = '';
    } else {
      value += char;
    }
  }

  columns.push(value.trim());
  return columns;
}

export function serializeRulesToCsv(rules = {}, identities = []) {
  const lines = ['host,containerName,enabled'];
  for (const [host, rule] of Object.entries(rules)) {
    const resolvedName = (rule.cookieStoreId
      && identities.find((i) => i.cookieStoreId === rule.cookieStoreId)?.name)
      || rule.containerName
      || '';
    lines.push([
      host,
      resolvedName,
      rule.enabled !== false,
    ].map(csvEscape).join(','));
  }
  return lines.join('\n');
}

/**
 * Parse CSV rows into HostStorage rule records without creating containers.
 * Supports current `host,containerName,enabled` and legacy
 * `host,cookieStoreId,containerName,enabled` formats.
 */
export function parseRulesCsv(text, {
  identities = [],
  noContainerName = 'No Container',
  noContainerId = 'firefox-default',
} = {}) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  const records = [];

  for (const line of lines) {
    const columns = parseCsvLine(line);
    if (columns[0]?.toLowerCase() === 'host') continue;
    const host = normalizePatternInput(columns[0]);
    if (!host || !isValidPattern(host)) continue;

    let cookieStoreId = '';
    let containerName = '';
    let enabled = true;

    if (columns.length === 2) {
      containerName = columns[1];
    } else if (columns[1]?.startsWith('firefox-') || columns[1] === '') {
      cookieStoreId = columns[1] || '';
      containerName = columns[2] || '';
      enabled = columns[3] !== 'false';
    } else {
      containerName = columns[1] || '';
      enabled = columns[2] !== 'false';
    }

    if (containerName === noContainerName) {
      cookieStoreId = noContainerId;
    } else if (containerName) {
      const identity = identities.find((i) => i.name === containerName);
      cookieStoreId = identity?.cookieStoreId || cookieStoreId;
    }

    records.push({
      host,
      cookieStoreId,
      containerName,
      enabled,
    });
  }

  return records;
}
