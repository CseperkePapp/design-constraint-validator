import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createDcvMcpServer } from '../mcp/index.js';

function readJson(relPath: string): any {
  return JSON.parse(readFileSync(path.join(process.cwd(), relPath), 'utf8'));
}

describe('release metadata', () => {
  it('keeps the MCP server manifest aligned with package metadata', () => {
    const pkg = readJson('package.json');
    const server = readJson('server.json');

    const lock = readJson('package-lock.json');
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
    expect(server.name).toBe(pkg.mcpName);
    expect(server.version).toBe(pkg.version);
    expect(server.packages).toHaveLength(1);
    expect(server.packages[0].identifier).toBe(pkg.name);
    expect(server.packages[0].version).toBe(pkg.version);
  });

  it('synchronizes the server and its npm package at version time', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dcv-version-'));
    try {
      const pkg = readJson('package.json');
      pkg.version = '9.8.7-test.1';
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));
      const original = readJson('server.json');
      writeFileSync(path.join(dir, 'server.json'), JSON.stringify(original));
      execFileSync(process.execPath, [path.resolve('scripts/sync-mcp-version.mjs')], { cwd: dir });
      expect(JSON.parse(readFileSync(path.join(dir, 'server.json'), 'utf8'))).toEqual({
        ...original, version: pkg.version, packages: [{ ...original.packages[0], version: pkg.version }],
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('reports the package version in the MCP server handshake metadata', () => {
    const pkg = readJson('package.json');
    const mcpServer = createDcvMcpServer() as unknown as { server: { _serverInfo: { version: string } } };

    expect(mcpServer.server._serverInfo.version).toBe(pkg.version);
  });
});
