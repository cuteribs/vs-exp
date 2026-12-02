# VS Experience for .NET — Design

> Goal: Visual Studio 2026 style project commands and editor buttons for VS Code.
> Principle: every command is a thin wrapper over the `dotnet` CLI or a VS Code built-in.

| | |
|---|---|
| Extension id | `vs-exp-dotnet` (publisher `vsexp-mock` — **TODO(publisher)**: replace before publishing, also in `extensionDependencies`) |
| Dependencies | `extensionDependencies: ["vsexp-mock.vs-exp-nuget"]` — see [VS Experience for NuGet](../vs-exp-nuget/DESIGN.md); runtime npm deps: zero |
| Requirements | .NET SDK; *Format* needs a C# formatter (C# extension) |
| Settings | none |

TypeScript, bundled with esbuild.

---

## 1. Architecture

```mermaid
flowchart LR
  EXP[Explorer context menu] --> CMD[commands/project.ts]
  EDT[.cs editor title bar] --> ECMD[commands/editor.ts]
  CMD --> BG[dotnet.ts<br/>background spawn → Output '.NET' + status-bar progress / Stop]
  CMD -->|executeCommand nugetManager.open| NM[VS Experience for NuGet]
  PRJ[projects.ts<br/>csproj index → context keys] --> EXP
  BG --> DOTNET[dotnet CLI]
```

### Files

```
packages/vs-exp-dotnet/
├─ package.json / esbuild.mjs / README.md / DESIGN.md
├─ src/
│  ├─ extension.ts        # registers commands, sets dotnetVsExp.active, starts project tracking
│  ├─ projects.ts         # scans csproj files, maintains context keys
│  ├─ csproj.ts           # pure helpers: test-project detection, property reads, launchSettings, TFM split
│  ├─ dotnet.ts           # runDotnet: background spawn, Output channel, status-bar progress, Stop
│  └─ commands/ project.ts, editor.ts
└─ test/ csproj.test.ts   # node:test, --experimental-strip-types
```

---

## 2. Context keys

`when` clauses cannot tell whether a folder contains a csproj, so the extension maintains array context keys matched with `in`.

| Key | Type | Meaning |
|---|---|---|
| `dotnetVsExp.csprojFolders` | `string[]` | folders that directly contain a `.csproj` |
| `dotnetVsExp.testProjects` | `string[]` | test-project `.csproj` paths and their folders |
| `dotnetVsExp.active` | `boolean` | set on activation; lets vs-exp-nuget hide its own menu item |

`projects.ts`: `findFiles('**/*.csproj')` on startup + `FileSystemWatcher`. Test-project detection is a regex over the file text (no MSBuild evaluation), any of:
- `<PackageReference Include="Microsoft.NET.Test.Sdk"`
- `<IsTestProject>true</IsTestProject>`
- `Sdk="MSTest.Sdk"` / `Sdk="xunit.v3.sdk"`

Right-click on a folder targets its first `.csproj` (QuickPick when several).

---

## 3. Explorer context menu

Group `1_dotnet@n`, `when: resourceExtname == .csproj || resourcePath in dotnetVsExp.csprojFolders` (Test: `resourcePath in dotnetVsExp.testProjects`).

| @ | Item | Command | Implementation |
|---|---|---|---|
| 0 | *VS Experience for .NET* | `dotnetVsExp.header` | group caption: dummy command with `enablement: "false"` → greyed, not clickable (VS Code menus have no native headers); hidden from the palette |
| 1 | Run | `dotnetVsExp.run` | `dotnet run --project "<csproj>"`; first `dotnet msbuild <csproj> -getProperty:TargetFrameworks` (MSBuild-evaluated, covers `Directory.Build.props`); multi-target → QuickPick a TFM → `--framework <tfm>` |
| 2 | Run with… | `dotnetVsExp.runWith` | `Properties/launchSettings.json` `profiles` → QuickPick (shows `commandName`) → `dotnet run --project "<csproj>" --launch-profile "<name>"` (+ `--framework` as above); message when the file is missing |
| 3 | Build | `dotnetVsExp.build` | `dotnet build "<csproj>"` |
| 4 | Clean | `dotnetVsExp.clean` | `workspace.fs.delete(bin/obj, { recursive: true, useTrash: false })` |
| 5 | Pack | `dotnetVsExp.pack` | InputBox default = `<Version>` / `<VersionPrefix>` / `1.0.0`; `dotnet pack "<csproj>" -c Release -p:PackageVersion=<v>` |
| 6 | Test | `dotnetVsExp.test` | `dotnet test "<csproj>"`; test projects only |
| 7 | NuGet | `dotnetVsExp.nuget` | `executeCommand('nugetManager.open', csprojUri)`; shown for both the file and its folder |
| 8 | User Secrets | `dotnetVsExp.userSecrets` | see §5 |

