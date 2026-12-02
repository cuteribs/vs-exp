import * as vscode from 'vscode';
import * as path from 'node:path';
import { Cli, Installed, InstalledPackage, Source, parseNuspecDescription } from './cli';
import { Api, HttpError, makeFetcher } from './api';
import { getCredential, retryCredential } from './credentials';

export const output = vscode.window.createOutputChannel('VS Experience for NuGet');
export const ALL_SOURCES = '*';
const real = (source: string) => (source === ALL_SOURCES ? undefined : source);

const panels = new Map<string, NuGetPanel>();

export function openPanel(context: vscode.ExtensionContext, csproj: string) {
  const existing = panels.get(csproj);
  if (existing) return existing.panel.reveal();
  panels.set(csproj, new NuGetPanel(context, csproj));
}

class NuGetPanel {
  readonly panel: vscode.WebviewPanel;
  private readonly cwd: string;
  private readonly project: string;
  private sources: Source[] = [];
  private installedCache = new Map<string, Installed>(); // key: source|prerelease
  private readonly searchCache = new Map<string, Promise<unknown>>();
  private readonly versionsCache = new Map<string, Promise<{ version: string; vulnerable?: boolean; sourceName?: string }[]>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext, private readonly csproj: string) {
    this.cwd = path.dirname(csproj);
    this.project = path.basename(csproj, '.csproj');
    this.panel = vscode.window.createWebviewPanel('nugetManager', `NuGet: ${this.project}`, vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'dist')],
    });
    this.panel.iconPath = new vscode.ThemeIcon('package');
    this.panel.webview.html = this.html();
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m), undefined, this.disposables);
    this.panel.onDidDispose(() => { panels.delete(csproj); this.disposables.forEach((d) => d.dispose()); });
  }

  private post(msg: unknown) { void this.panel.webview.postMessage(msg); }

  private async onMessage(m: any) {
    try {
      switch (m.type) {
        case 'init': return this.init();
        case 'search': return this.search(m);
        case 'installed': return this.installed(m);
        case 'details': return this.details(m);
        case 'install': return this.install(m);
        case 'openExternal': return vscode.env.openExternal(vscode.Uri.parse(m.url));
      }
    } catch (e: any) {
      this.post({ type: 'error', message: e?.message ?? String(e), requestId: m.requestId });
    }
  }

  private async init() {
    this.sources = await Cli.sources(this.cwd);
    const selected = this.sources.find((s) => /api\.nuget\.org/i.test(s.url)) ?? this.sources[0];
    this.post({ type: 'state', project: this.project, sources: this.sources, selectedSource: selected?.url });
  }

  private async search(m: { query: string; prerelease: boolean; source: string; skip: number; requestId: number }) {
    const key = JSON.stringify([m.source, m.query, m.prerelease, m.skip]);
    if (!this.searchCache.has(key)) {
      this.searchCache.set(key, Cli.search(this.cwd, m.query, real(m.source), m.prerelease, m.skip).catch((e) => { this.searchCache.delete(key); throw e; }));
    }
    const items = (await this.searchCache.get(key)) as any[];
    this.post({ type: 'searchResult', items, hasMore: items.length >= 50, skip: m.skip, requestId: m.requestId });
  }

  private async installed(m: { prerelease: boolean; source: string; force?: boolean; requestId: number }) {
    const key = `${m.source}|${m.prerelease}`;
    if (m.force) this.installedCache.clear();
    if (!this.installedCache.has(key)) {
      const data = await Cli.installed(this.csproj, m.prerelease, real(m.source), async (partial) => {
        await this.fillDescriptions([...partial.topLevel, ...partial.transitive]);
        if (!this.installedCache.has(key)) this.post({ type: 'installedResult', ...partial, partial: true, requestId: m.requestId });
      });
      await this.fillDescriptions([...data.topLevel, ...data.transitive]);
      this.installedCache.set(key, data);
    }
    this.post({ type: 'installedResult', ...this.installedCache.get(key), requestId: m.requestId });
  }

  // Reads <id>.nuspec (description) and .nupkg.metadata (origin source URL) from the global packages folder — no network.
  private async fillDescriptions(pkgs: (InstalledPackage & { description?: string; source?: string })[]) {
    const gp = await Cli.globalPackagesPath(this.cwd).catch(() => undefined);
    if (!gp) return;
    const read = async (f: string) => Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(f))).toString('utf8');
    await Promise.all(pkgs.map(async (p) => {
      const dir = path.join(gp, p.id.toLowerCase(), p.resolvedVersion.toLowerCase());
      try { p.description = parseNuspecDescription(await read(path.join(dir, `${p.id.toLowerCase()}.nuspec`))); } catch { /* not in cache */ }
      try { p.source = JSON.parse(await read(path.join(dir, '.nupkg.metadata'))).source; } catch { /* no metadata */ }
    }));
  }

  private source(url: string): Source {
    return this.sources.find((s) => s.url === url) ?? { name: url, url };
  }

  private async details(m: { id: string; version?: string; source: string; prerelease: boolean; requestId: number }) {
    const vkey = JSON.stringify([m.source, m.id, m.prerelease]);
    if (!this.versionsCache.has(vkey)) {
      this.versionsCache.set(vkey, Cli.versions(this.cwd, m.id, real(m.source), m.prerelease).catch((e) => { this.versionsCache.delete(vkey); throw e; }));
    }
    const versions = await this.versionsCache.get(vkey)!;
    const version = m.version && versions.some((v) => v.version === m.version) ? m.version : versions[0]?.version;
    if (!version) {
      this.post({ type: 'details', id: m.id, versions: [], requestId: m.requestId, error: 'Package not found in selected source' });
      return;
    }
    this.post({ type: 'details', id: m.id, versions, version, requestId: m.requestId, loading: true });

    // Registration/README need one concrete feed; under "All" use the source that returned the chosen version.
    const src = real(m.source) ? this.source(m.source)
      : this.sources.find((s) => s.name === versions.find((v) => v.version === version)?.sourceName) ?? this.sources[0];
    let cred = await getCredential(this.cwd, src);
    const load = async () => {
      const f = makeFetcher(cred, (l) => output.appendLine(l));
      const [catalog, readme] = await Promise.all([Api.catalog(f, src.url, m.id, version), Api.readme(f, src.url, m.id, version)]);
      return { catalog, readme };
    };
    let data: { catalog?: unknown; readme?: string };
    try {
      data = await load();
    } catch (e) {
      if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
        cred = await retryCredential(src);
        data = await load();
      } else throw e;
    }
    const readmeHtml = data.readme ? await vscode.commands.executeCommand<string>('markdown.api.render', data.readme) : undefined;
    this.post({ type: 'details', id: m.id, versions, version, catalog: data.catalog, readmeHtml, requestId: m.requestId });
  }

  private async install(m: { id: string; version: string; source: string }) {
    output.show(true);
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: `Installing ${m.id} ${m.version}...` },
        () => Cli.add(this.csproj, m.id, m.version, real(m.source)),
      );
      vscode.window.setStatusBarMessage(`$(check) Installed ${m.id} ${m.version}`, 5000);
    } catch (e: any) {
      vscode.window.showErrorMessage(`Install failed: ${e.message}`);
    }
    this.installedCache.clear();
    this.versionsCache.clear();
    this.post({ type: 'refresh' });
  }

  private html(): string {
    const w = this.panel.webview;
    const uri = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist', f));
    const nonce = Math.random().toString(36).slice(2);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; font-src ${w.cspSource}; img-src ${w.cspSource} https: data:; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${uri('codicon.css')}">
<link rel="stylesheet" href="${uri('webview.css')}">
<title>VS Experience for NuGet</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${uri('webview.js')}"></script>
</body>
</html>`;
  }
}
