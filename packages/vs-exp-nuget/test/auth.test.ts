import { test } from 'node:test';
import assert from 'node:assert/strict';
import { credentialFromSession, parseNuGetConfigCredentials, providersFor } from '../src/auth.ts';

test('parseNuGetConfigCredentials reads ClearTextPassword, skips DPAPI Password, unescapes names', () => {
  const xml = `<configuration>
  <packageSourceCredentials>
    <MyFeed>
      <add key="Username" value="user" />
      <add key="ClearTextPassword" value="pat123" />
    </MyFeed>
    <Encrypted>
      <add key="Username" value="user" />
      <add key="Password" value="AQAAAN..." />
    </Encrypted>
    <Feed_x0020_With_x0020_Spaces>
      <add key="Username" value="u" />
      <add key="ClearTextPassword" value="p" />
    </Feed_x0020_With_x0020_Spaces>
  </packageSourceCredentials>
</configuration>`;
  const creds = parseNuGetConfigCredentials(xml);
  assert.deepEqual(Object.keys(creds).sort(), ['Feed With Spaces', 'MyFeed']);
  assert.equal(creds.MyFeed.header, 'Basic ' + Buffer.from('user:pat123').toString('base64'));
});

test('providersFor maps host to auth provider', () => {
  assert.deepEqual(providersFor('https://pkgs.dev.azure.com/org/_packaging/f/nuget/v3/index.json').map((p) => p.provider), ['microsoft']);
  assert.deepEqual(providersFor('https://org.visualstudio.com/_packaging/f/nuget/v3/index.json').map((p) => p.provider), ['microsoft']);
  assert.deepEqual(providersFor('https://nuget.pkg.github.com/org/index.json').map((p) => p.provider), ['github']);
  assert.deepEqual(providersFor('https://private.example.com/v3/index.json').map((p) => p.provider), ['microsoft', 'github']);
});

test('credentialFromSession: bearer for microsoft, basic for github', () => {
  const session = { accessToken: 'tok', account: { label: 'octocat' } };
  assert.equal(credentialFromSession({ provider: 'microsoft', scopes: [] }, session).header, 'Bearer tok');
  assert.equal(credentialFromSession({ provider: 'github', scopes: [] }, session).header, 'Basic ' + Buffer.from('octocat:tok').toString('base64'));
});
