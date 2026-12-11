import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceIDE } from './components/WorkspaceIDE';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';

const AppShell: React.FC = () => {
  const { activeRoom, activeRoomId, isLoadingRoom, openRoom, exitRoom } = useWorkspace();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const tokenParam = params.get('token') || undefined;
    if (roomParam && !activeRoomId) {
      void openRoom(roomParam, tokenParam);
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
          exitRoom();
        }}
      />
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
