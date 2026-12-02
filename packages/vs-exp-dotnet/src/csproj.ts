import * as path from 'node:path';

export function isTestProject(csprojXml: string): boolean {
  return (
    /PackageReference\s+Include="Microsoft\.NET\.Test\.Sdk"/i.test(csprojXml) ||
    /<IsTestProject>\s*true\s*<\/IsTestProject>/i.test(csprojXml) ||
    /Sdk="(MSTest\.Sdk|xunit\.v3\.sdk)/i.test(csprojXml)
  );
}

export function readProperty(csprojXml: string, name: string): string | undefined {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(csprojXml);
  return m?.[1].trim() || undefined;
}

export function defaultPackVersion(csprojXml: string): string {
  return readProperty(csprojXml, 'Version') ?? readProperty(csprojXml, 'VersionPrefix') ?? '1.0.0';
}

export function projectName(csprojPath: string): string {
  return path.basename(csprojPath, path.extname(csprojPath));
}

export function expandUserSecretsId(id: string, csprojPath: string): string {
  return id.replace(/\$\(MSBuildProjectName\)/g, projectName(csprojPath));
}

export function targetFrameworks(msbuildValue: string): string[] {
  return msbuildValue.split(';').map((s) => s.trim()).filter(Boolean);
}

export function launchProfiles(launchSettingsJson: string): { name: string; commandName?: string }[] {
  const profiles = JSON.parse(launchSettingsJson).profiles ?? {};
  return Object.entries<{ commandName?: string }>(profiles).map(([name, p]) => ({ name, commandName: p.commandName }));
}
