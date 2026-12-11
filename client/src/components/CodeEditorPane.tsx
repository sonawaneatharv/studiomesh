import React, { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as monacoNs from 'monaco-editor';
import { MonacoBinding } from 'y-monaco';
import * as Y from 'yjs';
import {
  ChevronRight,
  Code2,
  FilePlus2,
  FolderOpen,
  Lock,
  PanelBottomClose,
  PanelBottomOpen,
  Search,
  Terminal,
  WrapText,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface CodeEditorPaneProps {
  onOpenQuickSearch: () => void;
  onCreateNewFile: () => void;
}

export const CodeEditorPane: React.FC<CodeEditorPaneProps> = ({
  onOpenQuickSearch,
  onCreateNewFile,
}) => {
  const {
    activeRoom,
    myRole,
    theme,
    selectFile,
    closeTab,
    updateFileContent,
    yDoc,
    yProvider,
    ySynced,
  } = useWorkspace();

  const [wordWrap, setWordWrap] = useState<'on' | 'off'>('on');
  const [minimapEnabled, setMinimapEnabled] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'output' | 'problems' | 'activity'>('output');

  const [editorInstance, setEditorInstance] =
    useState<monacoNs.editor.IStandaloneCodeEditor | null>(null);
  const [currentModel, setCurrentModel] =
    useState<monacoNs.editor.ITextModel | null>(null);
  const [bindingActive, setBindingActive] = useState(false);
  const [remoteCursorCss, setRemoteCursorCss] = useState('');
  const bindingRef = useRef<MonacoBinding | null>(null);

  const activePath = activeRoom?.activeFile ?? null;
  const activeFile = activePath && activeRoom ? activeRoom.files[activePath] : null;
  const isViewer = myRole === 'viewer';

  const handleEditorMount: OnMount = (editor) => {
    setEditorInstance(editor);
    setCurrentModel(editor.getModel());
    editor.onDidChangeModel(() => {
      setCurrentModel(editor.getModel());
    });
  };

  useEffect(() => {
    if (bindingRef.current) {
      bindingRef.current.destroy();
      bindingRef.current = null;
    }
    setBindingActive(false);

    if (!editorInstance || !currentModel || !yDoc || !yProvider || !activePath) {
      return;
    }

    // Ensure the Monaco model actually corresponds to activePath before binding
    const modelPath = currentModel.uri.path.replace(/^\/+/, '');
    if (modelPath !== activePath) {
      return;
    }

    const yFiles = yDoc.getMap<Y.Text>('files');

    const attachBinding = () => {
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
      const yText = yFiles.get(activePath);
      if (!yText) return false;

      bindingRef.current = new MonacoBinding(
        yText,
        currentModel,
        new Set([editorInstance]),
        yProvider.awareness
      );
      setBindingActive(true);
      return true;
    };

    if (!attachBinding()) {
      const observer = () => {
        if (attachBinding()) {
          yFiles.unobserve(observer);
        }
      };
      yFiles.observe(observer);
      return () => {
        yFiles.unobserve(observer);
        if (bindingRef.current) {
          bindingRef.current.destroy();
          bindingRef.current = null;
        }
        setBindingActive(false);
      };
    }

    return () => {
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
      setBindingActive(false);
    };
  }, [editorInstance, currentModel, activePath, yDoc, yProvider, ySynced]);

  // Render per-collaborator cursor colors & display name labels
  useEffect(() => {
    if (!yProvider || !yDoc) {
      setRemoteCursorCss('');
      return;
    }
    const updateCursorStyles = () => {
      const rules: string[] = [];
      yProvider.awareness.getStates().forEach((state, clientId) => {
        if (clientId === yDoc.clientID) return;
        const user = state?.user as { name?: string; color?: string } | undefined;
        const color = /^#[0-9a-fA-F]{3,8}$/.test(user?.color ?? '')
          ? user!.color!
          : '#818cf8';
        const safeName = (user?.name || 'Teammate').replace(/["\\]/g, '');
        rules.push(`
          .yRemoteSelection-${clientId} { background-color: ${color}33; }
          .yRemoteSelectionHead-${clientId} { border-color: ${color}; }
          .yRemoteSelectionHead-${clientId}::after {
            content: "${safeName}";
            background: ${color};
            color: #09090b;
            border: none;
            font-size: 10px;
            font-weight: 700;
            padding: 1px 5px;
            border-radius: 3px;
            top: -16px;
            left: -2px;
            white-space: nowrap;
            pointer-events: none;
          }
        `);
      });
      setRemoteCursorCss(rules.join('\n'));
    };
    updateCursorStyles();
    yProvider.awareness.on('change', updateCursorStyles);
    return () => {
      yProvider.awareness.off('change', updateCursorStyles);
    };
  }, [yDoc, yProvider]);

  if (!activeRoom) return null;

  const breadcrumbs = activePath ? activePath.split('/') : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-[#0c0c0f]">
      {remoteCursorCss && <style>{remoteCursorCss}</style>}
      {/* Open Tabs Strip */}
      <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800/80 dark:bg-[#111115]">
        <div className="flex min-w-0 flex-1 items-center overflow-x-auto">
          {activeRoom.openTabs.length === 0 ? (
            <div className="px-3 py-2 text-xs text-zinc-400">No open editors</div>
          ) : (
            activeRoom.openTabs.map((tabPath) => {
              const fileName = tabPath.split('/').pop() ?? tabPath;
              const isSelected = tabPath === activePath;
              return (
                <div
                  key={tabPath}
                  className={`group flex shrink-0 items-center gap-2 border-r border-zinc-200 px-3 py-2 text-xs transition dark:border-zinc-800/80 ${
                    isSelected
                      ? 'border-t-2 border-t-indigo-500 bg-white font-medium text-zinc-900 dark:bg-[#0c0c0f] dark:text-zinc-100'
                      : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900/60 dark:hover:text-zinc-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectFile(tabPath)}
                    className="max-w-[140px] truncate"
                    title={tabPath}
                  >
                    {fileName}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tabPath);
                    }}
                    aria-label={`Close ${fileName}`}
                    className="rounded p-0.5 text-zinc-400 opacity-60 hover:bg-zinc-200 hover:text-zinc-900 group-hover:opacity-100 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 px-2">
          <button
            type="button"
            onClick={() => setWordWrap((w) => (w === 'on' ? 'off' : 'on'))}
            title="Toggle word wrap"
            className={`rounded p-1.5 text-xs ${
              wordWrap === 'on'
                ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                : 'text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800'
            }`}
          >
            <WrapText className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimapEnabled((m) => !m)}
            title="Toggle minimap"
            className={`hidden rounded px-2 py-1 text-[11px] font-medium sm:inline-flex ${
              minimapEnabled
                ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                : 'text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            title="Toggle bottom drawer"
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            {drawerOpen ? (
              <PanelBottomClose className="h-3.5 w-3.5" />
            ) : (
              <PanelBottomOpen className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Breadcrumb Bar */}
      {activeFile && (
        <div className="flex items-center justify-between border-b border-zinc-200/80 px-3 py-1 text-[11px] text-zinc-500 dark:border-zinc-800/60 dark:text-zinc-400">
          <div className="flex items-center gap-1 overflow-x-auto">
            {breadcrumbs.map((segment, i) => (
              <React.Fragment key={`${segment}-${i}`}>
                {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-zinc-400" />}
                <span
                  className={
                    i === breadcrumbs.length - 1
                      ? 'font-medium text-zinc-800 dark:text-zinc-200'
                      : ''
                  }
                >
                  {segment}
                </span>
              </React.Fragment>
            ))}
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase text-zinc-400">
            {bindingActive && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live Sync
              </span>
            )}
            {isViewer && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-500">
                <Lock className="h-2.5 w-2.5" />
                Read-only
              </span>
            )}
            <span>{activeFile.language}</span>
          </div>
        </div>
      )}

      {/* Monaco Editor / Empty State */}
      <div className="relative min-h-0 flex-1">
        {activeFile ? (
          <Editor
            height="100%"
            path={activeFile.path}
            language={activeFile.language}
            defaultValue={activeFile.content}
            theme={theme === 'dark' ? 'vs-dark' : 'vs'}
            onMount={handleEditorMount}
            onChange={(val) => {
              // MonacoBinding syncs CRDT edits directly; fallback only if yDoc isn't attached.
              if (!yDoc && val !== undefined) {
                updateFileContent(activeFile.path, val);
              }
            }}
            loading={
              <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                Initializing Monaco Editor...
              </div>
            }
            options={{
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: 13,
              lineHeight: 20,
              minimap: { enabled: minimapEnabled },
              wordWrap,
              readOnly: isViewer,
              smoothScrolling: true,
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              padding: { top: 12, bottom: 12 },
              bracketPairColorization: { enabled: true },
            }}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-100 text-indigo-500 dark:border-zinc-800 dark:bg-zinc-900">
              <Code2 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              No file currently open
            </h3>
            <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
              Select a file from the Explorer, press Quick Open, or create a new file to start coding.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenQuickSearch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Search className="h-3.5 w-3.5" />
                Quick Open (Ctrl+K)
              </button>
              {!isViewer && (
                <button
                  type="button"
                  onClick={onCreateNewFile}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  New File
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Output / Activity Drawer */}
      {drawerOpen && (
        <div className="flex h-44 flex-col border-t border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-[#101014]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-1.5 dark:border-zinc-800">
            <div className="flex items-center gap-3 text-xs">
              {(['output', 'problems', 'activity'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDrawerTab(tab)}
                  className={`pb-0.5 font-medium capitalize ${
                    drawerTab === tab
                      ? 'border-b-2 border-indigo-500 text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded p-1 text-zinc-400 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 font-mono text-xs text-zinc-600 dark:text-zinc-300">
            {drawerTab === 'output' && (
              <div className="flex items-start gap-2">
                <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                <div>
                  <p>
                    [StudioMesh] Yjs CRDT sync active ({Object.keys(activeRoom.files).length} files,{' '}
                    {activeRoom.members.filter((m) => m.online).length} online).
                  </p>
                  <p className="mt-1 text-zinc-400">
                    Sandboxed preview runtime console capture is available in the Preview tab.
                  </p>
                </div>
              </div>
            )}
            {drawerTab === 'problems' && (
              <p className="text-zinc-400">No workspace syntax errors reported.</p>
            )}
            {drawerTab === 'activity' && (
              <div className="space-y-1">
                {activeRoom.chat.slice(-5).map((c) => (
                  <div key={c.id} className="flex items-center gap-2">
                    <FolderOpen className="h-3 w-3 text-indigo-400" />
                    <span className="text-zinc-400">[{c.senderName}]</span>
                    <span>{c.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
