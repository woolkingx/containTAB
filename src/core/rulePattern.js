/**
 * rulePattern.js — Pure host-pattern validation and normalization for Rules.
 */

export function patternTokens(host) {
  return (host || '').split(';').map((token) => token.trim()).filter(Boolean);
}

export function normalizePatternInput(host) {
  const cleaned = String(host || '').trim().toLowerCase();
  return patternTokens(cleaned).join('; ');
}

export function isValidPatternToken(token) {
  // fragment: @text — need at least 1 char after @
  if (token[0] === '@') return token.length > 1 && !/\s/.test(token);
  // glob/exact: no spaces, no consecutive dots
  if (/\s/.test(token)) return false;
  if (token.includes('..')) return false;
  return true;
}

export function isValidPattern(host) {
  const tokens = patternTokens(host);
  return tokens.length > 0 && tokens.every((token) => isValidPatternToken(token));
}
