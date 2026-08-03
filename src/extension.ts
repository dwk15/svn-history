import { commands, ExtensionContext, window, workspace } from "vscode";
import { SCHEME, SvnContentProvider } from "./contentProvider";
import { HistoryProvider, Node } from "./historyProvider";

export function activate(context: ExtensionContext) {
  const provider = new HistoryProvider();
  const view = window.createTreeView("svnHistoryView", {
    treeDataProvider: provider
  });
  provider.attach(view);

  context.subscriptions.push(
    view,
    workspace.registerTextDocumentContentProvider(
      SCHEME,
      new SvnContentProvider()
    ),
    window.onDidChangeActiveTextEditor(te => provider.editorChanged(te)),
    commands.registerCommand("svnHistory.refresh", () => provider.refresh()),
    commands.registerCommand("svnHistory.loadMore", () => provider.loadMore()),
    commands.registerCommand("svnHistory.openDiff", (node: Node) =>
      provider.openDiff(node)
    ),
    commands.registerCommand("svnHistory.openFileDiff", (node: Node) =>
      provider.openFileDiff(node)
    ),
    commands.registerCommand("svnHistory.diffWithLocal", (node: Node) =>
      provider.diffWithLocal(node)
    ),
    commands.registerCommand("svnHistory.copyRevision", (node: Node) =>
      provider.copyRevision(node)
    ),
    commands.registerCommand("svnHistory.copyMessage", (node: Node) =>
      provider.copyMessage(node)
    )
  );

  void provider.editorChanged(window.activeTextEditor);
}

export function deactivate() {
  // no-op
}
