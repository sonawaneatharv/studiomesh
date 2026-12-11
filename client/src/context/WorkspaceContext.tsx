import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type {
  AgentChatResponse,
  AgentConversation,
  AgentId,
  AiStatusResponse,
  ChatMessage,
  ConnectionState,
  PresentationDeck,
  PresentationSlide,
  ProjectDocument,
  ResearchAttachment,
  ResolveProposalResponse,
  RoomAccessSettings,
  RoomMember,
  RoomRole,
  RoomSessionCredentials,
  RoomSnapshotResponse,
  RoomSummary,
  TemplateId,
  WorkspaceFile,
  WorkspaceRoom,
} from '../../../shared/src/index.ts';
import { PROJECT_TEMPLATES } from '../data/templates';
import { detectLanguageFromPath, generateSecureId } from '../utils/fileTree';

const SUMMARIES_KEY = 'studiomesh.room_summaries.v2';
const SESSIONS_KEY = 'studiomesh.sessions.v2';
const THEME_KEY = 'studiomesh.theme.v1';
const USER_NAME_KEY = 'studiomesh.username.v1';
const BYOK_SESSION_KEY = 'studiomesh.byok.session.v1';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';

function resolveWsBaseUrl(): string {
  const configured = import.meta.env.VITE_WS_BASE as string | undefined;
  if (configured) return configured.replace(/\/+$/, '');
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/rooms`;
}

interface CreateRoomInput {
  name: string;
  description: string;
  templateId: TemplateId;
  displayName?: string;
}

interface WorkspaceContextValue {
  roomSummaries: RoomSummary[];
  activeRoom: WorkspaceRoom | null;
  activeRoomId: string | null;
  activeSession: RoomSessionCredentials | null;
  myRole: RoomRole;
  isLoadingRoom: boolean;
  roomError: string | null;
  syncStatusMessage: string | null;
  theme: 'dark' | 'light';
  displayName: string;
  connectionState: ConnectionState;
  yDoc: Y.Doc | null;
  yProvider: WebsocketProvider | null;
  ySynced: boolean;
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: () => void;
  setDisplayName: (name: string) => void;
  hasSavedSession: (roomId: string) => boolean;
  createRoom: (input: CreateRoomInput) => Promise<WorkspaceRoom | null>;
  openRoom: (roomId: string, inviteToken?: string, overrideName?: string) => Promise<void>;
  exitRoom: () => void;
  clearRoomError: () => void;
  deleteRoom: (roomId: string) => void;
  selectFile: (path: string) => void;
  closeTab: (path: string) => void;
  updateFileContent: (path: string, content: string) => void;
  createFile: (path: string) => { ok: boolean; error?: string };
  createFolder: (folderPath: string) => { ok: boolean; error?: string };
  renameFile: (oldPath: string, newPath: string) => { ok: boolean; error?: string };
  deleteFile: (path: string) => void;
  sendChatMessage: (text: string) => void;
  aiStatus: AiStatusResponse;
  byokApiKey: string;
  setByokApiKey: (key: string) => void;
  agentBusy: Partial<Record<AgentId, boolean>>;
  createAgentConversation: (agentId: AgentId) => Promise<void>;
  selectAgentConversation: (agentId: AgentId, conversationId: string) => void;
  submitAgentPrompt: (
    agentId: AgentId,
    prompt: string,
    options?: {
      attachments?: ResearchAttachment[];
      docKind?: 'readme' | 'srs' | 'report' | 'notes';
    }
  ) => Promise<void>;
  resolveProposal: (
    conversationId: string,
    messageId: string,
    proposalIndex: number,
    decision: 'approve' | 'reject'
  ) => Promise<{ ok: boolean; error?: string }>;
  resolveAllProposals: (
    conversationId: string,
    messageId: string,
    decision: 'approve' | 'reject'
  ) => Promise<{ ok: boolean; appliedPaths?: string[]; error?: string }>;
  saveDocumentDraft: (
    conversationId: string,
    messageId: string,
    content: string,
    writeToWorkspace: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  applyDeckDraft: (
    conversationId: string,
    messageId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  exportDeckPptx: () => Promise<{ ok: boolean; error?: string }>;
  updateAccessSettings: (partial: Partial<RoomAccessSettings>) => Promise<void>;
  rotateInviteToken: () => Promise<void>;
  updateMemberRole: (memberId: string, role: 'editor' | 'viewer') => Promise<void>;
  removeMember: (memberId: string) => Promise<void>;
  updateDocumentContent: (docId: string, content: string) => void;
  addSlide: (slide: Omit<PresentationSlide, 'id'>) => void;
  updateSlide: (slideId: string, partial: Partial<PresentationSlide>) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });

  const [displayName, setDisplayNameState] = useState<string>(() => {
    return localStorage.getItem(USER_NAME_KEY) || '';
  });

  const [sessions, setSessions] = useState<Record<string, RoomSessionCredentials>>(() =>
    loadStoredJson<Record<string, RoomSessionCredentials>>(SESSIONS_KEY, {})
  );

  const [roomSummaries, setRoomSummaries] = useState<RoomSummary[]>(() =>
    loadStoredJson<RoomSummary[]>(SUMMARIES_KEY, [])
  );

  const [activeRoom, setActiveRoom] = useState<WorkspaceRoom | null>(null);
  const [activeSession, setActiveSession] = useState<RoomSessionCredentials | null>(null);
  const [isLoadingRoom, setIsLoadingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [syncStatusMessage, setSyncStatusMessage] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusResponse>({
    serverConfigured: false,
    model: 'gemini-4-hydrogen',
  });
  const [byokApiKey, setByokApiKeyState] = useState<string>(() => {
    try {
      return sessionStorage.getItem(BYOK_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [agentBusy, setAgentBusy] = useState<Partial<Record<AgentId, boolean>>>({});

  const yDocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const [yDocState, setYDocState] = useState<Y.Doc | null>(null);
  const [yProviderState, setYProviderState] = useState<WebsocketProvider | null>(null);
  const [ySynced, setYSynced] = useState<boolean>(false);
  const hadConnectedOnceRef = useRef(false);

  useEffect(() => {
    fetch(`${API_BASE}/api/ai/status`)
      .then((r) => (r.ok ? (r.json() as Promise<AiStatusResponse>) : null))
      .then((data) => {
        if (data) setAiStatus(data);
      })
      .catch(() => {
        // Ignore offline status probe
      });
  }, []);

  const setByokApiKey = useCallback((key: string) => {
    const trimmed = key.trim();
    setByokApiKeyState(trimmed);
    try {
      if (trimmed) sessionStorage.setItem(BYOK_SESSION_KEY, trimmed);
      else sessionStorage.removeItem(BYOK_SESSION_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
    } catch {
      // ignore
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(SUMMARIES_KEY, JSON.stringify(roomSummaries));
    } catch {
      // ignore
    }
  }, [roomSummaries]);

  const upsertSummary = useCallback((room: WorkspaceRoom, role: RoomRole) => {
    const summary: RoomSummary = {
      id: room.id,
      name: room.name,
      description: room.description,
      template: room.template,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      memberCount: room.members.length,
      myRole: role,
      fileCount: Object.keys(room.files).length,
    };
    setRoomSummaries((prev) => {
      const filtered = prev.filter((item) => item.id !== room.id);
      return [summary, ...filtered];
    });
  }, []);

  const teardownSync = useCallback(() => {
    if (providerRef.current) {
      providerRef.current.destroy();
      providerRef.current = null;
    }
    if (yDocRef.current) {
      yDocRef.current.destroy();
      yDocRef.current = null;
    }
    setYProviderState(null);
    setYDocState(null);
    setYSynced(false);
    hadConnectedOnceRef.current = false;
  }, []);

  useEffect(() => {
    return () => teardownSync();
  }, [teardownSync]);

  const attachRealtimeSync = useCallback(
    (room: WorkspaceRoom, session: RoomSessionCredentials) => {
      teardownSync();

      const ydoc = new Y.Doc();
      yDocRef.current = ydoc;
      setYDocState(ydoc);

      const provider = new WebsocketProvider(resolveWsBaseUrl(), room.id, ydoc, {
        params: { token: session.memberToken },
      });
      providerRef.current = provider;
      setYProviderState(provider);
      setYSynced(false);

      setConnectionState('connecting');
      setSyncStatusMessage('Connecting to collaboration room...');

      const syncSnapshotFromDoc = () => {
        const yFiles = ydoc.getMap<Y.Text>('files');
        const yFileMeta = ydoc.getMap<{
          language: string;
          updatedAt: string;
          updatedBy?: string;
        }>('fileMeta');
        const yChat = ydoc.getArray<ChatMessage>('chat');

        const files: Record<string, WorkspaceFile> = {};
        yFiles.forEach((yText, filePath) => {
          const meta = yFileMeta.get(filePath);
          files[filePath] = {
            path: filePath,
            content: yText.toString(),
            language: meta?.language ?? detectLanguageFromPath(filePath),
            updatedAt: meta?.updatedAt ?? new Date().toISOString(),
            updatedBy: meta?.updatedBy,
          };
        });

        const chat = yChat.toArray();

        setActiveRoom((prev) => {
          if (!prev || prev.id !== room.id) return prev;
          const openTabs = prev.openTabs.filter((t) => Boolean(files[t]));
          const activeFile =
            prev.activeFile && files[prev.activeFile]
              ? prev.activeFile
              : openTabs[0] ?? Object.keys(files)[0] ?? null;
          return {
            ...prev,
            files,
            openTabs,
            activeFile,
            chat,
            updatedAt: new Date().toISOString(),
          };
        });
      };

      const syncMembersFromAwareness = () => {
        const states = provider.awareness.getStates();
        const onlineByMemberId = new Map<
          string,
          { displayName: string; color: string; role: RoomRole; activeFile?: string }
        >();

        states.forEach((st) => {
          const user = st?.user as
            | {
                memberId?: string;
                name?: string;
                color?: string;
                role?: RoomRole;
                activeFile?: string;
              }
            | undefined;
          if (user?.memberId) {
            onlineByMemberId.set(user.memberId, {
              displayName: user.name || 'Teammate',
              color: user.color || '#818cf8',
              role: user.role || 'editor',
              activeFile: user.activeFile,
            });
          }
        });

        setActiveRoom((prev) => {
          if (!prev || prev.id !== room.id) return prev;
          const knownIds = new Set(prev.members.map((m) => m.id));
          const updatedMembers: RoomMember[] = prev.members.map((m) => {
            const live = onlineByMemberId.get(m.id);
            return live
              ? {
                  ...m,
                  displayName: live.displayName,
                  online: true,
                  activeFile: live.activeFile,
                  lastSeenAt: new Date().toISOString(),
                }
              : { ...m, online: false };
          });

          onlineByMemberId.forEach((live, memberId) => {
            if (!knownIds.has(memberId)) {
              updatedMembers.push({
                id: memberId,
                displayName: live.displayName,
                role: live.role,
                color: live.color,
                online: true,
                activeFile: live.activeFile,
                lastSeenAt: new Date().toISOString(),
              });
            }
          });

          return { ...prev, members: updatedMembers };
        });
      };

      ydoc.on('update', () => {
        syncSnapshotFromDoc();
      });

      provider.awareness.setLocalStateField('user', {
        memberId: session.memberId,
        name: session.displayName,
        color:
          room.members.find((m) => m.id === session.memberId)?.color || '#818cf8',
        role: session.role,
        activeFile: room.activeFile ?? undefined,
      });

      provider.awareness.on('change', () => {
        syncMembersFromAwareness();
      });

      provider.on('status', (evt: { status: 'connecting' | 'connected' | 'disconnected' }) => {
        if (evt.status === 'connected') {
          const wasReconnecting = hadConnectedOnceRef.current;
          hadConnectedOnceRef.current = true;
          setConnectionState('connected');
          setSyncStatusMessage(
            wasReconnecting ? 'Reconnected — workspace synced.' : 'Connected & syncing'
          );
          setTimeout(() => {
            setSyncStatusMessage((msg) =>
              msg === 'Reconnected — workspace synced.' || msg === 'Connected & syncing'
                ? null
                : msg
            );
          }, 2500);
        } else if (evt.status === 'connecting') {
          setConnectionState(hadConnectedOnceRef.current ? 'reconnecting' : 'connecting');
          setSyncStatusMessage(
            hadConnectedOnceRef.current
              ? 'Connection lost. Reconnecting to room...'
              : 'Connecting to room...'
          );
        } else {
          setConnectionState(hadConnectedOnceRef.current ? 'reconnecting' : 'disconnected');
          setSyncStatusMessage('Disconnected — attempting to reconnect...');
        }
      });

      provider.on('sync', (isSynced: boolean) => {
        if (isSynced) {
          setYSynced(true);
          syncSnapshotFromDoc();
          syncMembersFromAwareness();
        }
      });

      provider.on('connection-close', (event: CloseEvent | null) => {
        if (event && (event.code === 4401 || event.code === 4403)) {
          provider.disconnect();
          setConnectionState('disconnected');
          setSyncStatusMessage(event.reason || 'Access revoked or session expired.');
        }
      });
    },
    [teardownSync]
  );

  const setTheme = useCallback((next: 'dark' | 'light') => setThemeState(next), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );

  const hasSavedSession = useCallback(
    (roomId: string) => Boolean(sessions[roomId]?.memberToken),
    [sessions]
  );

  const setDisplayName = useCallback(
    (name: string) => {
      const clean = name.trim().slice(0, 40);
      setDisplayNameState(clean);
      if (clean) {
        localStorage.setItem(USER_NAME_KEY, clean);
      } else {
        localStorage.removeItem(USER_NAME_KEY);
      }

      if (!clean) return;

      const provider = providerRef.current;
      if (provider) {
        const current = provider.awareness.getLocalState()?.user || {};
        provider.awareness.setLocalStateField('user', { ...current, name: clean });
      }

      if (activeRoom && activeSession) {
        const updatedSession: RoomSessionCredentials = {
          ...activeSession,
          displayName: clean,
        };
        setActiveSession(updatedSession);
        setSessions((prev) => ({ ...prev, [activeRoom.id]: updatedSession }));
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) =>
                  m.id === activeSession.memberId ? { ...m, displayName: clean } : m
                ),
              }
            : prev
        );
        void fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/members/me`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({ displayName: clean }),
          }
        );
      }
    },
    [activeRoom, activeSession]
  );

  const createRoom = useCallback(
    async (input: CreateRoomInput): Promise<WorkspaceRoom | null> => {
      const template =
        PROJECT_TEMPLATES.find((t) => t.id === input.templateId) ?? PROJECT_TEMPLATES[0];
      const ownerName = input.displayName?.trim() || displayName || 'Room Owner';
      if (input.displayName?.trim()) setDisplayName(ownerName);

      setIsLoadingRoom(true);
      setRoomError(null);

      try {
        const res = await fetch(`${API_BASE}/api/rooms`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: input.name.trim() || template.name,
            description: input.description.trim() || template.tagline,
            template: template.id,
            displayName: ownerName,
            files: template.files,
            openTabs: template.defaultOpenTabs,
            activeFile: template.defaultActiveFile,
            documents: template.documents,
            deck: template.deck,
          }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `Server rejected room creation (${res.status}).`);
        }

        const data = (await res.json()) as RoomSnapshotResponse;
        setSessions((prev) => ({ ...prev, [data.room.id]: data.session }));
        setActiveSession(data.session);
        setActiveRoom(data.room);
        upsertSummary(data.room, data.session.role);
        attachRealtimeSync(data.room, data.session);
        return data.room;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to reach collaboration backend server.';
        setRoomError(
          `Could not create collaborative room: ${message}. Ensure the StudioMesh server is running.`
        );
        return null;
      } finally {
        setIsLoadingRoom(false);
      }
    },
    [attachRealtimeSync, displayName, setDisplayName, upsertSummary]
  );

  const openRoom = useCallback(
    async (roomId: string, inviteToken?: string, overrideName?: string) => {
      setIsLoadingRoom(true);
      setRoomError(null);

      const existingSession = sessions[roomId];
      const cleanName =
        overrideName?.trim() ||
        displayName ||
        existingSession?.displayName ||
        'Teammate';
      if (overrideName?.trim()) setDisplayName(cleanName);

      try {
        let res: Response;
        if (inviteToken) {
          res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(roomId)}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              inviteToken,
              memberToken: existingSession?.memberToken,
              displayName: cleanName,
            }),
          });
        } else if (existingSession?.memberToken) {
          res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(roomId)}`, {
            headers: { 'x-member-token': existingSession.memberToken },
          });
        } else {
          res = await fetch(`${API_BASE}/api/rooms/${encodeURIComponent(roomId)}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: cleanName }),
          });
        }

        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `Could not open room (${res.status}).`);
        }

        const data = (await res.json()) as RoomSnapshotResponse;
        setSessions((prev) => ({ ...prev, [data.room.id]: data.session }));
        setActiveSession(data.session);
        setActiveRoom(data.room);
        upsertSummary(data.room, data.session.role);
        attachRealtimeSync(data.room, data.session);
      } catch (err) {
        teardownSync();
        setActiveRoom(null);
        setActiveSession(null);
        setRoomError(
          err instanceof Error
            ? err.message
            : 'Unable to join room. Verify the Room ID, invite link, and backend connection.'
        );
      } finally {
        setIsLoadingRoom(false);
      }
    },
    [attachRealtimeSync, displayName, sessions, setDisplayName, teardownSync, upsertSummary]
  );

  const exitRoom = useCallback(() => {
    teardownSync();
    setActiveRoom(null);
    setActiveSession(null);
    setConnectionState('disconnected');
    setSyncStatusMessage(null);
    setRoomError(null);
  }, [teardownSync]);

  const clearRoomError = useCallback(() => setRoomError(null), []);

  const deleteRoom = useCallback(
    (roomId: string) => {
      setRoomSummaries((prev) => prev.filter((r) => r.id !== roomId));
      setSessions((prev) => {
        const copy = { ...prev };
        delete copy[roomId];
        return copy;
      });
      if (activeRoom?.id === roomId) {
        exitRoom();
      }
    },
    [activeRoom?.id, exitRoom]
  );

  const myRole: RoomRole = activeSession?.role ?? 'owner';
  const canEdit = myRole === 'owner' || myRole === 'editor';

  const selectFile = useCallback((path: string) => {
    setActiveRoom((prev) => {
      if (!prev || !prev.files[path]) return prev;
      const openTabs = prev.openTabs.includes(path)
        ? prev.openTabs
        : [...prev.openTabs, path];
      return { ...prev, openTabs, activeFile: path };
    });

    const provider = providerRef.current;
    if (provider) {
      const current = provider.awareness.getLocalState()?.user || {};
      provider.awareness.setLocalStateField('user', { ...current, activeFile: path });
    }
  }, []);

  const closeTab = useCallback((path: string) => {
    setActiveRoom((prev) => {
      if (!prev) return prev;
      const idx = prev.openTabs.indexOf(path);
      const openTabs = prev.openTabs.filter((t) => t !== path);
      let activeFile = prev.activeFile;
      if (activeFile === path) {
        activeFile = openTabs[idx] ?? openTabs[idx - 1] ?? null;
      }
      return { ...prev, openTabs, activeFile };
    });
  }, []);

  const updateFileContent = useCallback(
    (path: string, content: string) => {
      if (!canEdit) return;
      const ydoc = yDocRef.current;
      if (!ydoc) return;
      const yFiles = ydoc.getMap<Y.Text>('files');
      const yFileMeta = ydoc.getMap<{
        language: string;
        updatedAt: string;
        updatedBy?: string;
      }>('fileMeta');

      const yText = yFiles.get(path);
      if (!yText) return;
      if (yText.toString() === content) return;

      ydoc.transact(() => {
        yText.delete(0, yText.length);
        yText.insert(0, content);
        const existingMeta = yFileMeta.get(path);
        yFileMeta.set(path, {
          language: existingMeta?.language ?? detectLanguageFromPath(path),
          updatedAt: new Date().toISOString(),
          updatedBy: displayName,
        });
      });
    },
    [canEdit, displayName]
  );

  const createFile = useCallback(
    (rawPath: string): { ok: boolean; error?: string } => {
      if (!canEdit) {
        return { ok: false, error: 'Viewers have read-only access.' };
      }
      const normalized = rawPath.trim().replace(/^\/+/, '').replace(/\\/g, '/');
      if (!normalized || normalized.endsWith('/')) {
        return { ok: false, error: 'Enter a valid file path (e.g., src/utils/helpers.ts).' };
      }
      const ydoc = yDocRef.current;
      if (!ydoc || !activeRoom) {
        return { ok: false, error: 'No active room connected.' };
      }
      const yFiles = ydoc.getMap<Y.Text>('files');
      const yFileMeta = ydoc.getMap<{
        language: string;
        updatedAt: string;
        updatedBy?: string;
      }>('fileMeta');

      if (yFiles.has(normalized)) {
        return { ok: false, error: `File "${normalized}" already exists.` };
      }
      const language = detectLanguageFromPath(normalized);
      ydoc.transact(() => {
        yFiles.set(normalized, new Y.Text(''));
        yFileMeta.set(normalized, {
          language,
          updatedAt: new Date().toISOString(),
          updatedBy: displayName,
        });
      });

      setActiveRoom((prev) =>
        prev
          ? {
              ...prev,
              openTabs: prev.openTabs.includes(normalized)
                ? prev.openTabs
                : [...prev.openTabs, normalized],
              activeFile: normalized,
            }
          : prev
      );
      return { ok: true };
    },
    [activeRoom, canEdit, displayName]
  );

  const createFolder = useCallback(
    (rawFolder: string): { ok: boolean; error?: string } => {
      if (!canEdit) {
        return { ok: false, error: 'Viewers have read-only access.' };
      }
      const normalized = rawFolder.trim().replace(/^\/+|\/+$/g, '').replace(/\\/g, '/');
      if (!normalized) {
        return { ok: false, error: 'Enter a valid folder name (e.g., src/components).' };
      }
      const placeholderPath = `${normalized}/.gitkeep`;
      const ydoc = yDocRef.current;
      if (!ydoc) return { ok: false, error: 'No active room connected.' };
      const yFiles = ydoc.getMap<Y.Text>('files');
      const yFileMeta = ydoc.getMap('fileMeta');
      if (yFiles.has(placeholderPath)) {
        return { ok: false, error: `Folder "${normalized}" already exists.` };
      }
      ydoc.transact(() => {
        yFiles.set(placeholderPath, new Y.Text(''));
        yFileMeta.set(placeholderPath, {
          language: 'plaintext',
          updatedAt: new Date().toISOString(),
          updatedBy: displayName,
        });
      });
      return { ok: true };
    },
    [canEdit, displayName]
  );

  const renameFile = useCallback(
    (oldPath: string, rawNewPath: string): { ok: boolean; error?: string } => {
      if (!canEdit) return { ok: false, error: 'Viewers have read-only access.' };
      const newPath = rawNewPath.trim().replace(/^\/+/, '').replace(/\\/g, '/');
      if (!newPath) return { ok: false, error: 'File name cannot be empty.' };
      const ydoc = yDocRef.current;
      if (!ydoc) return { ok: false, error: 'No active room connected.' };
      const yFiles = ydoc.getMap<Y.Text>('files');
      const yFileMeta = ydoc.getMap('fileMeta');

      if (newPath !== oldPath && yFiles.has(newPath)) {
        return { ok: false, error: `A file at "${newPath}" already exists.` };
      }
      const oldText = yFiles.get(oldPath);
      if (!oldText) return { ok: false, error: 'Original file not found.' };
      const content = oldText.toString();

      ydoc.transact(() => {
        yFiles.delete(oldPath);
        yFileMeta.delete(oldPath);
        yFiles.set(newPath, new Y.Text(content));
        yFileMeta.set(newPath, {
          language: detectLanguageFromPath(newPath),
          updatedAt: new Date().toISOString(),
          updatedBy: displayName,
        });
      });

      setActiveRoom((prev) =>
        prev
          ? {
              ...prev,
              openTabs: prev.openTabs.map((t) => (t === oldPath ? newPath : t)),
              activeFile: prev.activeFile === oldPath ? newPath : prev.activeFile,
            }
          : prev
      );
      return { ok: true };
    },
    [canEdit, displayName]
  );

  const deleteFile = useCallback(
    (path: string) => {
      if (!canEdit) return;
      const ydoc = yDocRef.current;
      if (!ydoc) return;
      const yFiles = ydoc.getMap<Y.Text>('files');
      const yFileMeta = ydoc.getMap('fileMeta');
      ydoc.transact(() => {
        yFiles.delete(path);
        yFileMeta.delete(path);
      });
    },
    [canEdit]
  );

  const sendChatMessage = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || !activeSession) return;
      const ydoc = yDocRef.current;
      if (!ydoc) return;
      const yChat = ydoc.getArray<ChatMessage>('chat');
      const color =
        activeRoom?.members.find((m) => m.id === activeSession.memberId)?.color ||
        '#818cf8';
      yChat.push([
        {
          id: `msg-${generateSecureId(6)}`,
          senderId: activeSession.memberId,
          senderName: displayName || activeSession.displayName || 'Teammate',
          senderColor: color,
          text: clean,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    [activeRoom?.members, activeSession, displayName]
  );

  const createAgentConversation = useCallback(
    async (agentId: AgentId) => {
      if (!activeRoom || !activeSession) return;
      try {
        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/${agentId}/conversations`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({}),
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          conversations: AgentConversation[];
          activeConversationId: string;
        };
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                agentConversations: {
                  ...prev.agentConversations,
                  [agentId]: data.conversations,
                },
                activeConversationIds: {
                  ...prev.activeConversationIds,
                  [agentId]: data.activeConversationId,
                },
              }
            : prev
        );
      } catch {
        // ignore transient error
      }
    },
    [activeRoom, activeSession]
  );

  const selectAgentConversation = useCallback((agentId: AgentId, conversationId: string) => {
    setActiveRoom((prev) =>
      prev
        ? {
            ...prev,
            activeConversationIds: {
              ...prev.activeConversationIds,
              [agentId]: conversationId,
            },
          }
        : prev
    );
  }, []);

  const submitAgentPrompt = useCallback(
    async (
      agentId: AgentId,
      prompt: string,
      options?: {
        attachments?: ResearchAttachment[];
        docKind?: 'readme' | 'srs' | 'report' | 'notes';
      }
    ) => {
      const clean = prompt.trim();
      if (!clean || !activeRoom || !activeSession) return;

      const convId =
        activeRoom.activeConversationIds[agentId] ??
        activeRoom.agentConversations[agentId]?.[0]?.id;

      setAgentBusy((prev) => ({ ...prev, [agentId]: true }));

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-member-token': activeSession.memberToken,
        };
        if (byokApiKey) {
          headers['x-ai-api-key'] = byokApiKey;
        }

        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/${agentId}/chat`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              conversationId: convId,
              prompt: clean,
              activeFile: activeRoom.activeFile,
              attachments: options?.attachments,
              docKind: options?.docKind,
            }),
          }
        );

        const data = (await res.json().catch(() => ({}))) as Partial<AgentChatResponse> & {
          error?: string;
        };

        if (data.conversation) {
          const updatedConv = data.conversation;
          setActiveRoom((prev) => {
            if (!prev) return prev;
            const list = prev.agentConversations[agentId] ?? [];
            const exists = list.some((c) => c.id === updatedConv.id);
            const nextList = exists
              ? list.map((c) => (c.id === updatedConv.id ? updatedConv : c))
              : [updatedConv, ...list];
            return {
              ...prev,
              agentConversations: {
                ...prev.agentConversations,
                [agentId]: nextList,
              },
              activeConversationIds: {
                ...prev.activeConversationIds,
                [agentId]: updatedConv.id,
              },
            };
          });
        } else if (!res.ok) {
          const now = new Date().toISOString();
          setActiveRoom((prev) => {
            if (!prev) return prev;
            const list = prev.agentConversations[agentId] ?? [];
            return {
              ...prev,
              agentConversations: {
                ...prev.agentConversations,
                [agentId]: list.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        messages: [
                          ...c.messages,
                          {
                            id: `u-${generateSecureId(4)}`,
                            role: 'user' as const,
                            content: clean,
                            createdAt: now,
                          },
                          {
                            id: `err-${generateSecureId(4)}`,
                            role: 'assistant' as const,
                            content: data.error || `Request failed (${res.status}).`,
                            createdAt: now,
                            status: 'error' as const,
                          },
                        ],
                      }
                    : c
                ),
              },
            };
          });
        }
      } catch (err) {
        const now = new Date().toISOString();
        const message =
          err instanceof Error ? err.message : 'Failed to reach AI backend.';
        setActiveRoom((prev) => {
          if (!prev) return prev;
          const list = prev.agentConversations[agentId] ?? [];
          return {
            ...prev,
            agentConversations: {
              ...prev.agentConversations,
              [agentId]: list.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: [
                        ...c.messages,
                        {
                          id: `u-${generateSecureId(4)}`,
                          role: 'user' as const,
                          content: clean,
                          createdAt: now,
                        },
                        {
                          id: `err-${generateSecureId(4)}`,
                          role: 'assistant' as const,
                          content: message,
                          createdAt: now,
                          status: 'error' as const,
                        },
                      ],
                    }
                  : c
              ),
            },
          };
        });
      } finally {
        setAgentBusy((prev) => ({ ...prev, [agentId]: false }));
      }
    },
    [activeRoom, activeSession, byokApiKey]
  );

  const resolveProposal = useCallback(
    async (
      conversationId: string,
      messageId: string,
      proposalIndex: number,
      decision: 'approve' | 'reject'
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!activeRoom || !activeSession) {
        return { ok: false, error: 'No active room connected.' };
      }
      if (!canEdit) {
        return { ok: false, error: 'Viewers cannot apply workspace edits.' };
      }

      try {
        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/coding/proposals/resolve`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({
              conversationId,
              messageId,
              proposalIndex,
              decision,
            }),
          }
        );

        const data = (await res.json().catch(() => ({}))) as Partial<ResolveProposalResponse> & {
          error?: string;
        };
        if (!res.ok) {
          return { ok: false, error: data.error || 'Could not resolve proposal.' };
        }

        if (data.conversation) {
          const updatedConv = data.conversation;
          setActiveRoom((prev) =>
            prev
              ? {
                  ...prev,
                  agentConversations: {
                    ...prev.agentConversations,
                    coding: (prev.agentConversations.coding ?? []).map((c) =>
                      c.id === updatedConv.id ? updatedConv : c
                    ),
                  },
                }
              : prev
          );
        }

        if (data.appliedPath) {
          const applied = data.appliedPath;
          setActiveRoom((prev) => {
            if (!prev) return prev;
            const openTabs = prev.openTabs.includes(applied)
              ? prev.openTabs
              : [...prev.openTabs, applied];
            return { ...prev, openTabs, activeFile: applied };
          });
        }

        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error applying edit.',
        };
      }
    },
    [activeRoom, activeSession, canEdit]
  );

  const resolveAllProposals = useCallback(
    async (
      conversationId: string,
      messageId: string,
      decision: 'approve' | 'reject'
    ): Promise<{ ok: boolean; appliedPaths?: string[]; error?: string }> => {
      if (!activeRoom || !activeSession) {
        return { ok: false, error: 'No active room connected.' };
      }
      if (!canEdit) {
        return { ok: false, error: 'Viewers cannot apply workspace edits.' };
      }
      try {
        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/coding/proposals/resolve-all`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({ conversationId, messageId, decision }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as Partial<ResolveProposalResponse> & {
          error?: string;
        };
        if (!res.ok) {
          return { ok: false, error: data.error || 'Could not resolve proposals.' };
        }
        if (data.conversation) {
          const updatedConv = data.conversation;
          setActiveRoom((prev) =>
            prev
              ? {
                  ...prev,
                  agentConversations: {
                    ...prev.agentConversations,
                    coding: (prev.agentConversations.coding ?? []).map((c) =>
                      c.id === updatedConv.id ? updatedConv : c
                    ),
                  },
                }
              : prev
          );
        }
        if (data.appliedPaths && data.appliedPaths.length > 0) {
          const preferred =
            data.appliedPaths.find((p) => p.endsWith('.js') || p.endsWith('.html')) ??
            data.appliedPaths[0];
          setActiveRoom((prev) => {
            if (!prev) return prev;
            const openTabs = [...prev.openTabs];
            for (const p of data.appliedPaths!) {
              if (!openTabs.includes(p)) openTabs.push(p);
            }
            return { ...prev, openTabs, activeFile: preferred };
          });
        }
        return { ok: true, appliedPaths: data.appliedPaths };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error applying edits.',
        };
      }
    },
    [activeRoom, activeSession, canEdit]
  );

  const saveDocumentDraft = useCallback(
    async (
      conversationId: string,
      messageId: string,
      content: string,
      writeToWorkspace: boolean
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!activeRoom || !activeSession) return { ok: false, error: 'No active room.' };
      if (!canEdit) return { ok: false, error: 'Viewers cannot save documentation.' };
      try {
        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/documentation/save`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({
              conversationId,
              messageId,
              content,
              writeToWorkspace,
            }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: AgentConversation;
          documents?: ProjectDocument[];
          error?: string;
        };
        if (!res.ok) return { ok: false, error: data.error || 'Failed to save document.' };

        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                documents: data.documents ?? prev.documents,
                agentConversations: {
                  ...prev.agentConversations,
                  documentation: data.conversation
                    ? (prev.agentConversations.documentation ?? []).map((c) =>
                        c.id === data.conversation!.id ? data.conversation! : c
                      )
                    : prev.agentConversations.documentation,
                },
              }
            : prev
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error saving document.',
        };
      }
    },
    [activeRoom, activeSession, canEdit]
  );

  const applyDeckDraft = useCallback(
    async (
      conversationId: string,
      messageId: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!activeRoom || !activeSession) return { ok: false, error: 'No active room.' };
      if (!canEdit) return { ok: false, error: 'Viewers cannot update presentations.' };
      try {
        const res = await fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/agents/presentation/apply`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({ conversationId, messageId }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          conversation?: AgentConversation;
          deck?: PresentationDeck;
          error?: string;
        };
        if (!res.ok) return { ok: false, error: data.error || 'Failed to apply deck.' };

        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                deck: data.deck ?? prev.deck,
                agentConversations: {
                  ...prev.agentConversations,
                  presentation: data.conversation
                    ? (prev.agentConversations.presentation ?? []).map((c) =>
                        c.id === data.conversation!.id ? data.conversation! : c
                      )
                    : prev.agentConversations.presentation,
                },
              }
            : prev
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Network error applying deck.',
        };
      }
    },
    [activeRoom, activeSession, canEdit]
  );

  const exportDeckPptx = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!activeRoom || !activeSession) return { ok: false, error: 'No active room.' };
    try {
      const res = await fetch(
        `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/deck/export/pptx`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-member-token': activeSession.memberToken,
          },
          body: JSON.stringify({ deck: activeRoom.deck }),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, error: err.error || 'PPTX export failed.' };
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = (activeRoom.deck.title || 'presentation')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 48);
      a.href = url;
      a.download = `${safeName}.pptx`;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to export PPTX.',
      };
    }
  }, [activeRoom, activeSession]);

  const updateAccessSettings = useCallback(
    async (partial: Partial<RoomAccessSettings>) => {
      if (!activeRoom || !activeSession || activeSession.role !== 'owner') return;
      const res = await fetch(
        `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/access`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-member-token': activeSession.memberToken,
          },
          body: JSON.stringify(partial),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { access: RoomAccessSettings };
        setActiveRoom((prev) => (prev ? { ...prev, access: data.access } : prev));
      }
    },
    [activeRoom, activeSession]
  );

  const rotateInviteToken = useCallback(async () => {
    if (!activeRoom || !activeSession || activeSession.role !== 'owner') return;
    const res = await fetch(
      `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/rotate-invite`,
      {
        method: 'POST',
        headers: { 'x-member-token': activeSession.memberToken },
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { access: RoomAccessSettings };
      setActiveRoom((prev) => (prev ? { ...prev, access: data.access } : prev));
    }
  }, [activeRoom, activeSession]);

  const updateMemberRole = useCallback(
    async (memberId: string, role: 'editor' | 'viewer') => {
      if (!activeRoom || !activeSession || activeSession.role !== 'owner') return;
      const res = await fetch(
        `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/members/${encodeURIComponent(memberId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-member-token': activeSession.memberToken,
          },
          body: JSON.stringify({ role }),
        }
      );
      if (res.ok) {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) =>
                  m.id === memberId ? { ...m, role } : m
                ),
              }
            : prev
        );
      }
    },
    [activeRoom, activeSession]
  );

  const removeMember = useCallback(
    async (memberId: string) => {
      if (!activeRoom || !activeSession || activeSession.role !== 'owner') return;
      const res = await fetch(
        `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/members/${encodeURIComponent(memberId)}`,
        {
          method: 'DELETE',
          headers: { 'x-member-token': activeSession.memberToken },
        }
      );
      if (res.ok) {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.filter((m) => m.id !== memberId),
              }
            : prev
        );
      }
    },
    [activeRoom, activeSession]
  );

  const updateDocumentContent = useCallback(
    (docId: string, content: string) => {
      if (!canEdit) return;
      setActiveRoom((prev) =>
        prev
          ? {
              ...prev,
              documents: prev.documents.map((doc) =>
                doc.id === docId
                  ? { ...doc, content, updatedAt: new Date().toISOString() }
                  : doc
              ),
            }
          : prev
      );
      if (activeRoom && activeSession) {
        void fetch(
          `${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/documents/${encodeURIComponent(docId)}`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'x-member-token': activeSession.memberToken,
            },
            body: JSON.stringify({ content }),
          }
        );
      }
    },
    [activeRoom, activeSession, canEdit]
  );

  const persistDeck = useCallback(
    (deck: PresentationDeck) => {
      if (!activeRoom || !activeSession || !canEdit) return;
      void fetch(`${API_BASE}/api/rooms/${encodeURIComponent(activeRoom.id)}/deck`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': activeSession.memberToken,
        },
        body: JSON.stringify({ deck }),
      });
    },
    [activeRoom, activeSession, canEdit]
  );

  const addSlide = useCallback(
    (slide: Omit<PresentationSlide, 'id'>) => {
      if (!canEdit) return;
      setActiveRoom((prev) => {
        if (!prev) return prev;
        const nextDeck: PresentationDeck = {
          ...prev.deck,
          updatedAt: new Date().toISOString(),
          slides: [
            ...prev.deck.slides,
            { ...slide, id: `slide-${generateSecureId(4)}` },
          ],
        };
        persistDeck(nextDeck);
        return { ...prev, deck: nextDeck };
      });
    },
    [canEdit, persistDeck]
  );

  const updateSlide = useCallback(
    (slideId: string, partial: Partial<PresentationSlide>) => {
      if (!canEdit) return;
      setActiveRoom((prev) => {
        if (!prev) return prev;
        const nextDeck: PresentationDeck = {
          ...prev.deck,
          updatedAt: new Date().toISOString(),
          slides: prev.deck.slides.map((s) =>
            s.id === slideId ? { ...s, ...partial } : s
          ),
        };
        persistDeck(nextDeck);
        return { ...prev, deck: nextDeck };
      });
    },
    [canEdit, persistDeck]
  );

  const value: WorkspaceContextValue = useMemo(
    () => ({
      roomSummaries,
      activeRoom,
      activeRoomId: activeRoom?.id ?? null,
      activeSession,
      myRole,
      isLoadingRoom,
      roomError,
      syncStatusMessage,
      theme,
      displayName,
      connectionState,
      yDoc: yDocState,
      yProvider: yProviderState,
      ySynced,
      setTheme,
      toggleTheme,
      setDisplayName,
      hasSavedSession,
      createRoom,
      openRoom,
      exitRoom,
      clearRoomError,
      deleteRoom,
      selectFile,
      closeTab,
      updateFileContent,
      createFile,
      createFolder,
      renameFile,
      deleteFile,
      sendChatMessage,
      aiStatus,
      byokApiKey,
      setByokApiKey,
      agentBusy,
      createAgentConversation,
      selectAgentConversation,
      submitAgentPrompt,
      resolveProposal,
      resolveAllProposals,
      saveDocumentDraft,
      applyDeckDraft,
      exportDeckPptx,
      updateAccessSettings,
      rotateInviteToken,
      updateMemberRole,
      removeMember,
      updateDocumentContent,
      addSlide,
      updateSlide,
    }),
    [
      activeRoom,
      activeSession,
      addSlide,
      agentBusy,
      aiStatus,
      applyDeckDraft,
      byokApiKey,
      clearRoomError,
      closeTab,
      connectionState,
      createAgentConversation,
      createFile,
      createFolder,
      createRoom,
      deleteFile,
      deleteRoom,
      displayName,
      exitRoom,
      exportDeckPptx,
      hasSavedSession,
      isLoadingRoom,
      myRole,
      openRoom,
      removeMember,
      renameFile,
      resolveAllProposals,
      resolveProposal,
      roomError,
      roomSummaries,
      rotateInviteToken,
      saveDocumentDraft,
      selectAgentConversation,
      selectFile,
      sendChatMessage,
      setByokApiKey,
      setDisplayName,
      setTheme,
      submitAgentPrompt,
      syncStatusMessage,
      theme,
      toggleTheme,
      updateAccessSettings,
      updateDocumentContent,
      updateFileContent,
      updateMemberRole,
      updateSlide,
      yDocState,
      yProviderState,
      ySynced,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
