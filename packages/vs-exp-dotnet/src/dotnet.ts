import * as vscode from 'vscode';
import { ChildProcess, spawn } from 'node:child_process';

const output = vscode.window.createOutputChannel('.NET');
const running = new Map<number, { title: string; proc: ChildProcess }>();
let stopItem: vscode.StatusBarItem | undefined;

function updateStopItem() {
  if (!stopItem) {
    stopItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    stopItem.command = 'dotnetVsExp.stop';
    stopItem.tooltip = 'Stop running dotnet task';
  }
  if (running.size) {
    stopItem.text = `$(debug-stop) ${running.size > 1 ? `${running.size} tasks` : [...running.values()][0].title}`;
    stopItem.show();
  } else stopItem.hide();
}

export async function stopRunning() {
  const list = [...running.values()];
  const pick = list.length <= 1 ? list[0] : await vscode.window.showQuickPick(list.map((r) => ({ label: r.title, r })), { placeHolder: 'Stop which task?' }).then((p) => p?.r);
  if (!pick?.proc.pid) return;
  // ponytail: taskkill /t kills the whole tree on Windows (dotnet run spawns the app as a child)
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pick.proc.pid), '/t', '/f'], { windowsHide: true });
  else pick.proc.kill('SIGTERM');
}

const q = (arg: string) => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);
const label = (title: string) => title.replace(/\.\.\.$/, '');

/** Runs `dotnet <args>` in the background: output → ".NET" output channel, progress → status bar. */
export function runDotnet(title: string, args: string[], cwd?: string): Thenable<number> {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title }, () => new Promise<number>((resolve) => {
    output.appendLine(`\n> dotnet ${args.map(q).join(' ')}`);
    output.show(true);
    const proc = spawn('dotnet', args, { cwd, env: { ...process.env, DOTNET_NOLOGO: '1' }, windowsHide: true });
    const id = proc.pid ?? Date.now();
    running.set(id, { title, proc });
    updateStopItem();
    proc.stdout.on('data', (d) => output.append(d.toString()));
    proc.stderr.on('data', (d) => output.append(d.toString()));
    proc.on('error', (e) => output.appendLine(`Failed to start dotnet: ${e.message}`));
    proc.on('close', (code) => {
      running.delete(id);
      updateStopItem();
      const ok = code === 0;
      output.appendLine(`${ok ? '✔' : '✖'} ${label(title)} ${ok ? 'succeeded' : `failed (exit code ${code})`}`);
      if (!ok) output.show(true);
      vscode.window.setStatusBarMessage(`${ok ? '$(check)' : '$(error)'} ${label(title)} ${ok ? 'succeeded' : 'failed'}`, 5000);
      resolve(code ?? -1);
    });
  }));
}
