import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Parses a Cloudflare Pages `_headers` file into path → header map. */
function parseHeaders(text: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const raw of text.split('\n')) {
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = new Map();
      rules.set(raw.trim(), current);
      continue;
    }
    const idx = raw.indexOf(':');
    if (current && idx > 0) current.set(raw.slice(0, idx).trim().toLowerCase(), raw.slice(idx + 1).trim());
  }
  return rules;
}

const rules = parseHeaders(readFileSync(resolve(__dirname, '../../public/_headers'), 'utf8'));

describe('public/_headers (SPEC Phase 5, docs/SECURITY.md §4.2)', () => {
  const all = rules.get('/*');

  it('applies security headers to every path', () => {
    expect(all).toBeDefined();
    expect(all?.get('x-frame-options')).toBe('DENY');
    expect(all?.get('x-content-type-options')).toBe('nosniff');
    expect(all?.get('referrer-policy')).toBeDefined();
    expect(all?.get('permissions-policy')).toContain('payment=()');
  });

  it('keeps the CSP locked to the local origin', () => {
    const csp = all?.get('content-security-policy') ?? '';
    const directives = new Map(
      csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
        const [name = '', ...values] = d.split(/\s+/);
        return [name, values] as const;
      }),
    );
    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('connect-src')).toEqual(["'self'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp).not.toMatch(/https?:/);
  });

  it('never caches the service worker or its registration script', () => {
    expect(rules.get('/sw.js')?.get('cache-control')).toBe('no-cache');
    expect(rules.get('/registerSW.js')?.get('cache-control')).toBe('no-cache');
  });

  it('caches hashed build assets immutably', () => {
    expect(rules.get('/assets/*')?.get('cache-control')).toContain('immutable');
  });
});
