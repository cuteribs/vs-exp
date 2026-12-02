declare function acquireVsCodeApi(): { postMessage(m: unknown): void; getState(): any; setState(s: any): void };
const vscode = acquireVsCodeApi();

type Tab = 'browse' | 'installed';
interface Pkg { id: string; version: string; description?: string; latestVersion?: string; resolvedVersion?: string; vulnerabilities?: any[]; frameworks?: string[]; owners?: string; totalDownloads?: number; source?: string; sourceName?: string }
interface TabState { query: string; selected?: Pkg; details?: any; error: string }

const ALL = '*'; // sentinel: query every enabled source
const state = {
  tab: 'browse' as Tab,
  project: '',
  sources: [] as { name: string; url: string }[],
  source: '',
  prerelease: false,
  vulnOnly: false,
  browse: { query: '', error: '' } as TabState,
  installedTab: { query: '', error: '' } as TabState,
  items: [] as Pkg[],
  skip: 0,
  hasMore: false,
  searching: false,
  installed: undefined as { topLevel: Pkg[]; transitive: Pkg[] } | undefined,
  installedLoading: false,
  installedPartial: false,
};
Object.assign(state, vscode.getState() ?? {});
let reqId = 0;
const active = { browse: 0, installed: 0, details: 0, detailsTab: 'browse' as Tab };

const cur = () => (state.tab === 'browse' ? state.browse : state.installedTab);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const on = (id: string, ev: string, fn: (el: any) => void) => { const el = document.getElementById(id); if (el) (el as any)[ev] = (e: Event) => fn(e.target); };
const app = document.getElementById('app')!;

function save() {
  const { items, installed, searching, installedLoading, installedPartial, ...persist } = state;
  vscode.setState(persist);
}

function installedVersion(id: string): string | undefined {
  const all = [...(state.installed?.topLevel ?? []), ...(state.installed?.transitive ?? [])];
  return all.find((p) => p.id.toLowerCase() === id.toLowerCase())?.resolvedVersion;
}

function fmtDownloads(n?: number) {
  if (!n) return '';
  return n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'K' : String(n);
}

