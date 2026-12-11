import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  History,
  KeyRound,
  Loader2,
  Network,
  Paperclip,
  Plus,
  Presentation,
  Save,
  Send,
  X,
} from 'lucide-react';
import type {
  AgentId,
  DeckDraftProposal,
  DocumentDraftProposal,
  FileEditProposal,
  ResearchAttachment,
  WorkspaceTab,
} from '../../../shared/src/index.ts';
import { useWorkspace } from '../context/WorkspaceContext';

interface AgentMeta {
  id: AgentId;
  label: string;
  shortLabel: string;
  description: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}

const AGENTS: AgentMeta[] = [
  {
    id: 'coding',
    label: 'Coding Agent',
    shortLabel: 'Coding',
    description: 'Explains, debugs, and proposes approved edits across project files.',
    placeholder: 'Ask Coding Agent to explain code, debug, or propose an edit...',
    icon: Code2,
  },
  {
    id: 'research',
    label: 'Research Agent',
    shortLabel: 'Research',
    description: 'Researches topics with source links, citations, and uploaded materials.',
    placeholder: 'Ask Research Agent to find references and citations...',
    icon: BookOpen,
  },
  {
    id: 'documentation',
    label: 'Documentation Agent',
    shortLabel: 'Docs',
    description: 'Drafts README, SRS, and project report sections from real code.',
    placeholder: 'Ask Docs Agent to draft README, SRS, or report sections...',
    icon: FileText,
  },
  {
    id: 'presentation',
    label: 'Presentation Agent',
    shortLabel: 'Slides',
    description: 'Generates structured slide decks from codebase & docs with export.',
    placeholder: 'Ask Slides Agent to build a project presentation...',
    icon: Presentation,
  },
  {
    id: 'architect',
    label: 'Architect Agent',
    shortLabel: 'Architect',
    description: 'Explains system architecture and supports the live dependency graph.',
    placeholder: 'Ask Architect Agent about module coupling and structure...',
    icon: Network,
  },
];

