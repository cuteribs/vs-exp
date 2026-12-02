import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cmpVersion, findCatalogEntry, resource, toCatalog } from '../src/api.ts';

test('resource picks first matching type and normalises trailing slash', () => {
  const idx = { resources: [{ '@type': 'RegistrationsBaseUrl', '@id': 'https://x/r1' }, { '@type': 'RegistrationsBaseUrl/3.6.0', '@id': 'https://x/r2/' }] };
  assert.equal(resource(idx, 'RegistrationsBaseUrl/3.6.0', 'RegistrationsBaseUrl'), 'https://x/r2/');
  assert.equal(resource(idx, 'Nope', 'RegistrationsBaseUrl'), 'https://x/r1/');
});

test('toCatalog maps dependencyGroups, handles missing dependencies and string tags', () => {
  const c = toCatalog({
    version: '4.4.1', authors: 'A', licenseExpression: 'Apache-2.0', tags: 'serilog logging',
    dependencyGroups: [
      { targetFramework: 'net10.0' },
      { targetFramework: '.NETFramework4.6.2', dependencies: [{ id: 'System.ValueTuple', range: '[4.5.0, )' }] },
    ],
  });
  assert.deepEqual(c.tags, ['serilog', 'logging']);
  assert.deepEqual(c.dependencyGroups, [
    { targetFramework: 'net10.0', dependencies: [] },
    { targetFramework: '.NETFramework4.6.2', dependencies: [{ id: 'System.ValueTuple', range: '[4.5.0, )' }] },
  ]);
});

test('findCatalogEntry fetches non-inlined page only when version in range', async () => {
  const fetched: string[] = [];
  const f = async (url: string) => { fetched.push(url); return new Response(JSON.stringify({ items: [{ catalogEntry: { version: '2.0.0' } }] })); };
  const index = { items: [
    { '@id': 'p1', lower: '1.0.0', upper: '1.9.0' },
    { '@id': 'p2', lower: '2.0.0', upper: '2.5.0' },
  ] };
  const e = await findCatalogEntry(f as any, index, '2.0.0');
  assert.equal(e.version, '2.0.0');
  assert.deepEqual(fetched, ['p2']);
});

test('cmpVersion orders numerics and prerelease', () => {
  assert.ok(cmpVersion('1.10.0', '1.9.0') > 0);
  assert.ok(cmpVersion('2.0.0-beta', '2.0.0') < 0);
  assert.equal(cmpVersion('1.0', '1.0.0'), 0);
});
