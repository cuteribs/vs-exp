import * as vscode from 'vscode';
import * as path from 'node:path';
import * as os from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { runDotnet, stopRunning } from '../dotnet';
import { allCsprojs, csprojsInFolder } from '../projects';
import { defaultPackVersion, expandUserSecretsId, launchProfiles, readProperty, targetFrameworks } from '../csproj';

async function pickCsproj(uri?: vscode.Uri): Promise<string | undefined> {
  if (uri?.fsPath.endsWith('.csproj')) return uri.fsPath;
  const candidates = uri ? csprojsInFolder(uri.fsPath) : allCsprojs();
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    vscode.window.showWarningMessage('No .csproj found.');
    return;
  }
  return vscode.window.showQuickPick(candidates.map((c) => ({ label: path.basename(c), description: c })), { placeHolder: 'Select project' })
    .then((p) => p?.description);
}

async function readText(fsPath: string): Promise<string> {
  return Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.file(fsPath))).toString('utf8');
}

function withCsproj(fn: (csproj: string) => unknown) {
  return async (uri?: vscode.Uri) => {
    const csproj = await pickCsproj(uri);
    if (csproj) await fn(csproj);
  };
}

// `dotnet run` refuses multi-targeting projects without --framework; returns undefined if user cancels.
// TFMs may come from Directory.Build.props, so ask MSBuild for the evaluated property instead of parsing XML.
async function frameworkArgs(csproj: string): Promise<string[] | undefined> {
  const value = await new Promise<string>((resolve) =>
    execFile('dotnet', ['msbuild', csproj, '-getProperty:TargetFrameworks', '-nologo'], { cwd: path.dirname(csproj) }, (_e, out) => resolve(out ?? '')),
  );
  const tfms = targetFrameworks(value);
  if (tfms.length < 2) return [];
  const tfm = await vscode.window.showQuickPick(tfms, { placeHolder: 'Select target framework' });
  return tfm ? ['--framework', tfm] : undefined;
}

async function run(csproj: string) {
  const fw = await frameworkArgs(csproj);
  if (fw) runDotnet(`Running ${path.basename(csproj, '.csproj')}...`, ['run', '--project', csproj, ...fw]);
}

async function runWith(csproj: string) {
  const ls = path.join(path.dirname(csproj), 'Properties', 'launchSettings.json');
  let profiles: { name: string; commandName?: string }[] = [];
  try { profiles = launchProfiles(await readText(ls)); } catch { /* no launchSettings */ }
  if (!profiles.length) {
    vscode.window.showWarningMessage('No launch profiles found in Properties/launchSettings.json.');
    return;
  }
  const pick = await vscode.window.showQuickPick(profiles.map((p) => ({ label: p.name, description: p.commandName })), { placeHolder: 'Select launch profile' });
  if (!pick) return;
  const fw = await frameworkArgs(csproj);
  if (fw) runDotnet(`Running ${path.basename(csproj, '.csproj')} (${pick.label})...`, ['run', '--project', csproj, '--launch-profile', pick.label, ...fw]);
}

async function clean(csproj: string) {
  const dir = path.dirname(csproj);
  for (const d of ['bin', 'obj']) {
    try { await vscode.workspace.fs.delete(vscode.Uri.file(path.join(dir, d)), { recursive: true, useTrash: false }); } catch { /* missing */ }
  }
  vscode.window.setStatusBarMessage(`$(trash) Cleaned ${path.basename(dir)}/bin and obj`, 3000);
}

async function pack(csproj: string) {
  const version = await vscode.window.showInputBox({
    prompt: 'Package version',
    value: defaultPackVersion(await readText(csproj)),
    validateInput: (v) => (v.trim() ? undefined : 'Version is required'),
  });
  if (version) runDotnet('Packing...', ['pack', csproj, '-c', 'Release', `-p:PackageVersion=${version.trim()}`]);
}

function secretsPath(id: string): string {
  return process.platform === 'win32'
    ? path.join(process.env.APPDATA ?? os.homedir(), 'Microsoft', 'UserSecrets', id, 'secrets.json')
    : path.join(os.homedir(), '.microsoft', 'usersecrets', id, 'secrets.json');
}

async function userSecrets(csproj: string) {
  let id = readProperty(await readText(csproj), 'UserSecretsId');
  if (!id) {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(MSBuildProjectName)', description: 'Use project name as the secrets folder' },
        { label: randomUUID(), description: 'New GUID' },
        { label: 'Custom...', description: 'Enter a folder name' },
      ],
      { placeHolder: 'No <UserSecretsId> in project. Choose a user secrets folder name' },
    );
    if (!pick) return;
    id = pick.label === 'Custom...' ? await vscode.window.showInputBox({ prompt: 'User secrets folder name' }) : pick.label;
    if (!id) return;
    // ponytail: let the SDK edit the csproj; it handles formatting and MSBuild semantics
    if (await runDotnet('Initializing user secrets...', ['user-secrets', 'init', '--project', csproj, '--id', id]) !== 0) return;
  }
  const file = vscode.Uri.file(secretsPath(expandUserSecretsId(id, csproj)));
  try { await vscode.workspace.fs.stat(file); } catch { await vscode.workspace.fs.writeFile(file, Buffer.from('{\n}\n')); }
  await vscode.window.showTextDocument(file);
}

export function registerProjectCommands(context: vscode.ExtensionContext) {
  const reg = (id: string, fn: (uri?: vscode.Uri) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('dotnetVsExp.run', withCsproj(run));
  reg('dotnetVsExp.runWith', withCsproj(runWith));
  reg('dotnetVsExp.build', withCsproj((c) => runDotnet('Building...', ['build', c])));
  reg('dotnetVsExp.clean', withCsproj(clean));
  reg('dotnetVsExp.pack', withCsproj(pack));
  reg('dotnetVsExp.test', withCsproj((c) => runDotnet('Testing...', ['test', c])));
  reg('dotnetVsExp.stop', stopRunning);
  reg('dotnetVsExp.nuget', withCsproj((c) => vscode.commands.executeCommand('nugetManager.open', vscode.Uri.file(c))));
  reg('dotnetVsExp.userSecrets', withCsproj(userSecrets));
}
