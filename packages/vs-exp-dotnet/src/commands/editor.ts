import * as vscode from 'vscode';

export function registerEditorCommands(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('dotnetVsExp.format', () => vscode.commands.executeCommand('editor.action.formatDocument')),
    vscode.commands.registerCommand('dotnetVsExp.collapse', () => vscode.commands.executeCommand('editor.foldAll')),
  );
}
