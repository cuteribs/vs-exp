import * as vscode from 'vscode';
import { startProjectTracking } from './projects';
import { registerProjectCommands } from './commands/project';
import { registerEditorCommands } from './commands/editor';

export function activate(context: vscode.ExtensionContext) {
  // lets nuget-manager hide its own "Manage NuGet Packages" menu item in favour of our "NuGet"
  void vscode.commands.executeCommand('setContext', 'dotnetVsExp.active', true);
  registerProjectCommands(context);
  registerEditorCommands(context);
  void startProjectTracking(context);
}

export function deactivate() {}
