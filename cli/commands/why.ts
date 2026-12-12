import { readFileSync } from 'node:fs';
import { flattenTokens, type FlatToken } from '../../core/flatten.js';
import { explain } from '../../core/why.js';
import type { WhyOptions } from '../types.js';
import { loadThemeTokens } from './utils.js';
import { loadTokensWithBreakpoint, mergeTokens, parseBreakpoints, type Breakpoint } from '../../core/breakpoints.js';
import { Engine } from '../../core/engine.js';
import { loadConfig } from '../config.js';
import type { ConstraintIssue } from '../../core/engine.js';
import { OrderFileError } from '../order-file.js';
import { setupConstraints } from '../constraint-registry.js';

export async function whyCommand(options: WhyOptions): Promise<void> {
  const tokensPath = options.tokens || 'tokens/tokens.example.json';
  // Theme/breakpoint awareness (TASK-025): mirror validate's merge-then-flatten so
  // `why` resolves the same values a themed/breakpoint validate would. Both loaders
  // fail closed on a missing/malformed file.
  const bp = (options.breakpoint ?? parseBreakpoints(process.argv)[0]) as Breakpoint | undefined;
  let tokens = loadTokensWithBreakpoint(bp, tokensPath);
  let themeFlat: Record<string, FlatToken> | undefined;
  if (options.theme) {
    const themeTokens = loadThemeTokens(options.theme);
    tokens = mergeTokens(tokens, themeTokens);
    themeFlat = flattenTokens(themeTokens).flat as Record<string, FlatToken>;
  }
  const { flat, edges } = flattenTokens(tokens);
  const target = options.tokenId;

  if (!flat[target]) {
    console.error(`Token not found: ${target}`);
    const { suggestIds } = await import('../../core/cli-format.js');
    const suggestions = suggestIds(target, Object.keys(flat));
    if (suggestions.length > 0) {
      console.log('\nDid you mean:');
      suggestions.slice(0, 5).forEach((s) => console.log(`  ${s.id}`));
    } else {
      console.log('\nAvailable tokens:');
      Object.keys(flat)
        .sort()
        .slice(0, 10)
        .forEach((id) => console.log(`  ${id}`));
      if (Object.keys(flat).length > 10) {
        console.log(`  ... and ${Object.keys(flat).length - 10} more`);
      }
    }
    process.exit(1);
  }

  function safeLoad(p: string) {
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return {};
    }
  }

  // Local overrides (written by `dcv set --write`) inform provenance labelling.
  // The legacy `themes/theme.json` hint was dropped: `themes/` now holds constraint
  // policy files, not visual themes (the overlay convention is tokens/themes/<name>.json),
  // so reading it as a theme layer was a wrong-convention silent fallback.
  const overrides = safeLoad('tokens/overrides/local.json');

  const baseReport = explain(target, flat, edges, {
    overrides: (overrides as any)?.overrides ?? overrides,
    theme: themeFlat,
  });

  // Best-effort constraint summary: which rules currently implicate this token
  let constraintsSummary:
    | {
        ruleId: string;
        level: 'error' | 'warn';
        message: string;
        where?: string;
      }[]
    | undefined;

  // An explicitly requested --config that fails to load is a hard error (parity
  // with validate); a config discovered from the cwd just enables the best-effort
  // constraint summary when present.
  const cfgRes = loadConfig(options.config);
  if (!cfgRes.ok) {
    if (options.config) {
      console.error(cfgRes.error);
      process.exit(2);
    }
  } else {
    try {
      const config = cfgRes.value;

      // Create engine with flattened tokens
      const init: Record<string, string | number> = {};
      for (const t of Object.values(flat)) {
        init[(t as FlatToken).id] = (t as FlatToken).value;
      }
      const engine = new Engine(init, edges);
      const knownIds = new Set(Object.keys(init));

      // Discover and attach all constraints via centralized registry.
      // Honor --constraints-dir, matching `validate` (default: themes).
      setupConstraints(
        engine,
        { config, constraintsDir: options['constraints-dir'] ?? 'themes', bp },
        { knownIds },
      );

      const candidates = new Set<string>([target]);
      const allIssues: ConstraintIssue[] = engine.evaluate(candidates);
      if (allIssues.length) {
        const related = allIssues.filter((issue) => {
          const parts = String(issue.id).split('|');
          return parts.includes(target);
        });
        if (related.length) {
          constraintsSummary = related.map((issue) => ({
            ruleId: issue.rule,
            level: issue.level,
            message: issue.message,
            where: issue.where,
          }));
        }
      }
    } catch (error) {
      if (error instanceof OrderFileError) throw error;
      // Other analysis failures still allow provenance-only output.
    }
  }

  const report: any = constraintsSummary ? { ...baseReport, constraints: constraintsSummary } : baseReport;

  const format = options.format || 'json';
  if (format === 'table') {
    const { pad, trunc } = await import('../../core/cli-format.js');
    console.log(`\n=== Token Analysis: ${target} ===`);
    console.log(`Value: ${report.value}`);
    console.log(`Raw: ${report.raw ?? 'N/A'}`);
    console.log(`Provenance: ${report.provenance}`);

    if (report.dependsOn && report.dependsOn.length > 0) {
      console.log(`\nDependencies (${report.dependsOn.length}):`);
      console.log(pad('TOKEN', 30) + pad('VALUE', 20) + 'TYPE');
      console.log('-'.repeat(70));
      report.dependsOn.forEach((depId: string) => {
        const dep = flat[depId] as any;
        if (dep) {
          console.log(
            pad(trunc(depId, 28), 30) + pad(trunc(String(dep.value), 18), 20) + (dep.type || 'unknown'),
          );
        }
      });
    }

    if (report.dependents && report.dependents.length > 0) {
      console.log(`\nDependents (${report.dependents.length}):`);
      console.log(pad('TOKEN', 30) + pad('VALUE', 20) + 'TYPE');
      console.log('-'.repeat(70));
      report.dependents.forEach((depId: string) => {
        const dep = flat[depId] as any;
        if (dep) {
          console.log(
            pad(trunc(depId, 28), 30) + pad(trunc(String(dep.value), 18), 20) + (dep.type || 'unknown'),
          );
        }
      });
    }

    if (report.refs && report.refs.length > 0) {
      console.log(`\nReferences: ${report.refs.join(', ')}`);
    }
    if (report.chain && report.chain.length > 0) {
      console.log(`\nReference Chain: ${report.chain.join(' -> ')}`);
    }
    if (constraintsSummary && constraintsSummary.length > 0) {
      console.log('\nConstraints (violations involving this token):');
      constraintsSummary.forEach((c) => {
        const where = c.where ? ` @ ${c.where}` : '';
        console.log(`- [${c.level}] ${c.ruleId}${where}: ${c.message}`);
      });
    }
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
}
