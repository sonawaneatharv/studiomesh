import React, { useState } from 'react';
import {
  ArrowRight,
  Code2,
  FolderKanban,
  Layers,
  Link2,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { TemplateId } from '../../../shared/src/index.ts';
import { PROJECT_TEMPLATES } from '../data/templates';
import { useWorkspace } from '../context/WorkspaceContext';

export const DashboardView: React.FC = () => {
  const {
    roomSummaries,
    displayName,
    setDisplayName,
    theme,
    toggleTheme,
    createRoom,
    openRoom,
    deleteRoom,
    roomError,
    clearRoomError,
  } = useWorkspace();

  const [navSection, setNavSection] = useState<'rooms' | 'templates' | 'join'>('rooms');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateId>('react-web');
  const [roomName, setRoomName] = useState('');
  const [roomDescription, setRoomDescription] = useState('');
  const [creatorName, setCreatorName] = useState(displayName);
  const [joinInput, setJoinInput] = useState('');
  const [joinTokenInput, setJoinTokenInput] = useState('');
  const [joinName, setJoinName] = useState(displayName);
  const [joinFeedback, setJoinFeedback] = useState<string | null>(null);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const owner = creatorName.trim() || displayName.trim() || 'Room Owner';
    setDisplayName(owner);
    await createRoom({
      name: roomName || 'Untitled Student Project',
      description: roomDescription,
      templateId: selectedTemplate,
      displayName: owner,
    });
    setShowCreateModal(false);
    setRoomName('');
    setRoomDescription('');
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinFeedback(null);
    const trimmed = joinInput.trim();
    if (!trimmed) {
      setJoinFeedback('Paste a Room ID or invite link to join.');
      return;
    }
    const cleanJoinName = joinName.trim() || displayName.trim();
    if (!cleanJoinName) {
      setJoinFeedback('Enter your display name so teammates recognize you.');
      return;
    }
    setDisplayName(cleanJoinName);
    let extractedId = trimmed;
    let extractedToken = joinTokenInput.trim() || undefined;
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const parsed = new URL(trimmed);
        extractedId = parsed.searchParams.get('room') || trimmed;
        extractedToken = parsed.searchParams.get('token') || extractedToken;
      }
    } catch {
      // treat as raw ID
    }
    await openRoom(extractedId, extractedToken, joinName.trim() || displayName);
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 lg:flex-row dark:bg-[#09090b] dark:text-zinc-100">
      {/* Editron-inspired Dashboard Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white lg:w-64 lg:border-b-0 lg:border-r dark:border-zinc-800/80 dark:bg-[#0e0e12]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
              <Code2 className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight">StudioMesh</span>
              <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                Collaborative Student IDE
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="rounded-lg border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-100 lg:hidden dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col">
          <button
            type="button"
            onClick={() => setNavSection('rooms')}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              navSection === 'rooms'
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/60'
            }`}
          >
            <FolderKanban className="h-4 w-4" />
            Project Rooms
          </button>
          <button
            type="button"
            onClick={() => setNavSection('templates')}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              navSection === 'templates'
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/60'
            }`}
          >
            <Layers className="h-4 w-4" />
            Starter Templates
          </button>
          <button
            type="button"
            onClick={() => setNavSection('join')}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
              navSection === 'join'
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/60'
            }`}
          >
            <Link2 className="h-4 w-4" />
            Join Room
          </button>
        </nav>

        <div className="hidden border-t border-zinc-200 p-4 lg:block dark:border-zinc-800/80">
          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Your Display Name
          </label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Enter your name..."
            className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={toggleTheme}
            className="mt-3 flex w-full items-center justify-between rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            <span>{theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
            {theme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Dashboard Content */}
      <main className="flex-1 overflow-y-auto px-5 py-7 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-6xl">
          {/* Header Banner */}
          <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-6 sm:flex-row sm:items-center dark:border-zinc-800/80">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-500 dark:text-indigo-300">
                <Sparkles className="h-3 w-3" />
                Code · Live Architecture · AI Agents · Docs & Slides
              </div>
              <h1 className="mt-2 text-2xl font-bold tracking-tight">
                {navSection === 'rooms'
                  ? 'Collaborative Workspaces'
                  : navSection === 'templates'
                    ? 'Starter Project Templates'
                    : 'Join a Team Room'}
              </h1>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Build software together in real time with specialized Coding, Research, Docs, Presentation, and Architect agents.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setNavSection('join')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Link2 className="h-3.5 w-3.5" />
                Join via Link
              </button>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                New Room
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {roomError && (
            <div className="mt-5 flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-300">
              <span>{roomError}</span>
              <button
                type="button"
                onClick={clearRoomError}
                className="rounded p-1 hover:bg-rose-500/15"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Section Views */}
          {navSection === 'rooms' && (
            <div className="mt-6 space-y-8">
              <div>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Your Rooms ({roomSummaries.length})
                </h2>

                {roomSummaries.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-800 dark:bg-[#111115]">
                    <p className="text-sm font-medium">No project rooms yet</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Create a collaborative room from a template or join a teammate&apos;s room.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create First Room
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {roomSummaries.map((room) => (
                      <div
                        key={room.id}
                        className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 transition hover:border-indigo-500/60 hover:shadow-md dark:border-zinc-800 dark:bg-[#111115]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="rounded-md bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-500 dark:text-indigo-300">
                              {room.template}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteRoom(room.id)}
                              title="Delete local room"
                              className="rounded p-1 text-zinc-400 opacity-0 transition hover:bg-rose-500/10 hover:text-rose-400 group-hover:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <h3 className="mt-3 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                            {room.name}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">
                            {room.description}
                          </p>
                        </div>

                        <div className="mt-5 flex items-center justify-between border-t border-zinc-100 pt-3.5 dark:border-zinc-800/80">
                          <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" />
                              {room.memberCount}
                            </span>
                            <span>{room.fileCount} files</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => openRoom(room.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-600 dark:bg-zinc-800 dark:hover:bg-indigo-600"
                          >
                            Open IDE
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Start Templates */}
              <div>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Quick Launch Templates
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {PROJECT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setSelectedTemplate(tpl.id);
                        setRoomName(`${tpl.name} Room`);
                        setRoomDescription(tpl.tagline);
                        setShowCreateModal(true);
                      }}
                      className="flex flex-col items-start rounded-xl border border-zinc-200 bg-white p-4 text-left transition hover:border-indigo-500/60 dark:border-zinc-800 dark:bg-[#111115]"
                    >
                      <div
                        className={`mb-3 h-1.5 w-10 rounded-full bg-gradient-to-r ${tpl.accentColor}`}
                      />
                      <span className="text-sm font-semibold">{tpl.name}</span>
                      <span className="mt-1 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">
                        {tpl.tagline}
                      </span>
                      <div className="mt-3 flex flex-wrap gap-1">
                        {tpl.stack.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {navSection === 'templates' && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {PROJECT_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111115]"
                >
                  <div>
                    <div
                      className={`mb-3 h-1.5 w-12 rounded-full bg-gradient-to-r ${tpl.accentColor}`}
                    />
                    <h3 className="text-base font-semibold">{tpl.name}</h3>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      {tpl.tagline}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {tpl.stack.map((s) => (
                        <span
                          key={s}
                          className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      createRoom({
                        name: tpl.name,
                        description: tpl.tagline,
                        templateId: tpl.id,
                        displayName,
                      })
                    }
                    className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Create Room from Template
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {navSection === 'join' && (
            <div className="mt-6 max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111115]">
              <h2 className="text-base font-semibold">Join Existing Room</h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Enter a Room ID or paste an invite link shared by your teammate.
              </p>
              <form onSubmit={handleJoinSubmit} className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    Room ID or Invite URL
                  </label>
                  <input
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value)}
                    placeholder="rm_... or https://.../?room=rm_...&token=inv_..."
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    Invite Token (if entering raw Room ID)
                  </label>
                  <input
                    value={joinTokenInput}
                    onChange={(e) => setJoinTokenInput(e.target.value)}
                    placeholder="inv_... (auto-extracted from invite URLs)"
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">
                    Your Display Name
                  </label>
                  <input
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    placeholder="e.g., Priya"
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                  />
                </div>
                {joinFeedback && (
                  <p className="text-xs text-rose-500">{joinFeedback}</p>
                )}
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Join Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      </main>

      {/* Create Room Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Create Collaborative Room</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded p-1 text-zinc-400 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium">Your Display Name</label>
                <input
                  required
                  maxLength={40}
                  value={creatorName}
                  onChange={(e) => setCreatorName(e.target.value)}
                  placeholder="e.g., Atharv"
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Room Name</label>
                <input
                  autoFocus
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g., Sem 5 Capstone Team"
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">
                  Description (optional)
                </label>
                <input
                  value={roomDescription}
                  onChange={(e) => setRoomDescription(e.target.value)}
                  placeholder="Brief summary of what your team is building"
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Template</label>
                <select
                  value={selectedTemplate}
                  onChange={(e) => setSelectedTemplate(e.target.value as TemplateId)}
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
                >
                  {PROJECT_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Launch Workspace
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
