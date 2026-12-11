import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import * as Y from 'yjs';
import type {
  AgentConversation,
  AgentId,
  ChatMessage,
  CreateRoomRequest,
  PresentationDeck,
  ProjectDocument,
  RoomAccessSettings,
  RoomMember,
  RoomRole,
  RoomSessionCredentials,
  WorkspaceFile,
  WorkspaceRoom,
} from '@studiomesh/shared';

export interface StoredMemberSecret {
  id: string;
  displayName: string;
  role: RoomRole;
  color: string;
  tokenHash: string;
  online: boolean;
  activeFile?: string;
  lastSeenAt: string;
}

export interface PersistedRoomRecord {
  id: string;
  name: string;
  description: string;
  template: WorkspaceRoom['template'];
  createdAt: string;
  updatedAt: string;
  access: RoomAccessSettings;
  ownerTokenHash: string;
  members: StoredMemberSecret[];
  openTabs: string[];
  activeFile: string | null;
  agentConversations: Record<AgentId, AgentConversation[]>;
  activeConversationIds: Record<AgentId, string>;
  documents: ProjectDocument[];
  deck: PresentationDeck;
  yDocUpdateBase64: string;
}

export interface LoadedRoom {
  record: PersistedRoomRecord;
  doc: Y.Doc;
  persistTimer?: NodeJS.Timeout;
}

