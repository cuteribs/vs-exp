import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { defaultPackVersion, expandUserSecretsId, isTestProject, launchProfiles, targetFrameworks } from '../src/csproj.ts';

test('targetFrameworks splits MSBuild property value', () => {
  assert.deepEqual(targetFrameworks('net8.0; net10.0;\r\n'), ['net8.0', 'net10.0']);
  assert.deepEqual(targetFrameworks('\n'), []);
});

test('isTestProject detects test SDK/package/property', () => {
  assert.equal(isTestProject('<PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.0.0" />'), true);
  assert.equal(isTestProject('<IsTestProject>true</IsTestProject>'), true);
  assert.equal(isTestProject('<Project Sdk="MSTest.Sdk/3.6.0">'), true);
  assert.equal(isTestProject('<Project Sdk="Microsoft.NET.Sdk"><PackageReference Include="xunit" /></Project>'), false);
});

test('defaultPackVersion falls back Version -> VersionPrefix -> 1.0.0', () => {
  assert.equal(defaultPackVersion('<Version>2.3.4</Version><VersionPrefix>9.9.9</VersionPrefix>'), '2.3.4');
  assert.equal(defaultPackVersion('<VersionPrefix>1.2.0</VersionPrefix>'), '1.2.0');
  assert.equal(defaultPackVersion('<Project />'), '1.0.0');
});

test('expandUserSecretsId expands $(MSBuildProjectName)', () => {
  assert.equal(expandUserSecretsId('$(MSBuildProjectName)', join('src', 'My.Api', 'My.Api.csproj')), 'My.Api');
  assert.equal(expandUserSecretsId('abc-123', 'x/y.csproj'), 'abc-123');
});

test('launchProfiles lists profile names', () => {
  const json = '{"profiles":{"http":{"commandName":"Project"},"IIS Express":{"commandName":"IISExpress"}}}';
  assert.deepEqual(launchProfiles(json), [
    { name: 'http', commandName: 'Project' },
    { name: 'IIS Express', commandName: 'IISExpress' },
  ]);
});
