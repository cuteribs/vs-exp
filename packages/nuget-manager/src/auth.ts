export interface Credential { header: string }

export function basic(user: string, password: string): Credential {
  return { header: 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64') };
}

/** NuGet.Config <packageSourceCredentials>; ClearTextPassword only (DPAPI `Password` skipped). */
export function parseNuGetConfigCredentials(xml: string): Record<string, Credential> {
  const result: Record<string, Credential> = {};
  const block = /<packageSourceCredentials>([\s\S]*?)<\/packageSourceCredentials>/i.exec(xml)?.[1];
  if (!block) return result;
  const re = /<([^\s>\/]+)>([\s\S]*?)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    const name = unescapeKey(m[1]);
    const user = /key="Username"\s+value="([^"]*)"/i.exec(m[2])?.[1];
    const pwd = /key="ClearTextPassword"\s+value="([^"]*)"/i.exec(m[2])?.[1];
    if (user && pwd) result[name] = basic(user, pwd);
  }
  return result;
}

// NuGet escapes non-XML-name chars in source names as _xHHHH_
function unescapeKey(key: string): string {
  return key.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

export interface ProviderSpec { provider: 'microsoft' | 'github'; scopes: string[] }

const MS: ProviderSpec = { provider: 'microsoft', scopes: ['499b84ac-1321-427f-aa17-267ca6975798/.default'] };
const GH: ProviderSpec = { provider: 'github', scopes: ['read:packages'] };

export function providersFor(sourceUrl: string): ProviderSpec[] {
  const host = new URL(sourceUrl).hostname.toLowerCase();
  if (host === 'pkgs.dev.azure.com' || host.endsWith('.visualstudio.com')) return [MS];
  if (host === 'nuget.pkg.github.com') return [GH];
  return [MS, GH];
}

export function credentialFromSession(spec: ProviderSpec, session: { accessToken: string; account: { label: string } }): Credential {
  return spec.provider === 'github' ? basic(session.account.label, session.accessToken) : { header: `Bearer ${session.accessToken}` };
}
