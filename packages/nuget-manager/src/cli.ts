import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

export interface SearchItem {
  id: string;
  version: string;
  description?: string;
  owners?: string;
  totalDownloads?: number;
  vulnerable?: boolean;
  deprecation?: string;
  projectUrl?: string;
  sourceName?: string;
}

export interface Source { name: string; url: string }

export interface InstalledPackage {
  id: string;
  requestedVersion?: string;
  resolvedVersion: string;
  latestVersion?: string;
  vulnerabilities: { severity: string; advisoryurl: string }[];
  frameworks: string[];
}

export interface Installed { topLevel: InstalledPackage[]; transitive: InstalledPackage[] }

// Injected by extension.ts so this module stays vscode-free (and unit-testable).
let log: (line: string) => void = () => {};
export function setLogger(fn: (line: string) => void) { log = fn; }

export function dotnet(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    log(`> dotnet ${args.join(' ')}  (cwd: ${cwd})`);
    const started = Date.now();
    execFile('dotnet', args, { cwd, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: 'en', DOTNET_NOLOGO: '1' } }, (err, stdout, stderr) => {
      if (stdout.trim()) log(stdout.trimEnd());
      if (stderr.trim()) log(stderr.trimEnd());
      log(`[${Date.now() - started} ms] dotnet ${args.slice(0, 3).join(' ')}${err ? ` -> exit code ${err.code ?? '?'}` : ''}`);
      if (err) {
        const msg = /401|unauthorized/i.test(stderr + stdout)
          ? `Authentication required. Run once in a terminal: dotnet package search x --source <url> --interactive`
          : (stderr || stdout || err.message).trim();
        reject(new Error(msg));
      } else resolve(stdout);
    });
  });
}

// `dotnet` sometimes prints a line of warnings before the JSON; cut from the first `{`
function parseJson(out: string): any {
  return JSON.parse(out.slice(out.indexOf('{')));
}

export function parseSearch(out: string): SearchItem[] {
  const result = parseJson(out);
  const items: SearchItem[] = [];
  for (const r of result.searchResult ?? []) {
    for (const p of r.packages ?? []) {
      items.push({
        id: p.id,
        version: p.latestVersion ?? p.version,
        description: p.description,
        owners: p.owners,
        totalDownloads: p.totalDownloads,
        vulnerable: p.vulnerable,
        deprecation: p.deprecation,
        projectUrl: p.projectUrl,
        sourceName: r.sourceName,
      });
    }
  }
  return items;
}

export function parseSources(out: string): Source[] {
  const sources: Source[] = [];
  const lines = out.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    const m = /^\s*\d+\.\s+(.+?)\s+\[Enabled\]\s*$/.exec(lines[i]);
    const url = lines[i + 1].trim();
    if (m && /^https?:\/\//i.test(url)) sources.push({ name: m[1], url });
  }
  return sources;
}

export function parseGlobalPackagesPath(out: string): string | undefined {
  return /global-packages:\s*(.+)/.exec(out)?.[1].trim();
}

export function parseNuspecDescription(xml: string): string | undefined {
  return /<description>([\s\S]*?)<\/description>/i.exec(xml)?.[1].trim();
}

const AUDIT_SEVERITY: Record<string, string> = { NU1901: 'Low', NU1902: 'Moderate', NU1903: 'High', NU1904: 'Critical' };

/** Direct + transitive packages straight from obj/project.assets.json — no process spawn (this is what VS does).
 *  Restore's NuGetAudit writes NU1901–NU1904 into `logs[]`; `auditedAll` says whether that covered transitive packages too. */
export function parseAssets(json: string): Installed & { auditedAll: boolean } {
  const a = JSON.parse(json);
  const top = new Map<string, InstalledPackage>();
  const trans = new Map<string, InstalledPackage>();
  for (const [targetKey, target] of Object.entries<any>(a.targets ?? {})) {
    const fw = targetKey.split('/')[0]; // "net8.0" or "net8.0/win-x64"
    const direct = new Map<string, string>();
    for (const dep of a.projectFileDependencyGroups?.[fw] ?? []) {
      const [id, , ver] = String(dep).split(' '); // "Newtonsoft.Json >= 12.0.1"
      direct.set(id.toLowerCase(), ver);
    }
    for (const [libKey, lib] of Object.entries<any>(target)) {
      if (lib.type !== 'package') continue;
      const [id, resolvedVersion] = libKey.split('/');
      const key = id.toLowerCase();
      const bucket = direct.has(key) ? top : trans;
      const cur = bucket.get(key) ?? { id, requestedVersion: direct.get(key), resolvedVersion, vulnerabilities: [], frameworks: [] };
      if (!cur.frameworks.includes(fw)) cur.frameworks.push(fw);
      bucket.set(key, cur);
    }
  }
  for (const l of a.logs ?? []) {
    const severity = AUDIT_SEVERITY[l.code];
    const pkg = severity && (top.get(String(l.libraryId).toLowerCase()) ?? trans.get(String(l.libraryId).toLowerCase()));
    const advisoryurl = /https?:\/\/\S+/.exec(l.message ?? '')?.[0] ?? '';
    if (pkg && !pkg.vulnerabilities.some((v) => v.advisoryurl === advisoryurl)) pkg.vulnerabilities.push({ severity, advisoryurl });
  }
  const audit = a.project?.restore?.restoreAuditProperties ?? {};
  const auditedAll = String(audit.enableAudit ?? 'true') !== 'false' && audit.auditMode === 'all';
  return { topLevel: sortPkgs(top), transitive: sortPkgs(trans), auditedAll };
}

