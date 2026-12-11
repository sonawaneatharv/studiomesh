import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildFileTree, type FileTreeNode } from '../utils/fileTree';

function getFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json')) {
    return <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  }
  if (lower.endsWith('.md') || lower.endsWith('.txt')) {
    return <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  }
  if (lower.endsWith('.css')) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />;
  }
  if (lower.endsWith('.html')) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-orange-400" />;
  }
  if (lower.endsWith('.py')) {
    return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  }
  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />;
}

export const FileExplorer: React.FC = () => {
  const { activeRoom, myRole, selectFile, createFile, createFolder, renameFile, deleteFile } =
    useWorkspace();
  const canEdit = myRole === 'owner' || myRole === 'editor';

  const [filter, setFilter] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    src: true,
    'src/components': true,
    'src/data': true,
    'src/routes': true,
    'src/services': true,
    'src/types': true,
  });
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null);
  const [newPathInput, setNewPathInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const files = activeRoom?.files ?? {};

  const filteredFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return files;
    const subset: typeof files = {};
    for (const [path, file] of Object.entries(files)) {
      if (path.toLowerCase().includes(q)) {
        subset[path] = file;
      }
    }
    return subset;
  }, [files, filter]);

  const tree = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => ({ ...prev, [path]: !(prev[path] ?? true) }));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createMode) return;
    const res =
      createMode === 'file' ? createFile(newPathInput) : createFolder(newPathInput);
    if (!res.ok) {
      setInputError(res.error ?? 'Invalid path');
      return;
    }
    setCreateMode(null);
    setNewPathInput('');
    setInputError(null);
  };

  const handleRenameSubmit = (e: React.FormEvent, oldPath: string) => {
    e.preventDefault();
    const res = renameFile(oldPath, renameValue);
    if (!res.ok) {
      setInputError(res.error ?? 'Could not rename file');
      return;
    }
    setRenamingPath(null);
    setRenameValue('');
    setInputError(null);
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    if (node.type === 'folder') {
      const isExpanded = filter.trim() ? true : (expandedFolders[node.path] ?? true);
      return (
        <div key={`folder:${node.path}`}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className="group flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs font-medium text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100"
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            )}
            {isExpanded ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {isExpanded && node.children?.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    if (node.name === '.gitkeep') {
      return null;
    }

    const isActive = activeRoom?.activeFile === node.path;
    const isRenaming = renamingPath === node.path;

    if (isRenaming) {
      return (
        <form
          key={`rename:${node.path}`}
          onSubmit={(e) => handleRenameSubmit(e, node.path)}
          style={{ paddingLeft: `${depth * 12 + 22}px` }}
          className="my-0.5 pr-2"
        >
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => setRenamingPath(null)}
            className="w-full rounded border border-indigo-500 bg-white px-2 py-0.5 text-xs text-zinc-900 outline-none dark:bg-zinc-900 dark:text-zinc-100"
          />
        </form>
      );
    }

    return (
      <div
        key={`file:${node.path}`}
        style={{ paddingLeft: `${depth * 12 + 22}px` }}
        className={`group flex items-center justify-between rounded-md py-1 pr-1.5 text-xs transition ${
          isActive
            ? 'bg-indigo-500/15 font-medium text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
            : 'text-zinc-700 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800/70'
        }`}
      >
        <button
          type="button"
          onClick={() => selectFile(node.path)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          title={node.path}
        >
          {getFileIcon(node.name)}
          <span className="truncate">{node.name}</span>
        </button>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
            <button
              type="button"
              onClick={() => {
                setRenamingPath(node.path);
                setRenameValue(node.path);
                setInputError(null);
              }}
              title="Rename file"
              className="rounded p-1 text-zinc-400 hover:bg-zinc-300/60 hover:text-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => deleteFile(node.path)}
              title="Delete file"
              className="rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800/80">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          Explorer
        </span>
        {canEdit && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setCreateMode('file');
                setNewPathInput('');
                setInputError(null);
              }}
              title="New File"
              className="rounded p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateMode('folder');
                setNewPathInput('');
                setInputError(null);
              }}
              title="New Folder"
              className="rounded p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="border-b border-zinc-200 p-2 dark:border-zinc-800/80">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter files..."
            aria-label="Filter files"
            className="w-full rounded-md border border-zinc-200 bg-zinc-50 py-1 pl-8 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              aria-label="Clear filter"
              className="absolute right-2 top-1.5 text-zinc-400 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {createMode && (
        <form
          onSubmit={handleCreateSubmit}
          className="border-b border-zinc-200 bg-zinc-100/70 p-2 dark:border-zinc-800 dark:bg-zinc-900/70"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
            <span>{createMode === 'file' ? 'New file path' : 'New folder path'}</span>
            <button
              type="button"
              onClick={() => {
                setCreateMode(null);
                setInputError(null);
              }}
              className="text-zinc-400 hover:text-zinc-200"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <input
            autoFocus
            value={newPathInput}
            onChange={(e) => setNewPathInput(e.target.value)}
            placeholder={createMode === 'file' ? 'src/utils/format.ts' : 'src/hooks'}
            className="w-full rounded border border-indigo-500/60 bg-white px-2 py-1 text-xs text-zinc-900 outline-none dark:bg-zinc-950 dark:text-zinc-100"
          />
          {inputError && <p className="mt-1 text-[11px] text-rose-400">{inputError}</p>}
          <div className="mt-1.5 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setCreateMode(null)}
              className="rounded px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-indigo-600 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-500"
            >
              Create
            </button>
          </div>
        </form>
      )}

      {inputError && !createMode && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-400">
          {inputError}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-1.5 py-2">
        {tree.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {filter ? 'No files match your filter' : 'Workspace has no files yet'}
            </p>
            <button
              type="button"
              onClick={() => {
                setFilter('');
                setCreateMode('file');
              }}
              className="mt-2 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Create first file
            </button>
          </div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>
    </div>
  );
};
