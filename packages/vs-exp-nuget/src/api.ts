import type { Credential } from './auth';

export interface DependencyGroup { targetFramework: string; dependencies: { id: string; range: string }[] }
export interface Catalog {
  version: string;
  authors?: string;
  description?: string;
  license?: string;
  licenseUrl?: string;
  projectUrl?: string;
  published?: string;
  tags?: string[];
  dependencyGroups: DependencyGroup[];
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, url: string) { super(`HTTP ${status}: ${url}`); this.status = status; }
}

export type Fetcher = (url: string) => Promise<Response>;

export function makeFetcher(cred?: Credential, log: (line: string) => void = () => {}): Fetcher {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cred) headers.Authorization = cred.header;
  return async (url) => {
    const r = await fetch(url, { headers });
    log(`GET ${url} -> ${r.status}`);
    return r;
  };
}

async function getJson(f: Fetcher, url: string): Promise<any> {
  const r = await f(url);
  if (!r.ok) throw new HttpError(r.status, url);
  return r.json();
}

const indexCache = new Map<string, Promise<any>>();

async function serviceIndex(f: Fetcher, source: string): Promise<any> {
  if (!indexCache.has(source)) {
    indexCache.set(source, getJson(f, source).catch((e) => { indexCache.delete(source); throw e; }));
  }
  return indexCache.get(source)!;
}

export function resource(index: any, ...types: string[]): string | undefined {
  for (const t of types) {
    const r = (index.resources ?? []).find((x: any) => x['@type'] === t);
    if (r) return String(r['@id']).replace(/\/?$/, '/');
  }
  return undefined;
}

export function toCatalog(entry: any): Catalog {
  return {
    version: entry.version,
    authors: entry.authors,
    description: entry.description,
    license: entry.licenseExpression || undefined,
    licenseUrl: entry.licenseUrl,
    projectUrl: entry.projectUrl,
    published: entry.published,
    tags: Array.isArray(entry.tags) ? entry.tags : entry.tags ? String(entry.tags).split(/[\s,]+/).filter(Boolean) : undefined,
    dependencyGroups: (entry.dependencyGroups ?? []).map((g: any) => ({
      targetFramework: g.targetFramework || 'Any',
      dependencies: (g.dependencies ?? []).map((d: any) => ({ id: d.id, range: d.range ?? '' })),
    })),
  };
}

/** Find the registration leaf for `version` in an index; fetches non-inlined pages lazily. */
export async function findCatalogEntry(f: Fetcher, index: any, version: string): Promise<any | undefined> {
  const v = version.toLowerCase();
  for (const page of index.items ?? []) {
    const lower = String(page.lower ?? '').toLowerCase(), upper = String(page.upper ?? '').toLowerCase();
    // cheap range guard; pages are ordered by semver, string compare is good enough to skip obvious misses
    if (lower && upper && (cmpVersion(v, lower) < 0 || cmpVersion(v, upper) > 0)) continue;
    const items = page.items ?? (await getJson(f, page['@id'])).items ?? [];
    const hit = items.find((i: any) => String(i.catalogEntry?.version).toLowerCase() === v);
    if (hit) return hit.catalogEntry;
  }
  return undefined;
}

export function cmpVersion(a: string, b: string): number {
  const pa = a.split('-'), pb = b.split('-');
  const na = pa[0].split('.').map(Number), nb = pb[0].split('.').map(Number);
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] ?? 0) - (nb[i] ?? 0);
    if (d) return d;
  }
  if (!pa[1] && pb[1]) return 1;
  if (pa[1] && !pb[1]) return -1;
  return (pa[1] ?? '').localeCompare(pb[1] ?? '');
}

export const Api = {
  async catalog(f: Fetcher, source: string, id: string, version: string): Promise<Catalog | undefined> {
    const idx = await serviceIndex(f, source);
    const base = resource(idx, 'RegistrationsBaseUrl/3.6.0', 'RegistrationsBaseUrl/Versioned', 'RegistrationsBaseUrl/3.4.0', 'RegistrationsBaseUrl');
    if (!base) return undefined;
    const reg = await getJson(f, `${base}${id.toLowerCase()}/index.json`);
    const entry = await findCatalogEntry(f, reg, version);
    return entry ? toCatalog(entry) : undefined;
  },

  async readme(f: Fetcher, source: string, id: string, version: string): Promise<string | undefined> {
    const idx = await serviceIndex(f, source);
    const tpl = (idx.resources ?? []).find((x: any) => String(x['@type']).startsWith('ReadmeUriTemplate'))?.['@id'];
    if (!tpl) return undefined;
    const r = await f(String(tpl).replace('{lower_id}', id.toLowerCase()).replace('{lower_version}', version.toLowerCase()));
    if (r.status === 404) return undefined;
    if (!r.ok) throw new HttpError(r.status, tpl);
    return r.text();
  },
};
