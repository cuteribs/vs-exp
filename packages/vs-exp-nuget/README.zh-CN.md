# VS Experience for NuGet

把 Visual Studio 2026 的 **NuGet 包管理器**体验带到 VS Code：Browse、Installed、版本选择、详情、依赖和 README 渲染，按 `.csproj` 逐项目管理。

[English](README.md) · [设计文档](DESIGN.md)

![Browse 页与包详情](images/nuget-manager.png)

## 打开方式

- **活动栏** → `NuGet` → 点击项目。
- 右键 `.csproj` → **Manage NuGet Packages**。
- 命令面板 → `NuGet: Manage NuGet Packages`。

## Browse

在任一包源（或 **All**）中搜索，可包含预发布版本，滚动加载更多。点击包查看详情、选择版本、**Install** / **Update**。

## Installed

- **Top-level** / **Transitive** 分组，直接读取 `obj/project.assets.json`，瞬间加载。
- 顶层包显示最新版本（有更新时显示 `→ 13.0.4`）。
- 漏洞标记来自 restore 的 NuGetAudit，可只看 **Vulnerable only**。
- 按包源过滤；**All** 显示全部。

## 详情

版本下拉（标出有漏洞的版本）、作者 / 许可证 / 项目链接、按目标框架分组的依赖、以 markdown 渲染的 README。

## 私有源

搜索与安装走 `dotnet` CLI 及其凭据提供程序。详情 / README 的 HTTP 请求依次尝试：`NuGet.Config` 明文凭据 → VS Code 已登录的 Microsoft / GitHub 账号 → 匿名。不会在磁盘上保存任何凭据。

## 日志

所有 `dotnet` 调用与 HTTP 请求都输出到 **VS Experience for NuGet** 输出频道。

## 环境要求

- VS Code 1.108 或更高
- .NET SDK 8.0.200 或更高（`dotnet package search`）
