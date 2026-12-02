# VS Experience for NuGet

Visual Studio 2026 style **NuGet Package Manager** for VS Code — Browse, Installed, version picker, details, dependencies and rendered README, all per `.csproj`.

[中文说明](README.zh-CN.md) · [Design](DESIGN.md)

![Browse tab with package details](images/nuget-manager.png)

## Open it

- **Activity Bar** → `NuGet` → click a project.
- Right-click a `.csproj` → **Manage NuGet Packages**.
- Command palette → `NuGet: Manage NuGet Packages`.

## Browse

Search any package source (or **All**), include prerelease, infinite scroll. Click a package for details, pick a version, **Install** / **Update**.

## Installed

- **Top-level** / **Transitive** groups, loaded instantly from `obj/project.assets.json`.
- Latest version for top-level packages (`→ 13.0.4` when an update is available).
- Vulnerability badges from restore's NuGetAudit, **Vulnerable only** filter.
- Filter by package source; **All** shows everything.

## Details

Version dropdown (vulnerable versions flagged), authors / license / project links, dependencies per target framework, README rendered as markdown.

## Private feeds

Search and install use the `dotnet` CLI and its credential providers. Details / README HTTP requests try, in order: `NuGet.Config` clear-text credentials → your VS Code Microsoft / GitHub account → anonymous. Nothing is stored on disk.

## Logs

Every `dotnet` call and HTTP request is written to the **VS Experience for NuGet** output channel.

## Requirements

- VS Code 1.108 or newer
- .NET SDK 8.0.200 or newer (`dotnet package search`)