const ProposalCard: React.FC<{
  proposal: FileEditProposal;
  conversationId: string;
  messageId: string;
  index: number;
  canEdit: boolean;
}> = ({ proposal, conversationId, messageId, index, canEdit }) => {
  const { resolveProposal, selectFile } = useWorkspace();
  const [expanded, setExpanded] = useState(proposal.status === 'pending');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDecision = async (decision: 'approve' | 'reject') => {
    setBusy(true);
    setError(null);
    const res = await resolveProposal(conversationId, messageId, index, decision);
    if (!res.ok) setError(res.error || 'Action failed.');
    setBusy(false);
  };

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-700/80 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          )}
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
              proposal.action === 'create'
                ? 'bg-emerald-500/15 text-emerald-500'
                : proposal.action === 'delete'
                  ? 'bg-rose-500/15 text-rose-500'
                  : 'bg-indigo-500/15 text-indigo-400'
            }`}
          >
            {proposal.action}
          </span>
          <span className="truncate font-mono text-[11px] font-medium text-zinc-800 dark:text-zinc-200">
            {proposal.path}
          </span>
        </button>

        {proposal.status === 'approved' && (
          <button
            type="button"
            onClick={() => selectFile(proposal.path)}
            className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/25"
          >
            Applied
          </button>
        )}
        {proposal.status === 'rejected' && (
          <span className="shrink-0 rounded bg-zinc-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-400">
            Rejected
          </span>
        )}
      </div>

      {expanded && (
        <div className="border-t border-zinc-200 px-2.5 py-2 dark:border-zinc-800">
          <p className="text-[11px] text-zinc-600 dark:text-zinc-300">{proposal.summary}</p>
          {proposal.proposedContent !== undefined && proposal.action !== 'delete' && (
            <pre className="mt-2 max-h-44 overflow-auto rounded-md border border-zinc-200 bg-white p-2 font-mono text-[10px] leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              {proposal.proposedContent}
            </pre>
          )}
          {error && <p className="mt-1.5 text-[11px] text-rose-500">{error}</p>}

          {proposal.status === 'pending' && (
            <div className="mt-2 flex items-center justify-end gap-1.5">
              {!canEdit ? (
                <span className="text-[10px] text-amber-500">
                  Viewer role cannot apply edits
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDecision('reject')}
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[10px] font-medium text-zinc-600 hover:bg-zinc-200/70 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <X className="h-3 w-3" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDecision('approve')}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Check className="h-3 w-3" />
                    )}
                    Approve & Apply
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const AGENT_STARTER_PROMPTS: Record<AgentId, string[]> = {
  coding: [
    'Create a login view with validation and wire it into src/app.js',
    'Add search and category filtering to the dashboard',
  ],
  research: [
    'Find top 5 open-source HTML/JS game or UI repositories on GitHub with links',
    'Research modular ES architecture patterns and cite technical references',
  ],
  documentation: [
    'Generate a complete project README and technical overview from this codebase',
    'Draft an SRS section describing modules, state flow, and features',
  ],
  presentation: [
    'Create a 5-slide project demo deck covering architecture and features',
  ],
  architect: [
    'Explain how modules, entry points, and data flow connect across this project',
    'Identify any unreferenced files, tight coupling, or refactoring ideas',
  ],
};

export interface AgentJumpRequest {
  id: number;
  agent: AgentId;
  prompt?: string;
}

const DocumentDraftCard: React.FC<{
  draft: DocumentDraftProposal;
  conversationId: string;
  messageId: string;
  canEdit: boolean;
  onOpenDocuments?: () => void;
}> = ({ draft, conversationId, messageId, canEdit, onOpenDocuments }) => {
  const { saveDocumentDraft } = useWorkspace();
  const [content, setContent] = useState(draft.content);
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (writeToWorkspace: boolean) => {
    setBusy(true);
    setError(null);
    const res = await saveDocumentDraft(conversationId, messageId, content, writeToWorkspace);
    if (!res.ok) setError(res.error || 'Could not save document.');
    setBusy(false);
  };

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-700/80 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          )}
          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-indigo-400">
            {draft.kind}
          </span>
          <span className="truncate text-[11px] font-medium text-zinc-800 dark:text-zinc-200">
            {draft.title}
          </span>
        </button>
        {draft.status === 'saved' && (
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
            Saved
          </span>
        )}
      </div>

      {expanded && (
        <div className="border-t border-zinc-200 px-2.5 py-2 dark:border-zinc-800">
          <div className="mb-1.5 font-mono text-[10px] text-zinc-400">
            Target: {draft.filePath}
          </div>
          <textarea
            rows={6}
            value={content}
            disabled={!canEdit}
            onChange={(e) => setContent(e.target.value)}
            className="w-full rounded-md border border-zinc-200 bg-white p-2 font-mono text-[10px] leading-relaxed text-zinc-800 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
          />
          {error && <p className="mt-1 text-[11px] text-rose-500">{error}</p>}
          {draft.status === 'saved' && onOpenDocuments && (
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={onOpenDocuments}
                className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/25"
              >
                <FileText className="h-3 w-3" />
                Open Documents Tab
              </button>
            </div>
          )}
          {canEdit && (
            <div className="mt-2 flex flex-wrap justify-end gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSave(false)}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-200/70 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Save className="h-3 w-3" />
                Save to Docs Tab
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSave(true)}
                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                Save & Write File
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const DeckDraftCard: React.FC<{
  draft: DeckDraftProposal;
  conversationId: string;
  messageId: string;
  canEdit: boolean;
  onOpenPresentations?: () => void;
}> = ({ draft, conversationId, messageId, canEdit, onOpenPresentations }) => {
  const { applyDeckDraft } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleApply = async () => {
    setBusy(true);
    setError(null);
    const res = await applyDeckDraft(conversationId, messageId);
    if (!res.ok) setError(res.error || 'Could not apply slides.');
    setBusy(false);
  };

  return (
    <div className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-700/80 dark:bg-zinc-950">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[11px] font-semibold text-zinc-800 dark:text-zinc-100">
            {draft.title}
          </div>
          <div className="text-[10px] text-zinc-400">
            {draft.slides.length} slides ready for review
          </div>
        </div>
        {draft.status === 'applied' && (
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
            Applied
          </span>
        )}
      </div>

      <ol className="mt-2 space-y-1 border-t border-zinc-200 pt-2 text-[11px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
        {draft.slides.slice(0, 6).map((s, idx) => (
          <li key={s.id || idx} className="truncate">
            <span className="font-mono text-[10px] text-indigo-400">{idx + 1}.</span> {s.title}
          </li>
        ))}
        {draft.slides.length > 6 && (
          <li className="text-[10px] text-zinc-400">
            +{draft.slides.length - 6} more slides...
          </li>
        )}
      </ol>

      {error && <p className="mt-1.5 text-[11px] text-rose-500">{error}</p>}

      {draft.status === 'applied' && onOpenPresentations && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={onOpenPresentations}
            className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-500 hover:bg-emerald-500/25"
          >
            <Presentation className="h-3 w-3" />
            Open Presentations Tab
          </button>
        </div>
      )}

      {draft.status === 'pending' && canEdit && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleApply()}
            className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            Apply to Presentations Tab
          </button>
        </div>
      )}
    </div>
  );
};

export const AgentPanel: React.FC<{
  onOpenTab?: (tab: WorkspaceTab) => void;
  jumpRequest?: AgentJumpRequest | null;
}> = ({ onOpenTab, jumpRequest }) => {
  const {
    activeRoom,
    myRole,
    aiStatus,
    byokApiKey,
    setByokApiKey,
    agentBusy,
    selectFile,
    createAgentConversation,
    selectAgentConversation,
    submitAgentPrompt,
    resolveAllProposals,
  } = useWorkspace();

  const [selectedAgent, setSelectedAgent] = useState<AgentId>('coding');
  const [showHistory, setShowHistory] = useState(false);
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [keyDraft, setKeyDraft] = useState(byokApiKey);
  const [prompt, setPrompt] = useState('');
  const [docKind, setDocKind] = useState<'readme' | 'srs' | 'report' | 'notes'>('readme');
  const [attachments, setAttachments] = useState<ResearchAttachment[]>([]);
  const [batchBusyMsgId, setBatchBusyMsgId] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<{ msgId: string; error: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastJumpIdRef = useRef<number>(0);

  useEffect(() => {
    if (!jumpRequest || jumpRequest.id === lastJumpIdRef.current) return;
    lastJumpIdRef.current = jumpRequest.id;
    setSelectedAgent(jumpRequest.agent);
    setShowHistory(false);
    if (jumpRequest.prompt) {
      setPrompt(jumpRequest.prompt);
    }
  }, [jumpRequest]);

  if (!activeRoom) return null;

  const canEdit = myRole === 'owner' || myRole === 'editor';
  const meta = AGENTS.find((a) => a.id === selectedAgent) ?? AGENTS[0];
  const conversations = activeRoom.agentConversations[selectedAgent] ?? [];
  const activeConvId =
    activeRoom.activeConversationIds[selectedAgent] ?? conversations[0]?.id;
  const activeConversation =
    conversations.find((c) => c.id === activeConvId) ?? conversations[0];
  const isBusy = Boolean(agentBusy[selectedAgent]);
  const hasKey = aiStatus.serverConfigured || Boolean(byokApiKey);

  const fileCount = Object.keys(activeRoom.files).filter(
    (p) => !p.endsWith('/.gitkeep')
  ).length;

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setAttachments((prev) => [
      ...prev.filter((a) => a.name !== file.name),
      { name: file.name, content: text.slice(0, 12000) },
    ]);
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isBusy) return;
    const text = prompt;
    setPrompt('');
    await submitAgentPrompt(selectedAgent, text, {
      attachments: selectedAgent === 'research' ? attachments : undefined,
      docKind: selectedAgent === 'documentation' ? docKind : undefined,
    });
  };

  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-[#111115]">
      {/* Agent Header */}
      <div className="border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-500/15 text-indigo-400">
              <Bot className="h-3.5 w-3.5" />
            </div>
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              AI Workspace Agents
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setKeyDraft(byokApiKey);
                setShowKeyConfig((k) => !k);
                setShowHistory(false);
              }}
              title="API key & model configuration"
              className={`rounded p-1 text-xs ${
                showKeyConfig
                  ? 'bg-indigo-500/15 text-indigo-400'
                  : hasKey
                    ? 'text-emerald-500 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                    : 'text-amber-500 hover:bg-zinc-200 dark:hover:bg-zinc-800'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowHistory((h) => !h);
                setShowKeyConfig(false);
              }}
              title="Conversation history"
              className={`rounded p-1 text-xs ${
                showHistory
                  ? 'bg-indigo-500/15 text-indigo-400'
                  : 'text-zinc-500 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800'
              }`}
            >
              <History className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                void createAgentConversation(selectedAgent);
                setShowHistory(false);
              }}
              title={canEdit ? 'New conversation' : 'Viewers cannot start new agent sessions'}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Plus className="h-3 w-3" />
              New
            </button>
          </div>
        </div>

        {/* Agent Switcher Pills */}
        <div className="mt-2.5 grid grid-cols-5 gap-1 rounded-lg bg-zinc-200/70 p-1 dark:bg-zinc-900">
          {AGENTS.map((agent) => {
            const Icon = agent.icon;
            const active = agent.id === selectedAgent;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => {
                  setSelectedAgent(agent.id);
                  setShowHistory(false);
                }}
                title={agent.label}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[10px] font-medium transition ${
                  active
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{agent.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* BYOK / Model Configuration Drawer */}
      {showKeyConfig && (
        <div className="border-b border-zinc-200 bg-white p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200">
              AI Provider ({aiStatus.model})
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                aiStatus.serverConfigured
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : byokApiKey
                    ? 'bg-indigo-500/15 text-indigo-400'
                    : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              {aiStatus.serverConfigured
                ? 'Server Key Active'
                : byokApiKey
                  ? 'Session BYOK Active'
                  : 'Key Needed'}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            Configure <code className="font-mono">GEMINI_API_KEY</code> once on the server (recommended for teams) or enter a temporary session BYOK key below.
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <input
              type="password"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="Optional session BYOK Gemini API key..."
              className="min-w-0 flex-1 rounded border border-zinc-300 bg-zinc-50 px-2 py-1 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
            />
            <button
              type="button"
              onClick={() => {
                setByokApiKey(keyDraft);
                setShowKeyConfig(false);
              }}
              className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
            >
              Save
            </button>
            {byokApiKey && (
              <button
                type="button"
                onClick={() => {
                  setKeyDraft('');
                  setByokApiKey('');
                }}
                className="rounded border border-zinc-300 px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* History Drawer */}
      {showHistory && (
        <div className="border-b border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            {meta.label} Histories ({conversations.length})
          </p>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  selectAgentConversation(selectedAgent, conv.id);
                  setShowHistory(false);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
                  conv.id === activeConversation?.id
                    ? 'bg-indigo-500/15 font-medium text-indigo-500 dark:text-indigo-300'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900'
                }`}
              >
                <span className="truncate">{conv.title}</span>
                <span className="ml-2 shrink-0 text-[10px] text-zinc-400">
                  {conv.messages.length}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Context Strip */}
      <div className="flex items-center justify-between border-b border-zinc-200/80 px-3 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800/60 dark:text-zinc-400">
        <span className="truncate font-medium text-zinc-700 dark:text-zinc-300">
          {meta.label}
        </span>
        <span className="shrink-0 font-mono text-[10px]">
          {activeRoom.activeFile ? `${activeRoom.activeFile} · ` : ''}
          {fileCount} files
        </span>
      </div>

      {/* Conversation Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {!activeConversation || activeConversation.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center">
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-400">
              <meta.icon className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {meta.label}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {meta.description}
            </p>
            {canEdit && (
              <div className="mt-3 flex w-full flex-col gap-1.5">
                {AGENT_STARTER_PROMPTS[selectedAgent].map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void submitAgentPrompt(selectedAgent, starter, {
                        attachments: selectedAgent === 'research' ? attachments : undefined,
                        docKind: selectedAgent === 'documentation' ? docKind : undefined,
                      });
                    }}
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-left text-[11px] text-zinc-700 transition hover:border-indigo-400 hover:bg-indigo-500/5 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-indigo-500/50"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}
            {!hasKey && (
              <button
                type="button"
                onClick={() => setShowKeyConfig(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-300"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Configure API Key
              </button>
            )}
          </div>
        ) : (
          activeConversation.messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-3 py-2 text-xs ${
                msg.role === 'user'
                  ? 'ml-4 bg-indigo-600 text-white'
                  : msg.status === 'error'
                    ? 'mr-2 border border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                    : msg.status === 'unconfigured'
                      ? 'mr-2 border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'mr-2 border border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
              }`}
            >
              {(msg.status === 'error' || msg.status === 'unconfigured') && (
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {msg.status === 'unconfigured' ? 'Configuration Notice' : 'Provider Error'}
                  </span>
                </div>
              )}

              {/* Research Agent: Distinct Sourced Findings vs Generated Explanation */}
              {msg.research ? (
                <div className="space-y-2.5">
                  {msg.research.sourcedFacts.length > 0 && (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-500">
                        Sourced Findings
                      </div>
                      <ul className="space-y-1 text-[11px] leading-relaxed">
                        {msg.research.sourcedFacts.map((fact, idx) => (
                          <li key={idx}>
                            {fact.claim}{' '}
                            <span className="font-mono text-[10px] text-emerald-500">
                              [{fact.sourceIndex + 1}]
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-400">
                      Generated Explanation & Synthesis
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {msg.research.generatedExplanation}
                    </p>
                  </div>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="border-t border-zinc-200/70 pt-2 dark:border-zinc-800">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        Citations ({msg.citations.length})
                      </div>
                      <div className="space-y-1">
                        {msg.citations.map((cit, i) => {
                          let host = 'source';
                          try {
                            host = cit.url.startsWith('uploaded://')
                              ? 'uploaded'
                              : new URL(cit.url).hostname.replace(/^www\./, '');
                          } catch {
                            host = 'link';
                          }
                          return (
                            <a
                              key={cit.url + i}
                              href={cit.url.startsWith('http') ? cit.url : undefined}
                              target="_blank"
                              rel="noreferrer"
                              title={cit.snippet || cit.url}
                              className="flex items-center gap-1.5 rounded-md border border-zinc-200/70 bg-zinc-50 px-2 py-1 text-[11px] text-indigo-600 hover:border-indigo-400 hover:bg-indigo-500/10 dark:border-zinc-800 dark:bg-zinc-950 dark:text-indigo-300"
                            >
                              <span className="font-mono text-[10px]">[{i + 1}]</span>
                              <span className="min-w-0 flex-1 truncate">{cit.title}</span>
                              <span className="shrink-0 rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[9px] text-indigo-400">
                                {host}
                              </span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              )}

              {(msg.status === 'unconfigured' ||
                (msg.status === 'error' && /rate limit|quota|api key/i.test(msg.content))) && (
                <button
                  type="button"
                  onClick={() => setShowKeyConfig(true)}
                  className="mt-2 inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-1 text-[10px] font-semibold hover:bg-amber-500/30"
                >
                  <KeyRound className="h-3 w-3" />
                  Add Session BYOK Key
                </button>
              )}

              {msg.filesUsed && msg.filesUsed.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-zinc-200/70 pt-2 dark:border-zinc-800">
                  <span className="text-[10px] font-medium text-zinc-400">Files used:</span>
                  {msg.filesUsed.map((filePath) => (
                    <button
                      key={filePath}
                      type="button"
                      onClick={() => selectFile(filePath)}
                      className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-500 hover:bg-indigo-500/15 dark:bg-zinc-800 dark:text-indigo-300"
                    >
                      <FileCode2 className="h-2.5 w-2.5" />
                      {filePath}
                    </button>
                  ))}
                </div>
              )}

              {msg.proposals && msg.proposals.length > 0 && (() => {
                const pendingCount = msg.proposals.filter((p) => p.status === 'pending').length;
                const hasApprovedWebFile = msg.proposals.some(
                  (p) => p.status === 'approved' && /\.(html?|css|mjs|jsx?|tsx?)$/i.test(p.path)
                );
                const batchBusy = batchBusyMsgId === msg.id;

                const handleBatch = async (decision: 'approve' | 'reject') => {
                  setBatchBusyMsgId(msg.id);
                  setBatchError(null);
                  const res = await resolveAllProposals(activeConversation.id, msg.id, decision);
                  if (!res.ok) {
                    setBatchError({ msgId: msg.id, error: res.error || 'Batch action failed.' });
                  }
                  setBatchBusyMsgId(null);
                };

                return (
                  <div className="mt-2 space-y-1.5">
                    {pendingCount > 1 && canEdit && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1.5">
                        <span className="text-[10px] font-semibold text-indigo-500 dark:text-indigo-300">
                          {pendingCount} pending file edits
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={batchBusy}
                            onClick={() => void handleBatch('reject')}
                            className="inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <X className="h-3 w-3" />
                            Reject All
                          </button>
                          <button
                            type="button"
                            disabled={batchBusy}
                            onClick={() => void handleBatch('approve')}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            {batchBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            Approve All ({pendingCount})
                          </button>
                        </div>
                      </div>
                    )}

                    {batchError?.msgId === msg.id && (
                      <p className="text-[11px] text-rose-500">{batchError.error}</p>
                    )}

                    {msg.proposals.map((prop, idx) => (
                      <ProposalCard
                        key={`${msg.id}-prop-${idx}`}
                        proposal={prop}
                        conversationId={activeConversation.id}
                        messageId={msg.id}
                        index={idx}
                        canEdit={canEdit}
                      />
                    ))}

                    {hasApprovedWebFile && onOpenTab && (
                      <button
                        type="button"
                        onClick={() => onOpenTab('preview')}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Open Live Preview
                      </button>
                    )}
                  </div>
                );
              })()}

              {msg.documentDraft && (
                <DocumentDraftCard
                  draft={msg.documentDraft}
                  conversationId={activeConversation.id}
                  messageId={msg.id}
                  canEdit={canEdit}
                  onOpenDocuments={onOpenTab ? () => onOpenTab('documents') : undefined}
                />
              )}

              {msg.deckDraft && (
                <DeckDraftCard
                  draft={msg.deckDraft}
                  conversationId={activeConversation.id}
                  messageId={msg.id}
                  canEdit={canEdit}
                  onOpenPresentations={onOpenTab ? () => onOpenTab('presentations') : undefined}
                />
              )}

              {selectedAgent === 'architect' && msg.role === 'assistant' && msg.status === 'ok' && onOpenTab && (
                <button
                  type="button"
                  onClick={() => onOpenTab('architecture')}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-500 hover:bg-indigo-500/20 dark:text-indigo-300"
                >
                  <Network className="h-3.5 w-3.5" />
                  Open Interactive Architecture Diagram
                </button>
              )}
            </div>
          ))
        )}

        {isBusy && (
          <div className="mr-2 flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
            <span>Generating {meta.shortLabel} response...</span>
          </div>
        )}
      </div>

      {/* Agent-Specific Controls & Prompt Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="border-t border-zinc-200 p-2.5 dark:border-zinc-800/80"
      >
        {selectedAgent === 'documentation' && (
          <div className="mb-2 flex items-center gap-1">
            {(['readme', 'srs', 'report', 'notes'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setDocKind(kind)}
                className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase ${
                  docKind === kind
                    ? 'bg-indigo-600 text-white'
                    : 'bg-zinc-200/70 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                }`}
              >
                {kind}
              </button>
            ))}
          </div>
        )}

        {selectedAgent === 'research' && attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {attachments.map((att) => (
              <span
                key={att.name}
                className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-400"
              >
                {att.name}
                <button
                  type="button"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((a) => a.name !== att.name))
                  }
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="rounded-xl border border-zinc-300 bg-white p-2 focus-within:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900">
          <textarea
            rows={2}
            value={prompt}
            disabled={!canEdit}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            placeholder={
              canEdit
                ? meta.placeholder
                : 'Read-only viewer access — switch to Editor/Owner to run AI agents'
            }
            className="w-full resize-none bg-transparent text-xs text-zinc-900 outline-none placeholder:text-zinc-400 disabled:opacity-60 dark:text-zinc-100"
          />
          <div className="mt-1.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {selectedAgent === 'research' && canEdit && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.md,.json,.csv"
                    onChange={(e) => void handleAttachFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach reference material (.txt, .md, .json, .csv)"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    <Paperclip className="h-3 w-3" />
                    Attach
                  </button>
                </>
              )}
              <span className="text-[10px] text-zinc-400">
                {canEdit ? 'Enter to send · Shift+Enter newline' : 'Read-only viewer'}
              </span>
            </div>
            <button
              type="submit"
              disabled={!canEdit || !prompt.trim() || isBusy}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              <Send className="h-3 w-3" />
              Send
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
