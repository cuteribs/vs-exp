# VS Experience for .NET

把 Visual Studio 2026 的项目命令与编辑器按钮带到 VS Code。所有命令后台执行——不占用终端，状态栏显示进度，输出写入 **.NET** 频道。

[English](README.md) · [设计文档](DESIGN.md)

## 项目命令

在资源管理器中右键 `.csproj`（或其所在文件夹）：

![资源管理器右键菜单](images/context-menu.png)

| 命令 | 动作 |
|---|---|
| Run | `dotnet run`，多目标项目会先让你选择目标框架 |
| Run with... | 从 `Properties/launchSettings.json` 选择配置文件 |
| Build | `dotnet build` |
| Clean | 删除 `bin/` 与 `obj/` |
| Pack | `dotnet pack -c Release -p:PackageVersion=<输入>` |
| Test | `dotnet test`（仅测试项目） |
| NuGet | 打开 [VS Experience for NuGet](https://marketplace.visualstudio.com/items?itemName=Cuteribs.vs-exp-nuget) |
| User Secrets | 打开 `secrets.json`，没有 `UserSecretsId` 时先初始化 |

命令运行时状态栏显示进度与 **Stop** 按钮：

![状态栏进度](images/status-bar.png)

## 编辑器按钮

`.cs` 编辑器标题栏新增 **Format** 与 **Collapse**：

![编辑器标题栏按钮](images/format-document.png)
![编辑器标题栏按钮](images/collapse-document.png)

## 环境要求

- VS Code 1.108 或更高
- .NET SDK
- **VS Experience for NuGet** 扩展（自动安装）
- **Format** 需要 C# 格式化器（如 C# 扩展）
