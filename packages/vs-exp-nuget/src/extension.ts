import * as vscode from 'vscode';
import * as path from 'node:path';
import { openPanel, output } from './panel';
import { setLogger } from './cli';

const CSPROJ_GLOB = '**/*.csproj';
const CSPROJ_EXCLUDE = '**/{node_modules,bin,obj}/**';

async function pickCsproj(uri?: vscode.Uri): Promise<string | undefined> {
  if (uri?.fsPath.endsWith('.csproj')) return uri.fsPath;
  const found = await vscode.workspace.findFiles(CSPROJ_GLOB, CSPROJ_EXCLUDE);
  if (found.length === 1) return found[0].fsPath;
  if (!found.length) {
    vscode.window.showWarningMessage('No .csproj found in workspace.');
    return;
  }
  const pick = await vscode.window.showQuickPick(
    found.map((f) => ({ label: path.basename(f.fsPath), description: vscode.workspace.asRelativePath(f), fsPath: f.fsPath })),
    { placeHolder: 'Select project' },
  );
  return pick?.fsPath;
}

// ponytail: flat list of workspace projects for the Activity Bar entry; clicking opens the panel.
class ProjectsTree implements vscode.TreeDataProvider<vscode.Uri> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  refresh() { this.changed.fire(); }
  getTreeItem(uri: vscode.Uri): vscode.TreeItem {
    const item = new vscode.TreeItem(path.basename(uri.fsPath, '.csproj'));
    item.description = vscode.workspace.asRelativePath(uri);
    item.iconPath = new vscode.ThemeIcon('project');
    item.command = { command: 'nugetManager.open', title: 'Manage NuGet Packages', arguments: [uri] };
    return item;
  }
  async getChildren(): Promise<vscode.Uri[]> {
    const found = await vscode.workspace.findFiles(CSPROJ_GLOB, CSPROJ_EXCLUDE);
    return found.sort((a, b) => a.fsPath.localeCompare(b.fsPath));
  }
}

export function activate(context: vscode.ExtensionContext) {
  setLogger((l) => output.appendLine(l));
  const tree = new ProjectsTree();
  const watcher = vscode.workspace.createFileSystemWatcher(CSPROJ_GLOB);
  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('nugetManager.open', async (uri?: vscode.Uri) => {
      const csproj = await pickCsproj(uri);
      if (csproj) openPanel(context, csproj);
    }),
    vscode.commands.registerCommand('nugetManager.refreshProjects', () => tree.refresh()),
    vscode.window.registerTreeDataProvider('nugetManager.projects', tree),
    watcher,
    watcher.onDidCreate(() => tree.refresh()),
    watcher.onDidDelete(() => tree.refresh()),
  );
}

export function deactivate() {}
