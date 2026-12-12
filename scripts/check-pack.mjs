import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Test what an npm consumer gets, with no access to the checkout's node_modules.
const npm = process.env.npm_execpath;
assert(npm, 'Run via npm run check:pack after building');
const dir = mkdtempSync(join(tmpdir(), 'dcv-packed-'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const client = new Client({ name: 'dcv-pack-check', version: '1.0.0' });
try {
  const [pack] = JSON.parse(execFileSync(process.execPath, [
    npm, 'pack', '--json', '--ignore-scripts', '--pack-destination', dir,
  ], { encoding: 'utf8' }));
  assert.equal(pack.version, pkg.version);
  for (const path of ['server.json', 'mcp/index.js', 'cli/index.js', 'cli/order-file.js']) {
    assert(pack.files.some(file => file.path === path), 'Missing ' + path);
  }
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  execFileSync(process.execPath, [
    npm, 'install', '--ignore-scripts', '--no-fund', '--no-audit', join(dir, pack.filename),
  ], { cwd: dir, stdio: 'inherit' });
  const exec = [npm, 'exec', '--offline', '--yes', '--package', pkg.name, '--'];
  assert.equal(execFileSync(process.execPath, [...exec, 'dcv', '--version'],
    { cwd: dir, encoding: 'utf8' }).trim(), pkg.version);

  const transport = new StdioClientTransport({
    command: process.execPath, args: [...exec, 'dcv-mcp'], cwd: dir,
  });
  await client.connect(transport);
  assert.equal(client.getServerVersion()?.version, pkg.version);
  const names = (await client.listTools()).tools.map(t => t.name).sort();
  assert.deepEqual(names, ['explain', 'graph', 'list-constraints', 'suggest-fix', 'validate', 'why']);

  const args = { tokens: { a: { $value: '12px' }, b: { $value: '16px' } }, constraintsDir: dir };
  const path = join(dir, 'typography.order.json');
  writeFileSync(path, '{"order":[["a",">=","b"]]}');
  const violation = await client.callTool({ name: 'validate', arguments: args });
  assert.equal(violation.structuredContent?.violations[0].ruleId, 'monotonic');
  writeFileSync(path, '{');
  const broken = await client.callTool({ name: 'validate', arguments: args });
  assert.equal(broken.isError, true);
  assert.equal(broken.structuredContent?.error.code, 'invalid_config');
  console.log('Verified', pack.id, pack.entryCount, 'files, CLI, six MCP tools and order file handling');
} finally {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
}
