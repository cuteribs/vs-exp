# Publishing

Both extensions publish to the VS Code Marketplace under publisher **Cuteribs**, from GitHub Actions with **Trusted Publishing (OIDC)**. Azure DevOps global PATs were retired on 2026-12-01, so no PAT and no repository secret are needed.

| Extension | Marketplace id |
|---|---|
| VS Experience for NuGet | `Cuteribs.vs-exp-nuget` |
| VS Experience for .NET | `Cuteribs.vs-exp-dotnet` (depends on the one above, so it is always published second) |

## Release resources

| Item | Location |
|---|---|
| Manifest metadata (publisher, icon, repository, keywords, banner) | `packages/*/package.json` |
| Icon (256×256 PNG) | `packages/*/images/icon.png` |
| README (en / zh-CN), CHANGELOG, LICENSE (MIT) | `packages/*/` |
| VSIX exclusions (sources, tests, design doc, screenshots) | `packages/*/.vscodeignore` |
| Release workflow | `.github/workflows/publish.yml` |

README links and screenshots are rewritten at package time to `https://github.com/cuteribs/vs-exp/{blob,raw}/HEAD/packages/<pkg>/…` (see the `package` script), so **the GitHub repository must be public** for Marketplace images to render.

## One-time setup

1. **Create the publisher.** Sign in at <https://marketplace.visualstudio.com/manage> → **Create publisher**, ID `Cuteribs` (the ID can never change).
2. **Push the repository.** Create the public repo `cuteribs/vs-exp` on GitHub, then:
   ```powershell
   git remote add origin https://github.com/cuteribs/vs-exp.git
   git push -u origin main
   ```
3. **Add a Trusted Publishing policy.** In the publisher, open **Trusted Publishing** → **Create**:
   - Policy name: `Release workflow`
   - Repository owner: `cuteribs`
   - Repository: `vs-exp`
   - Workflow: `publish.yml`
   - Environment: *(empty)*

## Each release

1. Bump `version` in `packages/<pkg>/package.json` and add a `CHANGELOG.md` entry for every extension that changed. An unchanged version is skipped (`--skip-duplicate`).
2. Check locally:
   ```powershell
   npm run build; npm test; npm run package
   code --install-extension packages/vs-exp-nuget/vs-exp-nuget-<ver>.vsix
   code --install-extension packages/vs-exp-dotnet/vs-exp-dotnet-<ver>.vsix
   ```
3. Commit, tag, and push. The tag triggers the workflow:
   ```powershell
   git commit -am "release v0.1.0"
   git tag v0.1.0
   git push origin main --tags
   ```
4. Watch **Actions → publish**. The VSIX files are also attached to the run as the `vsix` artifact.
5. Verify the Marketplace pages (they can take a few minutes to appear):
   - <https://marketplace.visualstudio.com/items?itemName=Cuteribs.vs-exp-nuget>
   - <https://marketplace.visualstudio.com/items?itemName=Cuteribs.vs-exp-dotnet>

## Fallback: manual upload

If the workflow cannot authenticate, run `npm run package`, then go to <https://marketplace.visualstudio.com/manage/publishers/Cuteribs> → **New extension → Visual Studio Code** and upload `vs-exp-nuget-*.vsix` **first**, then `vs-exp-dotnet-*.vsix`. Updates use **⋯ → Update** on the extension row.
