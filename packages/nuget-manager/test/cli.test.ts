import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeInstalled, parseAssets, parseGlobalPackagesPath, parseNuspecDescription, parseSearch, parseSources } from '../src/cli.ts';

test('parseSearch flattens multi-source results, latestVersion or version', () => {
  const out = JSON.stringify({
    version: 2, problems: [],
    searchResult: [
      { sourceName: 'private', packages: [] },
      { sourceName: 'nuget.org', packages: [
        { id: 'Serilog', latestVersion: '4.4.1', totalDownloads: 371, owners: 'serilog', description: 'Simple logging', projectUrl: 'https://serilog.net/' },
        { id: 'Serilog', version: '0.1.6' },
      ] },
    ],
  });
  assert.deepEqual(parseSearch('warn: something\n' + out).map((p) => [p.id, p.version, p.owners]), [['Serilog', '4.4.1', 'serilog'], ['Serilog', '0.1.6', undefined]]);
});

test('parseSources keeps enabled http sources only', () => {
  const out = `Registered Sources:
  1.  nuget.org [Enabled]
      https://api.nuget.org/v3/index.json
  2.  Local Feed [Disabled]
      https://example.com/v3/index.json
  3.  folder [Enabled]
      C:\\packages
  4.  Veracity.DataWorkbench [Enabled]
      https://pkgs.dev.azure.com/org/_packaging/Feed/nuget/v3/index.json
`;
  assert.deepEqual(parseSources(out), [
    { name: 'nuget.org', url: 'https://api.nuget.org/v3/index.json' },
    { name: 'Veracity.DataWorkbench', url: 'https://pkgs.dev.azure.com/org/_packaging/Feed/nuget/v3/index.json' },
  ]);
});

test('mergeInstalled overlays plain/outdated/vulnerable onto base by id across frameworks', () => {
  const proj = (fw: string, top: any[], trans: any[] = []) => JSON.stringify({ version: 1, projects: [{ path: 'x.csproj', frameworks: [{ framework: fw, topLevelPackages: top, transitivePackages: trans }] }] });
  const plain = proj('net8.0', [{ id: 'Newtonsoft.Json', requestedVersion: '12.0.1', resolvedVersion: '12.0.1' }], [{ id: 'System.Memory', resolvedVersion: '4.5.0' }]);
  const outdated = proj('net8.0', [{ id: 'Newtonsoft.Json', requestedVersion: '12.0.1', resolvedVersion: '12.0.1', latestVersion: '13.0.4' }]);
  const vuln = proj('net8.0', [{ id: 'Newtonsoft.Json', resolvedVersion: '12.0.1', vulnerabilities: [{ severity: 'High', advisoryurl: 'https://x' }] }]);
  const r = mergeInstalled(undefined, plain, outdated, vuln);
  assert.equal(r.topLevel.length, 1);
  assert.deepEqual(r.topLevel[0], { id: 'Newtonsoft.Json', requestedVersion: '12.0.1', resolvedVersion: '12.0.1', latestVersion: '13.0.4', vulnerabilities: [{ severity: 'High', advisoryurl: 'https://x' }], frameworks: ['net8.0'] });
  assert.deepEqual(r.transitive.map((p) => p.id), ['System.Memory']);
  // outdated/vulnerable may fail → '{}' must be tolerated; base must not be mutated
  const base = mergeInstalled(undefined, plain);
  assert.equal(mergeInstalled(base, outdated, '{}').topLevel[0].latestVersion, '13.0.4');
  assert.equal(base.topLevel[0].latestVersion, undefined);
});

test('parseAssets splits direct/transitive per target framework and maps NuGetAudit logs', () => {
  const assets = JSON.stringify({
    targets: {
      'net8.0': { 'Newtonsoft.Json/12.0.1': { type: 'package' }, 'Serilog/4.2.0': { type: 'package' }, 'Other/1.0.0': { type: 'project' } },
      'net10.0/win-x64': { 'Newtonsoft.Json/12.0.1': { type: 'package' } },
    },
    projectFileDependencyGroups: { 'net8.0': ['Newtonsoft.Json >= 12.0.1'], 'net10.0': ['Newtonsoft.Json >= 12.0.1'] },
    logs: [
      { code: 'NU1903', libraryId: 'Newtonsoft.Json', message: "Package 'Newtonsoft.Json' 12.0.1 has a known high severity vulnerability, https://github.com/advisories/GHSA-5crp-9r3c-p9vr", targetGraphs: ['net8.0'] },
      { code: 'NU1903', libraryId: 'Newtonsoft.Json', message: "Package 'Newtonsoft.Json' 12.0.1 has a known high severity vulnerability, https://github.com/advisories/GHSA-5crp-9r3c-p9vr", targetGraphs: ['net10.0'] },
      { code: 'NU1603', libraryId: 'Serilog', message: 'unrelated warning' },
    ],
    project: { restore: { restoreAuditProperties: { enableAudit: 'true', auditLevel: 'low', auditMode: 'all' } } },
  });
  const r = parseAssets(assets);
  assert.deepEqual(r.topLevel, [{ id: 'Newtonsoft.Json', requestedVersion: '12.0.1', resolvedVersion: '12.0.1', vulnerabilities: [{ severity: 'High', advisoryurl: 'https://github.com/advisories/GHSA-5crp-9r3c-p9vr' }], frameworks: ['net8.0', 'net10.0'] }]);
  assert.deepEqual(r.transitive.map((p) => [p.id, p.vulnerabilities.length]), [['Serilog', 0]]);
  assert.equal(r.auditedAll, true);
  assert.equal(parseAssets('{"project":{"restore":{"restoreAuditProperties":{"auditMode":"direct"}}}}').auditedAll, false);
});

test('parseGlobalPackagesPath / parseNuspecDescription', () => {
  assert.equal(parseGlobalPackagesPath('global-packages: C:\\Users\\me\\.nuget\\packages\\\r\n'), 'C:\\Users\\me\\.nuget\\packages\\');
  assert.equal(parseNuspecDescription('<package><metadata><description>\n  Hello\n</description></metadata></package>'), 'Hello');
});
