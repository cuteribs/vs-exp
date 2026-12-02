import * as vscode from 'vscode';
import * as path from 'node:path';
import * as os from 'node:os';
import { Credential, credentialFromSession, parseNuGetConfigCredentials, providersFor } from './auth';
import { Source } from './cli';

const cache = new Map<string, Credential | null>(); // source url -> credential (null = anonymous)

async function readIfExists(file: string): Promise<string | undefined> {
  try { return Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(file))).toString('utf8'); } catch { return undefined; }
}

async function fromNuGetConfig(projectDir: string, source: Source): Promise<Credential | undefined> {
  const files: string[] = [];
  for (let d = projectDir; ; d = path.dirname(d)) {
    files.push(path.join(d, 'nuget.config'), path.join(d, 'NuGet.Config'));
    if (path.dirname(d) === d) break;
  }
  files.push(process.platform === 'win32'
    ? path.join(process.env.APPDATA ?? os.homedir(), 'NuGet', 'NuGet.Config')
    : path.join(os.homedir(), '.nuget', 'NuGet', 'NuGet.Config'));
  for (const f of files) {
    const xml = await readIfExists(f);
    if (!xml) continue;
    const creds = parseNuGetConfigCredentials(xml);
    const hit = Object.entries(creds).find(([n]) => n.toLowerCase() === source.name.toLowerCase());
    if (hit) return hit[1];
  }
  return undefined;
}

async function fromVsCode(source: Source, createIfNone: boolean): Promise<Credential | undefined> {
  for (const spec of providersFor(source.url)) {
    try {
      const s = await vscode.authentication.getSession(spec.provider, spec.scopes, createIfNone ? { createIfNone: true } : { silent: true });
      if (s) return credentialFromSession(spec, s);
    } catch { /* provider unavailable or user cancelled */ }
    if (createIfNone) break; // one login prompt only
  }
  return undefined;
}

/** Resolution chain: NuGet.Config → logged-in VS Code account (silent) → anonymous. */
export async function getCredential(projectDir: string, source: Source): Promise<Credential | undefined> {
  if (cache.has(source.url)) return cache.get(source.url) ?? undefined;
  const cred = (await fromNuGetConfig(projectDir, source)) ?? (await fromVsCode(source, false));
  cache.set(source.url, cred ?? null);
  return cred;
}

/** Called after a 401/403: drop cache and prompt a login once. */
export async function retryCredential(source: Source): Promise<Credential | undefined> {
  cache.delete(source.url);
  const cred = await fromVsCode(source, true);
  if (cred) cache.set(source.url, cred);
  return cred;
}
