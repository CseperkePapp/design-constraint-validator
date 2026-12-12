import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Breakpoint } from '../core/breakpoints.js';
import type { OrderRule } from './constraint-registry.js';

export class OrderFileError extends Error {
  constructor(readonly path: string, reason: string) {
    super(`Invalid order file "${path}": ${reason}`);
  }
}

function isTokenId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readOrderFile(path: string): OrderRule[] | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') return undefined;
    throw new OrderFileError(path, `could not read file (${code ?? 'I/O error'})`);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new OrderFileError(path, 'expected valid JSON');
  }
  if (!data || typeof data !== 'object' || !('order' in data) || !Array.isArray(data.order)) {
    throw new OrderFileError(path, 'expected an object with an order array');
  }

  return data.order.map((rule, index): OrderRule => {
    if (!Array.isArray(rule) || rule.length !== 3 ||
        !isTokenId(rule[0]) || !isTokenId(rule[2]) || (rule[1] !== '<=' && rule[1] !== '>=')) {
      throw new OrderFileError(path, `order[${index}] must contain two non-empty token IDs separated by "<=" or ">="`);
    }
    return [rule[0], rule[1], rule[2]];
  });
}

// Missing overrides inherit the global rules. A present, empty order array
// explicitly overrides them. An unreadable or malformed file must stop the run.
export function loadOrderFile(dir: string, axis: string, bp?: Breakpoint) {
  const global = `${axis}.order.json`;
  const names = bp ? [`${axis}.${bp}.order.json`, global] : [global];
  for (const name of names) {
    const path = join(dir, name);
    const orders = readOrderFile(path);
    if (orders !== undefined) return { path, orders };
  }
  return undefined;
}