const sortPkgs = (m: Map<string, InstalledPackage>) => [...m.values()].sort((a, b) => a.id.localeCompare(b.id));
const EMPTY: Installed = { topLevel: [], transitive: [] };

/** Overlay `dotnet list package` outputs (plain / --outdated / --vulnerable) onto a base list, merged by package id. */
export function mergeInstalled(base: Installed = EMPTY, ...outs: string[]): Installed {
  const top = new Map(base.topLevel.map((p) => [p.id.toLowerCase(), { ...p, vulnerabilities: [...p.vulnerabilities], frameworks: [...p.frameworks] }]));
  const trans = new Map(base.transitive.map((p) => [p.id.toLowerCase(), { ...p, vulnerabilities: [...p.vulnerabilities], frameworks: [...p.frameworks] }]));
  for (const out of outs) {
    for (const proj of parseJson(out).projects ?? []) {
      for (const fw of proj.frameworks ?? []) {
        for (const [bucket, list] of [[top, fw.topLevelPackages], [trans, fw.transitivePackages]] as const) {
          for (const p of list ?? []) {
            const key = p.id.toLowerCase();
            const cur: InstalledPackage = bucket.get(key) ?? { id: p.id, resolvedVersion: p.resolvedVersion, vulnerabilities: [], frameworks: [] };
            cur.requestedVersion ??= p.requestedVersion;
            cur.latestVersion ??= p.latestVersion;
            if (p.vulnerabilities?.length && !cur.vulnerabilities.length) cur.vulnerabilities = p.vulnerabilities;
            if (!cur.frameworks.includes(fw.framework)) cur.frameworks.push(fw.framework);
            bucket.set(key, cur);
          }
        }
      }
    }
  }
  return { topLevel: sortPkgs(top), transitive: sortPkgs(trans) };
}

export const Cli = {
  // source undefined → no --source → the CLI queries every enabled source ("All")
  async search(cwd: string, query: string, source: string | undefined, prerelease: boolean, skip: number, take = 50): Promise<SearchItem[]> {
    const args = ['package', 'search', query || '', ...srcArg(source), '--format', 'json', '--verbosity', 'detailed', '--take', String(take), '--skip', String(skip)];
    if (prerelease) args.push('--prerelease');
    return parseSearch(await dotnet(args, cwd));
  },

  async versions(cwd: string, id: string, source: string | undefined, prerelease: boolean): Promise<{ version: string; vulnerable?: boolean; sourceName?: string }[]> {
    const args = ['package', 'search', id, '--exact-match', ...srcArg(source), '--format', 'json', '--verbosity', 'detailed', '--take', '1000'];
    if (prerelease) args.push('--prerelease');
    const items = parseSearch(await dotnet(args, cwd));
    const seen = new Set<string>(); // same version may come from several sources
    return items
      .filter((i) => i.id.toLowerCase() === id.toLowerCase() && !seen.has(i.version) && seen.add(i.version))
      .map((i) => ({ version: i.version, vulnerable: i.vulnerable, sourceName: i.sourceName }))
      .reverse();
  },

  async sources(cwd: string): Promise<Source[]> {
    return parseSources(await dotnet(['nuget', 'list', 'source'], cwd));
  },

  // Base list + vulnerabilities come from obj/project.assets.json (instant; restore already ran NuGetAudit).
  // Falls back to `dotnet list package` when the assets file is missing or audit didn't cover transitive packages.
  // --outdated is top-level only (transitive updates aren't actionable) and hits the network per package,
  // so the base list is handed to onPartial first and the enriched result follows.
  async installed(csproj: string, prerelease: boolean, source?: string, onPartial?: (i: Installed) => void): Promise<Installed> {
    const cwd = path.dirname(csproj);
    const base = ['list', csproj, 'package', '--format', 'json'];
    const src = source ? ['--source', source] : [];
    const assets = path.join(cwd, 'obj', 'project.assets.json');
    let plain: Installed, auditedAll = false;
    try {
      ({ auditedAll, ...plain } = parseAssets(await readFile(assets, 'utf8')));
      log(`read ${assets} (audit covers all: ${auditedAll})`);
    } catch {
      plain = mergeInstalled(EMPTY, await dotnet([...base, '--include-transitive'], cwd));
    }
    onPartial?.(plain);
    const [outdated, vulnerable] = await Promise.all([
      dotnet([...base, '--outdated', ...src, ...(prerelease ? ['--include-prerelease'] : [])], cwd).catch(() => ''),
      auditedAll ? '{}' : dotnet([...base, '--vulnerable', '--include-transitive', ...src], cwd).catch(() => '{}'),
    ]);
    const merged = mergeInstalled(plain, outdated || '{}', vulnerable);
    // --outdated only lists packages with a newer version; the rest are up to date (only when the command succeeded)
    if (outdated) for (const p of merged.topLevel) p.latestVersion ??= p.resolvedVersion;
    return merged;
  },

  async globalPackagesPath(cwd: string): Promise<string | undefined> {
    return parseGlobalPackagesPath(await dotnet(['nuget', 'locals', 'global-packages', '--list'], cwd));
  },

  add(csproj: string, id: string, version: string, source: string | undefined): Promise<string> {
    return dotnet(['add', csproj, 'package', id, '--version', version, ...srcArg(source)], path.dirname(csproj));
  },
};

const srcArg = (source?: string) => (source ? ['--source', source] : []);
