import React, { useEffect, useState } from 'react';
import { ArrowRight, Code2, Loader2, UserRound } from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceIDE } from './components/WorkspaceIDE';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';

const AppShell: React.FC = () => {
  const {
    activeRoom,
    activeRoomId,
    isLoadingRoom,
    displayName,
    hasSavedSession,
    openRoom,
    exitRoom,
    roomError,
  } = useWorkspace();

  const [pendingInvite, setPendingInvite] = useState<{
    roomId: string;
    token?: string;
  } | null>(null);
  const [joinNameInput, setJoinNameInput] = useState(displayName);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const tokenParam = params.get('token') || undefined;
    if (!roomParam || activeRoomId) return;

    if (hasSavedSession(roomParam)) {
      void openRoom(roomParam, tokenParam);
    } else {
      setJoinNameInput(displayName);
      setPendingInvite({ roomId: roomParam, token: tokenParam });
    }
  }, []);

  if (isLoadingRoom) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-zinc-50 text-zinc-700 dark:bg-[#09090b] dark:text-zinc-200">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
        <p className="text-xs font-medium">Loading collaborative workspace...</p>
      </div>
    );
  }

  if (activeRoom) {
    return (
      <WorkspaceIDE
        onExitToDashboard={() => {
          window.history.replaceState({}, '', '/');
          setPendingInvite(null);
          exitRoom();
        }}
      />
    );
  }

  if (pendingInvite) {
    const handleJoinInvite = async (e: React.FormEvent) => {
      e.preventDefault();
      const clean = joinNameInput.trim();
      if (!clean) return;
      await openRoom(pendingInvite.roomId, pendingInvite.token, clean);
      setPendingInvite(null);
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111115]">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold">Join Collaborative Room</h1>
              <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Room: {pendingInvite.roomId}
              </p>
            </div>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Enter your name so your teammates recognize your cursor, edits, and chat messages.
          </p>

          <form onSubmit={(e) => void handleJoinInvite(e)} className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
                <UserRound className="h-3.5 w-3.5 text-indigo-400" />
                Your Display Name
              </label>
              <input
                autoFocus
                required
                maxLength={40}
                value={joinNameInput}
                onChange={(e) => setJoinNameInput(e.target.value)}
                placeholder="e.g., Atharv, Priya, Rohan..."
                className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>

            {roomError && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                {roomError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, '', '/');
                  setPendingInvite(null);
                }}
                className="rounded-lg px-3 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                Back to Dashboard
              </button>
              <button
                type="submit"
                disabled={!joinNameInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                Join Room
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return <DashboardView />;
};

export function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <AppShell />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

export default App;
