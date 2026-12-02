# VS Experience for .NET

Visual Studio 2026 style project commands and editor buttons for VS Code. Everything runs in the background — no terminal clutter, progress in the status bar, output in the **.NET** channel.

[中文说明](README.zh-CN.md) · [Design](DESIGN.md)

## Project commands

Right-click a `.csproj` (or the folder containing it) in Explorer:

![Explorer context menu](images/context-menu.png)

| Command | Action |
|---|---|
| Run | `dotnet run` — picks a target framework for multi-target projects |
| Run with... | choose a profile from `Properties/launchSettings.json` |
| Build | `dotnet build` |
| Clean | delete `bin/` and `obj/` |
| Pack | `dotnet pack -c Release -p:PackageVersion=<prompt>` |
| Test | `dotnet test` (test projects only) |
| NuGet | open [VS Experience for NuGet](https://marketplace.visualstudio.com/items?itemName=Cuteribs.vs-exp-nuget) |
| User Secrets | open `secrets.json`, initialising `UserSecretsId` if missing |

While a command runs the status bar shows progress and a **Stop** button:

![Status bar progress](images/status-bar.png)

## Editor buttons

In `.cs` editors the title bar gets **Format** and **Collapse** buttons:

![Editor title buttons](images/format-document.png)
![Editor title buttons](images/collapse-document.png)

## Requirements

- VS Code 1.108 or newer
- .NET SDK
- **VS Experience for NuGet** extension (installed automatically)
- A C# formatter (e.g. the C# extension) for **Format**