All `dotnet` commands go through `dotnet.ts`: background `spawn`, no terminal. stdout/stderr → Output channel **.NET** (revealed on failure); `withProgress(ProgressLocation.Window)` shows `Building...` etc. in the status bar; while running, a `$(debug-stop) <title>` status-bar button (`dotnetVsExp.stop`, Windows `taskkill /t` for the process tree) — mainly to stop `dotnet run`.

> Items are flat on purpose; a `submenu` is the fallback if the menu ever gets crowded.

---

## 4. `.cs` editor title buttons

`editor/title`, group `navigation`, `when: resourceLangId == csharp`

| Button | Icon | Implementation |
|---|---|---|
| Format | `$(symbol-keyword)` | `executeCommand('editor.action.formatDocument')`; suggests the C# extension when no formatter is registered |
| Collapse | `$(fold)` | `executeCommand('editor.foldAll')` |

---

## 5. User Secrets

1. Read `<UserSecretsId>` from the csproj; `$(MSBuildProjectName)` → project file name without extension.
2. Path: Windows `%APPDATA%\Microsoft\UserSecrets\<id>\secrets.json`, otherwise `~/.microsoft/usersecrets/<id>/secrets.json`. Create with `{}` if missing, then `openTextDocument`.
3. No `<UserSecretsId>` → QuickPick (free text allowed): `$(MSBuildProjectName)` (VS 2026 default) / new GUID (`crypto.randomUUID()`) / custom → `dotnet user-secrets init --project "<csproj>" --id "<id>"` (SDK writes the csproj) → back to 1.

---

## 6. `package.json` summary

```jsonc
{
  "name": "vs-exp-dotnet",
  "displayName": "VS Experience for .NET",
  "engines": { "vscode": "^1.90.0" },
  "extensionDependencies": ["vsexp-mock.vs-exp-nuget"],
  "activationEvents": ["workspaceContains:**/*.csproj", "onLanguage:csharp"],
  "contributes": {
    "commands": [
      { "command": "dotnetVsExp.header", "title": "VS Experience for .NET", "enablement": "false" },
      { "command": "dotnetVsExp.run", "title": "Run", "category": ".NET" },
      { "command": "dotnetVsExp.runWith", "title": "Run with...", "category": ".NET" },
      { "command": "dotnetVsExp.build", "title": "Build", "category": ".NET" },
      { "command": "dotnetVsExp.clean", "title": "Clean", "category": ".NET" },
      { "command": "dotnetVsExp.pack", "title": "Pack", "category": ".NET" },
      { "command": "dotnetVsExp.test", "title": "Test", "category": ".NET" },
      { "command": "dotnetVsExp.nuget", "title": "NuGet", "category": ".NET" },
      { "command": "dotnetVsExp.userSecrets", "title": "User Secrets", "category": ".NET" },
      { "command": "dotnetVsExp.stop", "title": "Stop Running Task", "category": ".NET" },
      { "command": "dotnetVsExp.format", "title": "Format Document", "icon": "$(symbol-keyword)" },
      { "command": "dotnetVsExp.collapse", "title": "Collapse All", "icon": "$(fold)" }
    ],
    "menus": {
      "commandPalette": [
        { "command": "dotnetVsExp.header", "when": "false" },
        { "command": "dotnetVsExp.format", "when": "false" },
        { "command": "dotnetVsExp.collapse", "when": "false" }
      ],
      "explorer/context": [
        { "command": "dotnetVsExp.header", "group": "1_dotnet@0", "when": "resourceExtname == .csproj || resourcePath in dotnetVsExp.csprojFolders" },
        { "command": "dotnetVsExp.run",    "group": "1_dotnet@1", "when": "resourceExtname == .csproj || resourcePath in dotnetVsExp.csprojFolders" },
        // runWith@2 build@3 clean@4 pack@5 nuget@7 userSecrets@8: same when-clause
        { "command": "dotnetVsExp.test",   "group": "1_dotnet@6", "when": "resourcePath in dotnetVsExp.testProjects" }
      ],
      "editor/title": [
        { "command": "dotnetVsExp.format",   "group": "navigation@1", "when": "resourceLangId == csharp" },
        { "command": "dotnetVsExp.collapse", "group": "navigation@2", "when": "resourceLangId == csharp" }
      ]
    }
  }
}
```

---

## 7. Tests

- `csproj.test.ts`: test-project detection, `$(MSBuildProjectName)` expansion, Version default, launchSettings profiles, `targetFrameworks` split (pure functions, node:test).
- Commands: manual F5.

## 8. Explicitly out of scope (YAGNI)

Sync Namespaces (removed), own C# formatter / folding, shared npm package with vs-exp-nuget, user settings, menu icons (VS Code never renders icons in `explorer/context`).

## 9. Decisions

| Decision | Outcome |
|---|---|
| Split | VS Experience for NuGet is a separate extension; the only coupling is the `nugetManager.open(uri)` command |
| Pack configuration | `-c Release` |
| Execution | background `spawn` + Output channel + status-bar progress, no terminal |
| Multi-target Run | `-getProperty:TargetFrameworks` + QuickPick |
| Menu grouping | flat items with a disabled caption row |
