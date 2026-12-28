import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseAuditReport, parseOutdatedReport } from './dependency-health-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(root, '.dependency-health');
const npmCli = process.env.npm_execpath;
const npmCommand = npmCli ? process.execPath : process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npm';

const scopes = [
  { name: 'root', label: 'Root web/server', cwd: root, packagePath: path.join(root, 'package.json') },
  { name: 'api', label: 'Vercel API', cwd: path.join(root, 'api'), packagePath: path.join(root, 'api', 'package.json') },
  { name: 'desktop', label: 'Windows desktop', cwd: path.join(root, 'desktop'), packagePath: path.join(root, 'desktop', 'package.json') },
];

function runNpm(args, cwd) {
  // The only argument lists are fixed read-only npm audit/outdated commands below.
  const commandArgs = npmCli ? [npmCli, ...args] : process.platform === 'win32' ? ['/d', '/s', '/c', 'npm ' + args.join(' ')] : args;
  return spawnSync(npmCommand, commandArgs, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      NO_UPDATE_NOTIFIER: '1',
      npm_config_update_notifier: 'false',
      npm_config_fund: 'false',
    },
    maxBuffer: 10 * 1024 * 1024,
    timeout: 120_000,
  });
}

function semverParts(value) {
  const match = String(value ?? '').match(/v?(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : null;
}

function updateKind(current, latest) {
  const a = semverParts(current);
  const b = semverParts(latest);
  if (!a || !b) return 'unknown';
  if (b[0] !== a[0]) return 'major';
  if (b[1] !== a[1]) return 'minor';
  if (b[2] !== a[2]) return 'patch';
  return 'current';
}

function escapeCell(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

async function getLatestNodeStatus(expectedMajor) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('https://nodejs.org/dist/index.json', {
      headers: { 'User-Agent': 'MyFinHub-dependency-health' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Node release index returned HTTP ' + response.status);
    const releases = await response.json();
    if (!Array.isArray(releases)) throw new Error('Invalid Node release index.');
    const valid = releases.filter(entry => typeof entry?.version === 'string' && /^v\d+\.\d+\.\d+$/.test(entry.version));
    const expected = valid.find((entry) => semverParts(entry.version)?.[0] === expectedMajor);
    const latestLts = valid.find((entry) => typeof entry.lts === 'string' && entry.lts.trim());
    if (!expected || !latestLts) throw new Error('Node release index lacks required runtime/LTS evidence.');
    return {
      latestExpectedMajor: expected?.version ?? null,
      latestLts: latestLts?.version ?? null,
      latestLtsName: latestLts?.lts ?? null,
      latestLtsMajor: semverParts(latestLts?.version)?.[0] ?? null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

await mkdir(outputDir, { recursive: true });

const generatedAt = new Date().toISOString();
const nvmrc = (await readFile(path.join(root, '.nvmrc'), 'utf8')).trim();
const expectedMajor = Number.parseInt(nvmrc, 10);
const rootPackage = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const apiPackage = JSON.parse(await readFile(path.join(root, 'api', 'package.json'), 'utf8'));

const report = {
  generatedAt,
  attentionRequired: false,
  errors: [],
  node: {
    nvmrc,
    processVersion: process.version,
    rootEngine: rootPackage.engines?.node ?? null,
    apiEngine: apiPackage.engines?.node ?? null,
    latestExpectedMajor: null,
    latestLts: null,
    latestLtsName: null,
    latestLtsMajor: null,
  },
  scopes: [],
};

const runtimeMajor = semverParts(process.version)?.[0] ?? null;
if (!Number.isInteger(expectedMajor)) {
  report.errors.push('Invalid .nvmrc value: ' + nvmrc);
  report.attentionRequired = true;
}
if (runtimeMajor !== expectedMajor) {
  report.errors.push('Workflow runtime ' + process.version + ' does not match .nvmrc major ' + expectedMajor + '.');
  report.attentionRequired = true;
}
if (rootPackage.engines?.node !== expectedMajor + '.x') {
  report.errors.push('Root package engine ' + (rootPackage.engines?.node ?? 'missing') + ' does not match ' + expectedMajor + '.x.');
  report.attentionRequired = true;
}
if (apiPackage.engines?.node !== expectedMajor + '.x') {
  report.errors.push('API package engine ' + (apiPackage.engines?.node ?? 'missing') + ' does not match ' + expectedMajor + '.x.');
  report.attentionRequired = true;
}

try {
  Object.assign(report.node, await getLatestNodeStatus(expectedMajor));
  if (report.node.latestLtsMajor && report.node.latestLtsMajor > expectedMajor) {
    report.attentionRequired = true;
  }
} catch (error) {
  report.errors.push('Unable to query Node.js releases: ' + (error instanceof Error ? error.message : String(error)));
  report.attentionRequired = true;
}

for (const scope of scopes) {
  const pkg = JSON.parse(await readFile(scope.packagePath, 'utf8'));
  const declared = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);

  const outdatedRun = runNpm(['outdated', '--json', '--long'], scope.cwd);
  let updates = null;
  try {
    updates = Object.entries(parseOutdatedReport(outdatedRun))
      .filter(([name]) => declared.has(name))
      .map(([name, info]) => ({
        name,
        current: info.current,
        wanted: info.wanted,
        latest: info.latest,
        kind: updateKind(info.current, info.latest),
        packageType: info.packageType ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    report.errors.push(scope.label + ': npm outdated not verified: ' + error.message);
  }

  const auditRun = runNpm(['audit', '--json', '--audit-level=high'], scope.cwd);
  let vulnerabilities = null;
  try {
    vulnerabilities = parseAuditReport(auditRun);
  } catch (error) {
    report.errors.push(scope.label + ': npm audit not verified: ' + error.message);
  }

  if (updates?.length > 0 || vulnerabilities?.high > 0 || vulnerabilities?.critical > 0) {
    report.attentionRequired = true;
  }

  report.scopes.push({
    name: scope.name,
    label: scope.label,
    updates,
    vulnerabilities,
  });
}

if (report.errors.length > 0) report.attentionRequired = true;

const lines = [
  '# MyFinHub dependency/runtime health',
  '',
  'Generated: ' + generatedAt,
  '',
  '> Informational, read-only check. No dependency manifests, lockfiles, source files, releases, deployments, or databases were modified.',
  '',
  '**Result:** ' + (report.attentionRequired ? 'ATTENTION REQUIRED' : 'CLEAN'),
  '',
  '## Node.js runtime',
  '',
  '| Check | Value |',
  '| --- | --- |',
  '| Repository baseline | ' + escapeCell(expectedMajor + '.x') + ' |',
  '| Workflow runtime | ' + escapeCell(process.version) + ' |',
  '| Root engine | ' + escapeCell(report.node.rootEngine) + ' |',
  '| API engine | ' + escapeCell(report.node.apiEngine) + ' |',
  '| Latest ' + expectedMajor + '.x release | ' + escapeCell(report.node.latestExpectedMajor) + ' |',
  '| Latest LTS | ' + escapeCell(report.node.latestLts ? report.node.latestLts + ' (' + (report.node.latestLtsName ?? 'LTS') + ')' : null) + ' |',
  '',
];

if (report.node.latestLtsMajor && report.node.latestLtsMajor > expectedMajor) {
  lines.push('A newer Node.js LTS major (' + report.node.latestLtsMajor + ') is available and requires an explicit compatibility review.');
  lines.push('');
}

for (const scope of report.scopes) {
  lines.push('## ' + scope.label);
  lines.push('');
  if (scope.updates === null) {
    lines.push('Direct dependency updates: NOT VERIFIED.');
  } else if (scope.updates.length === 0) {
    lines.push('No direct dependency updates detected.');
  } else {
    lines.push('| Package | Current | Wanted | Latest | Change |');
    lines.push('| --- | ---: | ---: | ---: | --- |');
    for (const item of scope.updates) {
      lines.push('| ' + escapeCell(item.name) + ' | ' + escapeCell(item.current) + ' | ' + escapeCell(item.wanted) + ' | ' + escapeCell(item.latest) + ' | ' + escapeCell(item.kind) + ' |');
    }
  }
  lines.push('');
  lines.push(scope.vulnerabilities === null ? 'Security audit: NOT VERIFIED.' : 'Security audit: ' + scope.vulnerabilities.critical + ' critical · ' + scope.vulnerabilities.high + ' high · ' + scope.vulnerabilities.moderate + ' moderate · ' + scope.vulnerabilities.low + ' low.');
  lines.push('');
}

if (report.errors.length > 0) {
  lines.push('## Check errors');
  lines.push('');
  for (const error of report.errors) lines.push('- ' + error);
  lines.push('');
}

lines.push('Major-version updates are review candidates only; this workflow never applies them.');
lines.push('');

await writeFile(path.join(outputDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
await writeFile(path.join(outputDir, 'report.md'), lines.join('\n') + '\n', 'utf8');

console.log(lines.join('\n'));
process.exitCode = report.errors.length > 0 ? 2 : report.attentionRequired ? 1 : 0;
