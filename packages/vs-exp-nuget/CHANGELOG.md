# Changelog

## 0.1.0

Initial release.

- NuGet Package Manager webview per `.csproj`: **Browse** and **Installed** tabs, package source dropdown (including **All**), **Include prerelease**.
- Installed list grouped into top-level / transitive, read from `obj/project.assets.json`, with latest versions and NuGetAudit vulnerability badges (**Vulnerable only** filter).
- Details pane: version picker, Install / Update, metadata, dependencies per target framework, and the rendered README.
- Activity Bar project tree and **VS Experience for NuGet** output channel.
- Private feeds via the `dotnet` CLI credential providers and the VS Code Microsoft / GitHub accounts.
