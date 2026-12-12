import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validate } from '../core/index.js';
import { listConstraintsTool, validateTool } from '../mcp/tools.js';

const cli = resolve('cli/index.js');
const tokens = {
  color: { text: { $value: '#000000' }, bg: { $value: '#ffffff' } },
  typography: { size: { h1: { $value: '12px' }, body: { $value: '16px' } } },
};
const constraints = {
  enableBuiltInWcagDefaults: false, enableBuiltInThreshold: false,
  wcag: [{ foreground: 'color.text', background: 'color.bg', ratio: 4.5 }],
};
const order = ['typography.size.h1', '>=', 'typography.size.body'];
const valid = JSON.stringify({ $description: 'Size hierarchy', order: [order] });
const file = 'typography.order.json';

describe('order file validation', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dcv-order-'));
    writeFileSync(join(dir, 'tokens.json'), JSON.stringify(tokens));
    writeFileSync(join(dir, 'dcv.config.json'), JSON.stringify({ constraints }));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const input = () => ({ tokens, constraints, constraintsDir: dir });
  const put = (name: string, text: string) => writeFileSync(join(dir, name), text);

  it('does not turn a violation into a pass when a rule file breaks alongside a passing WCAG rule', async () => {
    put(file, valid);
    expect(validate(input()).violations[0].ruleId).toBe('monotonic');
    put(file, valid.slice(0, -1));
    expect(() => validate(input())).toThrow(/typography\.order\.json.*JSON/);
    for (const result of [await validateTool(input()), await listConstraintsTool(input())]) {
      expect(result).toMatchObject({ ok: false, error: {
        code: 'invalid_config', message: expect.stringContaining(file),
      } });
      expect(result).not.toHaveProperty('counts');
    }
    put(file, valid);
    expect(validate(input()).counts.violations).toBe(1);
  });

  it.each([
    ['typography', 'null'], ['layout', '{}'], ['spacing', '{"order":"abc"}'],
    ['color', '{"order":[["a","=","b"]]}'], ['layout', '{"order":[["a",">="]]}'],
    ['spacing', '{"order":[["a","<=","b","extra"]]}'], ['color', '{"order":[[" ","<=","b"]]}'],
    ['typography', '{"order":[["a","<=",42]]}'], ['spacing', '{"order":[null]}'],
  ])('rejects invalid %s content %s', (axis, content) => {
    const name = axis + '.order.json';
    put(name, content);
    expect(() => validate(input())).toThrow(name);
  });

  it('identifies the exact malformed rule and rejects the whole file', () => {
    put(file, JSON.stringify({ order: [order, ['x', '>', 'y']] }));
    expect(() => validate(input())).toThrow(/typography\.order\.json.*order\[1\]/);
  });

  it('uses the global file only if the selected override is absent', () => {
    expect(validate(input()).ok).toBe(true);
    put(file, valid);
    const sm = { ...input(), breakpoint: 'sm' as const };
    expect(validate(sm).ok).toBe(false);
    put('typography.sm.order.json', '{');
    expect(() => validate(sm)).toThrow('typography.sm.order.json');
    expect(validate(input()).ok).toBe(false);
    put('typography.sm.order.json', '{"order":[]}');
    expect(validate(sm).ok).toBe(true);
  });

  it('reports an unreadable order file', () => {
    mkdirSync(join(dir, file));
    expect(() => validate(input())).toThrow(file);
  });

  it.each([
    ['validate', '--fail-on', 'off', '--format', 'json'],
    ['why', 'typography.size.h1'],
    ['graph', '--hasse', 'typography'],
  ])('returns CLI configuration error 2 for %s', (...args) => {
    put(file, '{"order":[["a","==","b"]]}');
    const result = spawnSync(process.execPath, [cli, ...args, '--tokens', 'tokens.json', '--constraints-dir', '.'],
      { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(file);
    expect(result.stderr).not.toContain('    at ');
    expect(result.stdout).not.toContain('"ok": true');
  });
});
