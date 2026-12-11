import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Code2,
  Eye,
  FileText,
  FolderTree,
  LayoutGrid,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Presentation,
  Search,
  Share2,
  Shield,
  Sun,
  Users,
} from 'lucide-react';
import type { WorkspaceTab } from '../../../shared/src/index.ts';
import { useWorkspace } from '../context/WorkspaceContext';
import { AgentPanel, type AgentJumpRequest } from './AgentPanel';
import { CodeEditorPane } from './CodeEditorPane';
import { FileExplorer } from './FileExplorer';
import { QuickOpenModal } from './QuickOpenModal';
import { TeamPanel } from './TeamPanel';
import {
  ArchitectureView,
  DocumentsView,
  PresentationsView,
  PreviewView,
} from './WorkspaceViews';

interface WorkspaceIDEProps {
  onExitToDashboard: () => void;
}

const WORKSPACE_TABS: {
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'architecture', label: 'Architecture', icon: Network },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'presentations', label: 'Presentations', icon: Presentation },
];

export const WorkspaceIDE: React.FC<WorkspaceIDEProps> = ({ onExitToDashboard }) => {
  const {
    activeRoom,
    myRole,
    roomSummaries,
    openRoom,
    theme,
    toggleTheme,
    connectionState,
    syncStatusMessage,
    createFile,
    selectFile,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('code');
  const [leftSection, setLeftSection] = useState<'explorer' | 'team' | 'access'>('explorer');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'left' | 'right'>('none');
  const [quickOpen, setQuickOpen] = useState(false);
  const [roomSwitcherOpen, setRoomSwitcherOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [agentJumpRequest, setAgentJumpRequest] = useState<AgentJumpRequest | null>(null);

  const handleAskArchitect = (nodePath: string) => {
    setRightOpen(true);
    setAgentJumpRequest({
      id: Date.now(),
      agent: 'architect',
      prompt: `Explain the architecture role, incoming/outgoing imports, and improvements for ${nodePath}.`,
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        setQuickOpen(true);
      } else if (e.key === 'Escape') {
        setRoomSwitcherOpen(false);
        setMobilePanel('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!activeRoom) return null;

  const handleCopyShareLink = async () => {
    const url =
      myRole === 'owner'
        ? `${window.location.origin}/?room=${encodeURIComponent(activeRoom.id)}&token=${encodeURIComponent(activeRoom.access.inviteToken)}`
        : `${window.location.origin}/?room=${encodeURIComponent(activeRoom.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1800);
    } catch {
      setLeftSection('access');
      setLeftOpen(true);
    }
  };

  const handleCreateQuickFile = () => {
    const name = window.prompt('Enter new file path (e.g., src/helpers.ts):');
    if (name) {
      createFile(name);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-zinc-100 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
      {/* Top IDE Header */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-2.5 sm:px-3.5 dark:border-zinc-800/80 dark:bg-[#0e0e12]">
        {/* Left: Dashboard + Room Switcher */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onExitToDashboard}
            title="Back to Dashboard"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white hover:opacity-90"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>

          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setRoomSwitcherOpen((o) => !o)}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <span className="max-w-[130px] truncate sm:max-w-[180px]">
                {activeRoom.name}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            </button>

            {roomSwitcherOpen && (
              <div className="absolute left-0 top-9 z-40 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Switch Room
                </div>
                {roomSummaries.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      openRoom(r.id);
                      setRoomSwitcherOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                      r.id === activeRoom.id
                        ? 'bg-indigo-500/15 font-medium text-indigo-500 dark:text-indigo-300'
                        : 'text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="truncate">{r.name}</span>
                    {r.id === activeRoom.id && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
                <div className="mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setRoomSwitcherOpen(false);
                      onExitToDashboard();
                    }}
                    className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-indigo-500 hover:bg-indigo-500/10"
                  >
                    All Rooms & Dashboard
                  </button>
                </div>
              </div>
            )}
          </div>

          <span className="hidden rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-indigo-500 sm:inline-block dark:text-indigo-300">
            {myRole}
          </span>
        </div>

        {/* Center: Workspace Mode Tabs */}
        <nav
          role="tablist"
          aria-label="Workspace views"
          className="hidden items-center gap-1 rounded-lg bg-zinc-100 p-0.5 md:flex dark:bg-zinc-900"
        >
          {WORKSPACE_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-indigo-500 ${
                  selected
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Connection, Share, Theme, Panel Toggles */}
        <div className="flex items-center gap-1.5">
          <span
            title={syncStatusMessage || `Sync status: ${connectionState}`}
            className="hidden items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium capitalize text-zinc-600 lg:inline-flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connectionState === 'connected'
                  ? 'bg-emerald-400'
                  : connectionState === 'connecting' || connectionState === 'reconnecting'
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-rose-400'
              }`}
            />
            {connectionState}
          </span>

          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            title="Quick Open (Ctrl+K)"
            className="hidden items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 sm:inline-flex dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Search</span>
          </button>

          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{copiedShare ? 'Copied' : 'Share'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Desktop panel toggles */}
          <button
            type="button"
            onClick={() => setLeftOpen((o) => !o)}
            title="Toggle left sidebar"
            className="hidden rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 lg:inline-flex dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((o) => !o)}
            title="Toggle AI panel"
            className="hidden rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 lg:inline-flex dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <PanelRight className="h-4 w-4" />
          </button>

          {/* Mobile drawer triggers */}
          <button
            type="button"
            onClick={() => setMobilePanel((p) => (p === 'left' ? 'none' : 'left'))}
            aria-label="Toggle mobile explorer"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 lg:hidden dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <FolderTree className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel((p) => (p === 'right' ? 'none' : 'right'))}
            aria-label="Toggle mobile AI agents"
            className="rounded-lg p-1.5 text-indigo-500 hover:bg-indigo-500/10 lg:hidden"
          >
            <Bot className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Mobile View Switcher Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-2 py-1.5 md:hidden dark:border-zinc-800 dark:bg-[#0e0e12]">
        {WORKSPACE_TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                selected
                  ? 'bg-indigo-600 text-white'
                  : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Reconnect / Sync Alert Strip */}
      {syncStatusMessage && connectionState !== 'connected' && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-600 dark:text-amber-300"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
          <span>{syncStatusMessage}</span>
        </div>
      )}

      {/* Main 3-Pane IDE Body */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Left Rail + Collapsible Sidebar */}
        <div className="hidden shrink-0 lg:flex">
          <div className="flex w-11 flex-col items-center gap-2 border-r border-zinc-200 bg-zinc-50 py-2.5 dark:border-zinc-800/80 dark:bg-[#0e0e12]">
            <button
              type="button"
              onClick={() => {
                setLeftSection('explorer');
                setLeftOpen(true);
              }}
              title="Explorer"
              className={`rounded-lg p-2 ${
                leftOpen && leftSection === 'explorer'
                  ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                  : 'text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <FolderTree className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLeftSection('team');
                setLeftOpen(true);
              }}
              title="Team & Chat"
              className={`rounded-lg p-2 ${
                leftOpen && leftSection === 'team'
                  ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                  : 'text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <Users className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLeftSection('access');
                setLeftOpen(true);
              }}
              title="Room Access & Invite"
              className={`rounded-lg p-2 ${
                leftOpen && leftSection === 'access'
                  ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-300'
                  : 'text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <Shield className="h-4 w-4" />
            </button>
          </div>

          {leftOpen && (
            <aside className="w-64 shrink-0 border-r border-zinc-200 bg-zinc-50 dark:border-zinc-800/80 dark:bg-[#111115]">
              {leftSection === 'explorer' && <FileExplorer />}
              {leftSection === 'team' && <TeamPanel key="team" initialTab="team" />}
              {leftSection === 'access' && <TeamPanel key="access" initialTab="access" />}
            </aside>
          )}
        </div>

        {/* Center Workspace Stage */}
        <main className="min-w-0 flex-1 overflow-hidden">
          {activeTab === 'code' && (
            <CodeEditorPane
              onOpenQuickSearch={() => setQuickOpen(true)}
              onCreateNewFile={handleCreateQuickFile}
            />
          )}
          {activeTab === 'preview' && <PreviewView />}
          {activeTab === 'architecture' && (
            <ArchitectureView
              onOpenFileInCode={(filePath) => {
                selectFile(filePath);
                setActiveTab('code');
              }}
              onAskArchitect={handleAskArchitect}
            />
          )}
          {activeTab === 'documents' && <DocumentsView />}
          {activeTab === 'presentations' && <PresentationsView />}
        </main>

        {/* Desktop Right AI Panel */}
        {rightOpen && (
          <aside className="hidden w-80 shrink-0 border-l border-zinc-200 lg:block xl:w-96 dark:border-zinc-800/80">
            <AgentPanel
              jumpRequest={agentJumpRequest}
              onOpenTab={(tab) => {
                setActiveTab(tab);
                setMobilePanel('none');
              }}
            />
          </aside>
        )}

        {/* Mobile Overlay Drawers */}
        {mobilePanel !== 'none' && (
          <div
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            onClick={() => setMobilePanel('none')}
          >
            <div
              className={`absolute bottom-0 top-0 w-80 max-w-[85vw] bg-white shadow-2xl dark:bg-[#111115] ${
                mobilePanel === 'left' ? 'left-0' : 'right-0'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {mobilePanel === 'left' ? (
                <div className="flex h-full flex-col">
                  <div className="flex border-b border-zinc-200 dark:border-zinc-800">
                    {(['explorer', 'team', 'access'] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setLeftSection(sec)}
                        className={`flex-1 py-2.5 text-xs font-medium capitalize ${
                          leftSection === sec
                            ? 'border-b-2 border-indigo-500 text-indigo-500'
                            : 'text-zinc-500'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                  <div className="min-h-0 flex-1">
                    {leftSection === 'explorer' && <FileExplorer />}
                    {leftSection === 'team' && <TeamPanel key="m-team" initialTab="team" />}
                    {leftSection === 'access' && <TeamPanel key="m-access" initialTab="access" />}
                  </div>
                </div>
              ) : (
                <AgentPanel
                  jumpRequest={agentJumpRequest}
                  onOpenTab={(tab) => {
                    setActiveTab(tab);
                    setMobilePanel('none');
                  }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <QuickOpenModal open={quickOpen} onClose={() => setQuickOpen(false)} />
    </div>
  );
};