function render() {
  const t = cur(), inst = state.tab === 'installed';
  app.innerHTML = `
  <header>
    <nav>
      <button class="tab ${!inst ? 'active' : ''}" data-tab="browse">Browse</button>
      <button class="tab ${inst ? 'active' : ''}" data-tab="installed">Installed</button>
    </nav>
    <span class="project"><i class="codicon codicon-project"></i> ${esc(state.project)}</span>
  </header>
  <div class="body">
    <section class="list-pane">
      <div class="toolbar">
        <select id="src" title="Package source"><option value="${ALL}" ${state.source === ALL ? 'selected' : ''}>All</option>${state.sources.map((s) => `<option value="${esc(s.url)}" ${s.url === state.source ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <input id="q" type="search" placeholder="${inst ? 'Filter' : 'Search'}" value="${esc(t.query)}">
        <label><input id="pre" type="checkbox" ${state.prerelease ? 'checked' : ''}> Include prerelease</label>
        ${inst ? `<label><input id="vuln" type="checkbox" ${state.vulnOnly ? 'checked' : ''}> Vulnerable only</label>
                 <button id="refresh" class="icon" title="Refresh"><i class="codicon codicon-refresh"></i></button>` : ''}
      </div>
      ${t.error ? `<div class="error">${esc(t.error)} <button id="retry">Retry</button></div>` : ''}
      <div id="list" class="list">${inst ? renderInstalled() : renderBrowse()}</div>
    </section>
    ${t.selected ? renderDetails(t) : ''}
  </div>`;
  wire();
}

function row(p: Pkg, right: string) {
  const sel = cur().selected?.id.toLowerCase() === p.id.toLowerCase() ? 'selected' : '';
  return `<div class="row ${sel}" data-id="${esc(p.id)}">
    <i class="codicon codicon-package"></i>
    <div class="main">
      <div class="title"><b>${esc(p.id)}</b>${p.owners ? `<span class="dim"> by ${esc(p.owners)}</span>` : ''}${state.source === ALL && p.sourceName ? ` <span class="dim">(${esc(p.sourceName)})</span>` : ''}${p.vulnerabilities?.length ? ` <span class="badge warn" title="${esc(p.vulnerabilities.map((v) => v.severity).join(', '))}"><i class="codicon codicon-warning"></i></span>` : ''}</div>
      <div class="desc">${esc(p.description ?? '')}</div>
    </div>
    <div class="right">${right}</div>
  </div>`;
}

function renderBrowse() {
  if (!state.browse.query.trim()) return `<div class="hint">Type to search packages.</div>`;
  if (state.searching && !state.items.length) return `<div class="hint">Searching…</div>`;
  if (!state.items.length) return `<div class="hint">No packages found.</div>`;
  return state.items.map((p) => row(p, `<span class="ver">${esc(p.version)}</span>${p.totalDownloads ? `<span class="dim">${fmtDownloads(p.totalDownloads)} <i class="codicon codicon-cloud-download"></i></span>` : ''}`)).join('')
    + (state.hasMore ? `<div class="hint">${state.searching ? 'Loading…' : 'Scroll for more'}</div>` : '');
}

function renderInstalled() {
  if (!state.installed) return `<div class="hint">Loading installed packages…</div>`;
  const q = state.installedTab.query.toLowerCase();
  // Packages whose origin is unknown (no .nupkg.metadata) can't be attributed, so they stay visible.
  const sameSource = (p: Pkg) => !p.source || !state.source || state.source === ALL || p.source.replace(/\/+$/, '').toLowerCase() === state.source.replace(/\/+$/, '').toLowerCase();
  const filter = (l: Pkg[]) => l.filter((p) => sameSource(p) && p.id.toLowerCase().includes(q) && (!state.vulnOnly || p.vulnerabilities?.length));
  const group = (title: string, l: Pkg[]) => `<div class="group">${title} (${l.length})</div>` + l.map((p) => {
    const outdated = p.latestVersion && p.latestVersion !== p.resolvedVersion;
    const latest = !p.latestVersion ? '' : outdated
      ? `<span class="ver upd" title="Latest version">→ ${esc(p.latestVersion)}</span>`
      : `<span class="ver dim" title="Up to date">${esc(p.latestVersion)} <i class="codicon codicon-check"></i></span>`;
    return row(p, `<span class="ver" title="Installed version">${esc(p.resolvedVersion)}</span>${latest}`);
  }).join('');
  return (state.installedLoading ? `<div class="hint">Refreshing…</div>` : state.installedPartial ? `<div class="hint">Checking for updates…</div>` : '')
    + group('Top-level packages', filter(state.installed.topLevel)) + group('Transitive packages', filter(state.installed.transitive));
}

function renderDetails(t: TabState) {
  const d = t.details, p = t.selected!;
  const installedVer = installedVersion(p.id);
  const versions: { version: string; vulnerable?: boolean }[] = d?.versions ?? [];
  const chosen = d?.version ?? versions[0]?.version;
  const action = !installedVer ? 'Install' : chosen !== installedVer ? 'Update' : 'Installed';
  const chosenVuln = versions.find((v) => v.version === chosen)?.vulnerable;
  const c = d?.catalog;
  return `<aside class="details">
    <div class="dhead">
      <h2>${esc(p.id)}</h2>
      <button class="icon" id="close" title="Close"><i class="codicon codicon-close"></i></button>
    </div>
    <div class="install-row">
      <label>Version
        <select id="ver" ${!versions.length ? 'disabled' : ''}>${versions.map((v) => `<option value="${esc(v.version)}" ${v.version === chosen ? 'selected' : ''}>${esc(v.version)}${v.vulnerable ? ' \u26A0 vulnerable' : ''}</option>`).join('')}</select>
      </label>
      <button id="install" class="primary" ${!versions.length || action === 'Installed' ? 'disabled' : ''}>${action}</button>
      ${installedVer ? `<span class="dim">Installed: ${esc(installedVer)}</span>` : ''}
    </div>
    ${chosenVuln ? `<div class="error"><i class="codicon codicon-warning"></i> This version has known vulnerabilities.</div>` : ''}
    ${d?.error ? `<div class="error">${esc(d.error)}</div>` : ''}
    ${d?.loading ? `<div class="hint">Loading details…</div>` : ''}
    ${c ? `
    <details open><summary>Details</summary>
      <dl>
        ${c.description ? `<dt>Description</dt><dd>${esc(c.description)}</dd>` : ''}
        ${c.authors ? `<dt>Authors</dt><dd>${esc(c.authors)}</dd>` : ''}
        ${c.license || c.licenseUrl ? `<dt>License</dt><dd>${c.licenseUrl ? `<a href="${esc(c.licenseUrl)}">${esc(c.license ?? 'View license')}</a>` : esc(c.license)}</dd>` : ''}
        ${c.projectUrl ? `<dt>Project</dt><dd><a href="${esc(c.projectUrl)}">${esc(c.projectUrl)}</a></dd>` : ''}
        ${c.published ? `<dt>Published</dt><dd>${esc(c.published)}</dd>` : ''}
        ${c.tags?.length ? `<dt>Tags</dt><dd>${c.tags.map((x: string) => `<span class="badge">${esc(x)}</span>`).join(' ')}</dd>` : ''}
      </dl>
      <h4>Dependencies</h4>
      ${c.dependencyGroups.length ? c.dependencyGroups.map((g: any) => `
        <div class="depgroup"><b>${esc(g.targetFramework)}</b>
          ${g.dependencies.length ? `<ul>${g.dependencies.map((x: any) => `<li>${esc(x.id)} <span class="dim">${esc(x.range)}</span></li>`).join('')}</ul>` : '<div class="dim">No dependencies</div>'}
        </div>`).join('') : '<div class="dim">No dependencies</div>'}
    </details>` : ''}
    ${d && !d.loading ? `<details open><summary>README</summary><div class="readme">${d.readmeHtml ?? '<span class="dim">No README</span>'}</div></details>` : ''}
  </aside>`;
}

function wire() {
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.onclick = () => {
    state.tab = b.dataset.tab as Tab;
    render();
    if (state.tab === 'installed' && !state.installed) loadInstalled();
  });
  let t: any;
  on('q', 'oninput', (el) => { cur().query = el.value; clearTimeout(t); t = setTimeout(() => (state.tab === 'browse' ? search(0) : render()), 300); });
  on('pre', 'onchange', (el) => { state.prerelease = el.checked; reloadAll(); });
  on('src', 'onchange', (el) => { state.source = el.value; reloadAll(); });
  on('vuln', 'onchange', (el) => { state.vulnOnly = el.checked; render(); });
  on('refresh', 'onclick', () => loadInstalled(true));
  on('retry', 'onclick', () => { cur().error = ''; state.tab === 'browse' ? search(0) : loadInstalled(true); });
  document.querySelectorAll<HTMLElement>('.row').forEach((r) => r.onclick = () => {
    const id = r.dataset.id!;
    const pool = state.tab === 'browse' ? state.items : [...(state.installed?.topLevel ?? []), ...(state.installed?.transitive ?? [])];
    details(pool.find((x) => x.id === id)!);
  });
  const list = $('#list');
  list.onscroll = () => {
    if (state.tab === 'browse' && state.hasMore && !state.searching && list.scrollTop + list.clientHeight >= list.scrollHeight - 40) search(state.skip + 50);
  };
  on('close', 'onclick', () => { cur().selected = undefined; cur().details = undefined; render(); });
  on('ver', 'onchange', (el) => details(cur().selected!, el.value));
  on('install', 'onclick', () => vscode.postMessage({ type: 'install', id: cur().selected!.id, version: $<HTMLSelectElement>('#ver').value, source: state.source }));
  document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => a.onclick = (e) => { e.preventDefault(); vscode.postMessage({ type: 'openExternal', url: a.href }); });
  save();
}

// source / prerelease changed: both tabs' data are stale
function reloadAll() {
  state.installed = undefined;
  state.browse.selected = state.browse.details = undefined;
  state.installedTab.selected = state.installedTab.details = undefined;
  loadInstalled();
  if (state.browse.query.trim()) search(0); else { state.items = []; render(); }
}

function search(skip: number) {
  if (!state.source) return;
  if (!state.browse.query.trim()) { state.items = []; state.hasMore = false; render(); return; }
  if (skip === 0) { state.items = []; state.browse.selected = state.browse.details = undefined; }
  state.searching = true; state.skip = skip; state.browse.error = '';
  active.browse = ++reqId;
  render();
  vscode.postMessage({ type: 'search', query: state.browse.query, prerelease: state.prerelease, source: state.source, skip, requestId: active.browse });
}

function loadInstalled(force = false) {
  if (!state.source) return;
  state.installedLoading = true; state.installedTab.error = '';
  if (force) state.installed = undefined;
  active.installed = ++reqId;
  render();
  vscode.postMessage({ type: 'installed', prerelease: state.prerelease, source: state.source, force, requestId: active.installed });
}

function details(p: Pkg, version?: string) {
  const t = cur();
  t.selected = p;
  t.details = { versions: t.details?.id === p.id ? t.details.versions : [], loading: true, id: p.id };
  active.details = ++reqId; active.detailsTab = state.tab;
  render();
  vscode.postMessage({ type: 'details', id: p.id, version, source: state.source, prerelease: state.prerelease, requestId: active.details });
}

window.addEventListener('message', (e) => {
  const m = e.data;
  switch (m.type) {
    case 'state':
      state.project = m.project; state.sources = m.sources;
      if (state.source !== ALL && !state.sources.some((s) => s.url === state.source)) state.source = m.selectedSource ?? ALL;
      render();
      loadInstalled(); // needed on Browse too, to decide Install vs Update
      if (state.browse.query.trim()) search(0);
      break;
    case 'searchResult':
      if (m.requestId !== active.browse) return;
      state.items = m.skip === 0 ? m.items : [...state.items, ...m.items];
      state.hasMore = m.hasMore; state.searching = false;
      render();
      break;
    case 'installedResult':
      if (m.requestId && m.requestId !== active.installed) return;
      state.installed = { topLevel: m.topLevel, transitive: m.transitive };
      state.installedLoading = false;
      state.installedPartial = !!m.partial;
      render();
      break;
    case 'details': {
      if (m.requestId !== active.details) return;
      const t = active.detailsTab === 'browse' ? state.browse : state.installedTab;
      if (t.selected?.id !== m.id) return;
      t.details = m;
      render();
      break;
    }
    case 'refresh':
      loadInstalled(true);
      if (cur().selected) details(cur().selected!, cur().details?.version);
      break;
    case 'error': {
      const t = active.detailsTab === 'browse' ? state.browse : state.installedTab;
      if (m.requestId === active.details && t.details?.loading) t.details = { ...t.details, loading: false, error: m.message };
      else if (m.requestId === active.installed) { state.installedLoading = false; state.installedTab.error = m.message; if (!state.installed) state.installed = { topLevel: [], transitive: [] }; }
      else { state.searching = false; state.browse.error = m.message; }
      render();
      break;
    }
  }
});

render();
vscode.postMessage({ type: 'init' });
