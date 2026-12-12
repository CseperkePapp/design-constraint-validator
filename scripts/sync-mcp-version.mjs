import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

// npm has already updated package.json and the lockfile at the version hook.
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const server = JSON.parse(readFileSync('server.json', 'utf8'));
const packages = server.packages.filter(p => p.registryType === 'npm' && p.identifier === pkg.name);
if (server.name !== pkg.mcpName || packages.length !== 1) {
  throw new Error('Expected exactly one matching MCP npm package in server.json');
}
server.version = packages[0].version = pkg.version;
writeFileSync('server.json', JSON.stringify(server, null, 2) + '\n');

// Include the manifest in npm's version commit. Leave an untagged dry run unstaged.
if (existsSync('.git') && !['false', ''].includes(process.env.npm_config_git_tag_version)) {
  execFileSync('git', ['add', '--', 'server.json']);
}