const MEMBER_COLORS = [
  '#818cf8',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#38bdf8',
  '#a78bfa',
  '#fb7185',
];

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function safeTokenCompare(rawToken: string, expectedHash: string): boolean {
  const candidate = Buffer.from(hashToken(rawToken), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function safeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateId(prefix: string, bytes = 12): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`;
}

function createEmptyConversations(): Record<AgentId, AgentConversation[]> {
  const now = new Date().toISOString();
  const agents: { id: AgentId; title: string }[] = [
    { id: 'coding', title: 'Coding Session 1' },
    { id: 'research', title: 'Research Session 1' },
    { id: 'documentation', title: 'Docs Draft 1' },
    { id: 'presentation', title: 'Slide Deck 1' },
    { id: 'architect', title: 'Architecture Review 1' },
  ];
  const map = {} as Record<AgentId, AgentConversation[]>;
  for (const a of agents) {
    map[a.id] = [
      {
        id: `${a.id}-conv-1`,
        agentId: a.id,
        title: a.title,
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
    ];
  }
  return map;
}

export class RoomStore {
  private readonly dataDir: string;
  private readonly activeRooms = new Map<string, LoadedRoom>();
  private readonly pool: Pool | null = null;
  private readonly pendingDbWrites = new Set<Promise<void>>();
  private closed = false;

  constructor(dataDir?: string, databaseUrl = process.env.DATABASE_URL) {
    this.dataDir =
      dataDir ?? path.resolve(process.cwd(), process.env.DATA_DIR || 'data/rooms');
    fs.mkdirSync(this.dataDir, { recursive: true });

    const cleanDbUrl = databaseUrl?.trim();
    if (cleanDbUrl) {
      this.pool = new Pool({
        connectionString: cleanDbUrl,
        max: 5,
        idleTimeoutMillis: 20000,
        connectionTimeoutMillis: 15000,
        ssl: /localhost|127\.0\.0\.1/.test(cleanDbUrl)
          ? undefined
          : { rejectUnauthorized: false },
      });
      // Prevent unhandled 'error' crashes when Neon scales compute to zero while idle
      this.pool.on('error', (err) => {
        console.error('[RoomStore] PostgreSQL idle pool error:', err.message);
      });
    }
  }

  get storageMode(): 'postgres' | 'disk' {
    return this.pool ? 'postgres' : 'disk';
  }

  async init(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS studiomesh_rooms (
        id TEXT PRIMARY KEY,
        updated_at TIMESTAMPTZ NOT NULL,
        data JSONB NOT NULL
      )
    `);
    const res = await this.pool.query<{ id: string; data: PersistedRoomRecord }>(
      'SELECT id, data FROM studiomesh_rooms'
    );
    for (const row of res.rows) {
      if (row.data && !this.activeRooms.has(row.id)) {
        this.hydrateRecord(row.data);
      }
    }
    console.log(`[RoomStore] Loaded ${res.rows.length} persisted room(s) from PostgreSQL.`);
  }

  private roomFilePath(roomId: string): string {
    const safeId = roomId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.dataDir, `${safeId}.json`);
  }

  private hydrateRecord(record: PersistedRoomRecord): LoadedRoom {
    const doc = new Y.Doc();
    if (record.yDocUpdateBase64) {
      const update = Buffer.from(record.yDocUpdateBase64, 'base64');
      Y.applyUpdate(doc, new Uint8Array(update));
    }
    record.members = record.members.map((m) => ({ ...m, online: false }));
    const loaded: LoadedRoom = { record, doc };
    doc.on('update', () => {
      this.schedulePersist(record.id);
    });
    this.activeRooms.set(record.id, loaded);
    return loaded;
  }

  private enqueueDbWrite(record: PersistedRoomRecord): void {
    if (!this.pool) return;
    const payload = JSON.stringify(record);
    const writePromise = this.pool
      .query(
        `INSERT INTO studiomesh_rooms (id, updated_at, data)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (id) DO UPDATE
         SET updated_at = EXCLUDED.updated_at,
             data = EXCLUDED.data`,
        [record.id, record.updatedAt, payload]
      )
      .then(() => undefined)
      .catch((err) => {
        console.error(`[RoomStore] Postgres persist failed for ${record.id}:`, err);
      })
      .finally(() => {
        this.pendingDbWrites.delete(writePromise);
      });
    this.pendingDbWrites.add(writePromise);
  }

  private persistNow(loaded: LoadedRoom): void {
    if (this.closed) return;
    const { record, doc } = loaded;
    record.updatedAt = new Date().toISOString();
    record.yDocUpdateBase64 = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
    const filePath = this.roomFilePath(record.id);
    const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
    this.enqueueDbWrite(record);
  }

  schedulePersist(roomId: string): void {
    if (this.closed) return;
    const loaded = this.activeRooms.get(roomId);
    if (!loaded) return;
    if (loaded.persistTimer) {
      clearTimeout(loaded.persistTimer);
    }
    loaded.persistTimer = setTimeout(() => {
      loaded.persistTimer = undefined;
      if (this.closed) return;
      try {
        this.persistNow(loaded);
      } catch (err) {
        console.error(`[RoomStore] Failed to persist room ${roomId}:`, err);
      }
    }, 350);
  }

  flushAll(): void {
    for (const loaded of this.activeRooms.values()) {
      if (loaded.persistTimer) {
        clearTimeout(loaded.persistTimer);
        loaded.persistTimer = undefined;
      }
      this.persistNow(loaded);
    }
  }

  close(): void {
    this.flushAll();
    this.closed = true;
    for (const loaded of this.activeRooms.values()) {
      if (loaded.persistTimer) {
        clearTimeout(loaded.persistTimer);
        loaded.persistTimer = undefined;
      }
      loaded.doc.destroy();
    }
    this.activeRooms.clear();
  }

  async closeAsync(): Promise<void> {
    this.close();
    if (this.pendingDbWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingDbWrites));
    }
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
    }
  }

  getOrLoadRoom(roomId: string): LoadedRoom | null {
    const cached = this.activeRooms.get(roomId);
    if (cached) return cached;

    const filePath = this.roomFilePath(roomId);
    if (!fs.existsSync(filePath)) {
      return null;
    }

    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const record = JSON.parse(raw) as PersistedRoomRecord;
      return this.hydrateRecord(record);
    } catch (err) {
      console.error(`[RoomStore] Failed loading room ${roomId}:`, err);
      return null;
    }
  }

  createRoom(input: CreateRoomRequest): {
    loaded: LoadedRoom;
    session: RoomSessionCredentials;
  } {
    const now = new Date().toISOString();
    const roomId = generateId('rm', 12);
    const inviteToken = generateId('inv', 18);
    const ownerToken = generateId('tok', 20);
    const ownerId = generateId('mem', 8);
    const ownerName = input.displayName.trim() || 'Room Owner';

    const doc = new Y.Doc();
    const yFiles = doc.getMap<Y.Text>('files');
    const yFileMeta = doc.getMap<{ language: string; updatedAt: string; updatedBy?: string }>('fileMeta');
    const yChat = doc.getArray<ChatMessage>('chat');

    doc.transact(() => {
      for (const [filePath, file] of Object.entries(input.files ?? {})) {
        const yText = new Y.Text(file.content);
        yFiles.set(filePath, yText);
        yFileMeta.set(filePath, {
          language: file.language,
          updatedAt: file.updatedAt || now,
          updatedBy: ownerName,
        });
      }
      yChat.push([
        {
          id: generateId('msg', 6),
          senderId: 'system',
          senderName: 'Workspace',
          senderColor: '#6366f1',
          text: `Room "${input.name.trim() || 'Untitled Project'}" created by ${ownerName}.`,
          createdAt: now,
        },
      ]);
    });

    const conversations = createEmptyConversations();
    const record: PersistedRoomRecord = {
      id: roomId,
      name: input.name.trim() || 'Untitled Project',
      description: input.description.trim() || 'Collaborative student workspace',
      template: input.template,
      createdAt: now,
      updatedAt: now,
      access: {
        inviteEnabled: true,
        defaultJoinRole: 'editor',
        inviteToken,
      },
      ownerTokenHash: hashToken(ownerToken),
      members: [
        {
          id: ownerId,
          displayName: ownerName,
          role: 'owner',
          color: MEMBER_COLORS[0],
          tokenHash: hashToken(ownerToken),
          online: false,
          activeFile: input.activeFile ?? undefined,
          lastSeenAt: now,
        },
      ],
      openTabs: input.openTabs ?? [],
      activeFile: input.activeFile ?? null,
      agentConversations: conversations,
      activeConversationIds: {
        coding: conversations.coding[0].id,
        research: conversations.research[0].id,
        documentation: conversations.documentation[0].id,
        presentation: conversations.presentation[0].id,
        architect: conversations.architect[0].id,
      },
      documents: input.documents ?? [],
      deck: input.deck ?? {
        id: 'deck-1',
        title: 'Project Presentation',
        subtitle: '',
        updatedAt: now,
        slides: [],
      },
      yDocUpdateBase64: '',
    };

    const loaded: LoadedRoom = { record, doc };
    doc.on('update', () => {
      this.schedulePersist(record.id);
    });
    this.activeRooms.set(roomId, loaded);
    this.persistNow(loaded);

    return {
      loaded,
      session: {
        roomId,
        memberId: ownerId,
        memberToken: ownerToken,
        role: 'owner',
        displayName: ownerName,
      },
    };
  }

  authenticateMember(roomId: string, token: string): StoredMemberSecret | null {
    if (!token) return null;
    const loaded = this.getOrLoadRoom(roomId);
    if (!loaded) return null;
    return (
      loaded.record.members.find((m) => safeTokenCompare(token, m.tokenHash)) ?? null
    );
  }

  joinRoom(
    roomId: string,
    opts: { inviteToken?: string; memberToken?: string; displayName: string }
  ):
    | { ok: true; loaded: LoadedRoom; session: RoomSessionCredentials }
    | { ok: false; status: number; error: string } {
    const loaded = this.getOrLoadRoom(roomId);
    if (!loaded) {
      return { ok: false, status: 404, error: `Room "${roomId}" does not exist.` };
    }

    const cleanName = opts.displayName.trim() || 'Teammate';

    // Reconnect using an existing memberToken
    if (opts.memberToken) {
      const existing = loaded.record.members.find((m) =>
        safeTokenCompare(opts.memberToken!, m.tokenHash)
      );
      if (existing) {
        existing.displayName = cleanName;
        existing.lastSeenAt = new Date().toISOString();
        this.schedulePersist(roomId);
        return {
          ok: true,
          loaded,
          session: {
            roomId,
            memberId: existing.id,
            memberToken: opts.memberToken,
            role: existing.role,
            displayName: existing.displayName,
          },
        };
      }
    }

    // Joining as a new member via invite link
    if (!loaded.record.access.inviteEnabled) {
      return {
        ok: false,
        status: 403,
        error: 'Invite link access is disabled by the room owner.',
      };
    }

    if (
      !opts.inviteToken ||
      !safeStringCompare(opts.inviteToken, loaded.record.access.inviteToken)
    ) {
      return {
        ok: false,
        status: 403,
        error: 'Invalid or revoked room invite token. Ask the room owner for the latest link.',
      };
    }

    const now = new Date().toISOString();
    const memberToken = generateId('tok', 20);
    const memberId = generateId('mem', 8);
    const color = MEMBER_COLORS[loaded.record.members.length % MEMBER_COLORS.length];

    const newMember: StoredMemberSecret = {
      id: memberId,
      displayName: cleanName,
      role: loaded.record.access.defaultJoinRole,
      color,
      tokenHash: hashToken(memberToken),
      online: false,
      lastSeenAt: now,
    };

    loaded.record.members.push(newMember);
    loaded.doc.getArray<ChatMessage>('chat').push([
      {
        id: generateId('msg', 6),
        senderId: 'system',
        senderName: 'Workspace',
        senderColor: '#6366f1',
        text: `${cleanName} joined the room as ${newMember.role}.`,
        createdAt: now,
      },
    ]);
    this.persistNow(loaded);

    return {
      ok: true,
      loaded,
      session: {
        roomId,
        memberId,
        memberToken,
        role: newMember.role,
        displayName: cleanName,
      },
    };
  }

  toWorkspaceRoom(loaded: LoadedRoom, viewerRole: RoomRole): WorkspaceRoom {
    const { record, doc } = loaded;
    const yFiles = doc.getMap<Y.Text>('files');
    const yFileMeta = doc.getMap<{ language: string; updatedAt: string; updatedBy?: string }>('fileMeta');
    const yChat = doc.getArray<ChatMessage>('chat');

    const files: Record<string, WorkspaceFile> = {};
    yFiles.forEach((yText, filePath) => {
      const meta = yFileMeta.get(filePath);
      files[filePath] = {
        path: filePath,
        content: yText.toString(),
        language: meta?.language ?? 'plaintext',
        updatedAt: meta?.updatedAt ?? record.updatedAt,
        updatedBy: meta?.updatedBy,
      };
    });

    const members: RoomMember[] = record.members.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      role: m.role,
      color: m.color,
      online: m.online,
      activeFile: m.activeFile,
      lastSeenAt: m.lastSeenAt,
    }));

    return {
      id: record.id,
      name: record.name,
      description: record.description,
      template: record.template,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      access: {
        inviteEnabled: record.access.inviteEnabled,
        defaultJoinRole: record.access.defaultJoinRole,
        // Only reveal active invite token to owner
        inviteToken: viewerRole === 'owner' ? record.access.inviteToken : 'restricted',
      },
      files,
      openTabs: record.openTabs,
      activeFile: record.activeFile,
      members,
      chat: yChat.toArray(),
      agentConversations: record.agentConversations,
      activeConversationIds: record.activeConversationIds,
      documents: record.documents,
      deck: record.deck,
    };
  }

  getLiveFiles(loaded: LoadedRoom): Record<string, WorkspaceFile> {
    const yFiles = loaded.doc.getMap<Y.Text>('files');
    const yFileMeta = loaded.doc.getMap<{
      language: string;
      updatedAt: string;
      updatedBy?: string;
    }>('fileMeta');
    const files: Record<string, WorkspaceFile> = {};
    yFiles.forEach((yText, filePath) => {
      const meta = yFileMeta.get(filePath);
      files[filePath] = {
        path: filePath,
        content: yText.toString(),
        language: meta?.language ?? detectLanguage(filePath),
        updatedAt: meta?.updatedAt ?? loaded.record.updatedAt,
        updatedBy: meta?.updatedBy,
      };
    });
    return files;
  }

  applyFileProposalToYDoc(
    loaded: LoadedRoom,
    proposal: {
      path: string;
      action: 'create' | 'update' | 'delete';
      proposedContent?: string;
      summary?: string;
    },
    actorName: string
  ): void {
    const now = new Date().toISOString();
    const yFiles = loaded.doc.getMap<Y.Text>('files');
    const yFileMeta = loaded.doc.getMap<{
      language: string;
      updatedAt: string;
      updatedBy?: string;
    }>('fileMeta');
    const yChat = loaded.doc.getArray<ChatMessage>('chat');

    loaded.doc.transact(() => {
      if (proposal.action === 'delete') {
        yFiles.delete(proposal.path);
        yFileMeta.delete(proposal.path);
      } else {
        const content = proposal.proposedContent ?? '';
        const existing = yFiles.get(proposal.path);
        if (existing) {
          existing.delete(0, existing.length);
          existing.insert(0, content);
        } else {
          yFiles.set(proposal.path, new Y.Text(content));
        }
        yFileMeta.set(proposal.path, {
          language: detectLanguage(proposal.path),
          updatedAt: now,
          updatedBy: `${actorName} (Coding Agent)`,
        });
      }

      yChat.push([
        {
          id: generateId('msg', 6),
          senderId: 'system',
          senderName: 'Coding Agent',
          senderColor: '#a78bfa',
          text: `${actorName} approved ${proposal.action} on ${proposal.path}${proposal.summary ? `: ${proposal.summary}` : ''}.`,
          createdAt: now,
        },
      ]);
    });

    this.schedulePersist(loaded.record.id);
  }

  applyFileProposalsBatchToYDoc(
    loaded: LoadedRoom,
    proposals: Array<{
      path: string;
      action: 'create' | 'update' | 'delete';
      proposedContent?: string;
      summary?: string;
    }>,
    actorName: string
  ): string[] {
    if (proposals.length === 0) return [];
    const now = new Date().toISOString();
    const yFiles = loaded.doc.getMap<Y.Text>('files');
    const yFileMeta = loaded.doc.getMap<{
      language: string;
      updatedAt: string;
      updatedBy?: string;
    }>('fileMeta');
    const yChat = loaded.doc.getArray<ChatMessage>('chat');
    const appliedPaths: string[] = [];

    loaded.doc.transact(() => {
      for (const proposal of proposals) {
        if (proposal.action === 'delete') {
          yFiles.delete(proposal.path);
          yFileMeta.delete(proposal.path);
        } else {
          const content = proposal.proposedContent ?? '';
          const existing = yFiles.get(proposal.path);
          if (existing) {
            existing.delete(0, existing.length);
            existing.insert(0, content);
          } else {
            yFiles.set(proposal.path, new Y.Text(content));
          }
          yFileMeta.set(proposal.path, {
            language: detectLanguage(proposal.path),
            updatedAt: now,
            updatedBy: `${actorName} (Coding Agent)`,
          });
        }
        appliedPaths.push(proposal.path);
      }

      yChat.push([
        {
          id: generateId('msg', 6),
          senderId: 'system',
          senderName: 'Coding Agent',
          senderColor: '#a78bfa',
          text: `${actorName} applied ${appliedPaths.length} file edit(s): ${appliedPaths.join(', ')}.`,
          createdAt: now,
        },
      ]);
    });

    this.schedulePersist(loaded.record.id);
    return appliedPaths;
  }

  createConversation(
    loaded: LoadedRoom,
    agentId: AgentId,
    title?: string
  ): AgentConversation {
    const now = new Date().toISOString();
    const list = loaded.record.agentConversations[agentId] ?? [];
    const conv: AgentConversation = {
      id: generateId(agentId, 6),
      agentId,
      title: title?.trim() || `Session ${list.length + 1}`,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    loaded.record.agentConversations[agentId] = [conv, ...list];
    loaded.record.activeConversationIds[agentId] = conv.id;
    this.schedulePersist(loaded.record.id);
    return conv;
  }

  getOrCreateConversation(
    loaded: LoadedRoom,
    agentId: AgentId,
    conversationId?: string
  ): AgentConversation {
    const list = loaded.record.agentConversations[agentId] ?? [];
    if (conversationId) {
      const found = list.find((c) => c.id === conversationId);
      if (found) return found;
    }
    const activeId = loaded.record.activeConversationIds[agentId];
    const active = list.find((c) => c.id === activeId) ?? list[0];
    if (active) return active;
    return this.createConversation(loaded, agentId);
  }
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    json: 'json',
    html: 'html',
    css: 'css',
    py: 'python',
    md: 'markdown',
    yml: 'yaml',
    yaml: 'yaml',
  };
  return map[ext] ?? 'plaintext';
}
