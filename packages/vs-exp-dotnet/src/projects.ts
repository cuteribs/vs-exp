import * as vscode from 'vscode';
import * as path from 'node:path';
import { isTestProject } from './csproj';

const csprojs = new Map<string, boolean>(); // fsPath -> isTest

async function scan(uri: vscode.Uri) {
  try {
    const xml = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    csprojs.set(uri.fsPath, isTestProject(xml));
  } catch {
    csprojs.delete(uri.fsPath);
  }
}

function publish() {
  const folders = [...new Set([...csprojs.keys()].map((p) => path.dirname(p)))];
  const tests = [...csprojs].filter(([, t]) => t).map(([p]) => p);
  vscode.commands.executeCommand('setContext', 'dotnetVsExp.csprojFolders', folders);
  vscode.commands.executeCommand('setContext', 'dotnetVsExp.testProjects', [...tests, ...tests.map((p) => path.dirname(p))]);
}

export function csprojsInFolder(folder: string): string[] {
  return [...csprojs.keys()].filter((p) => path.dirname(p) === folder);
}

export function allCsprojs(): string[] {
  return [...csprojs.keys()];
}

export async function startProjectTracking(context: vscode.ExtensionContext) {
  const found = await vscode.workspace.findFiles('**/*.csproj', '**/{node_modules,bin,obj}/**');
  await Promise.all(found.map(scan));
  publish();

  const watcher = vscode.workspace.createFileSystemWatcher('**/*.csproj');
  const onChange = async (u: vscode.Uri) => { await scan(u); publish(); };
  watcher.onDidCreate(onChange);
  watcher.onDidChange(onChange);
  watcher.onDidDelete((u) => { csprojs.delete(u.fsPath); publish(); });
  context.subscriptions.push(watcher);
}
