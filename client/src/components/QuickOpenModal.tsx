import React, { useEffect, useMemo, useState } from 'react';
import { FileCode2, Search, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface QuickOpenModalProps {
  open: boolean;
  onClose: () => void;
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({ open, onClose }) => {
  const { activeRoom, selectFile } = useWorkspace();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
    }
  }, [open]);

  const matches = useMemo(() => {
    if (!activeRoom) return [];
    const paths = Object.keys(activeRoom.files).filter((p) => !p.endsWith('/.gitkeep'));
    const q = query.trim().toLowerCase();
    if (!q) return paths.slice(0, 12);
    return paths.filter((p) => p.toLowerCase().includes(q)).slice(0, 12);
  }, [activeRoom, query]);

  if (!open || !activeRoom) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-zinc-200 px-3.5 py-2.5 dark:border-zinc-800">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && matches[0]) {
                selectFile(matches[0]);
                onClose();
              }
            }}
            placeholder="Quick open file by path..."
            className="flex-1 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {matches.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-zinc-500">
              No matching files found.
            </p>
          ) : (
            matches.map((path) => (
              <button
                key={path}
                type="button"
                onClick={() => {
                  selectFile(path);
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-700 hover:bg-indigo-500/15 hover:text-indigo-500 dark:text-zinc-200 dark:hover:text-indigo-300"
              >
                <FileCode2 className="h-4 w-4 shrink-0 text-indigo-400" />
                <span className="truncate font-mono">{path}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
