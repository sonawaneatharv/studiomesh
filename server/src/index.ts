import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import {
  analyzeWorkspaceArchitecture,
  type AgentChatRequest,
  type AgentId,
  type AgentMessage,
  type CreateRoomRequest,
  type JoinRoomRequest,
  type PresentationDeck,
  type ProjectDocument,
  type ResolveProposalRequest,
} from '@studiomesh/shared';
import { AiGatewayError, GeminiAiProvider, type AiProvider } from './aiClient.js';
import { runArchitectAgentTurn } from './agents/architectAgent.js';
import { runCodingAgentTurn } from './agents/codingAgent.js';
import { runDocumentationAgentTurn } from './agents/documentationAgent.js';
import { runPresentationAgentTurn } from './agents/presentationAgent.js';
import { runResearchAgentTurn } from './agents/researchAgent.js';
import { generateDeckPptxBuffer } from './exportPptx.js';
import { generateId, RoomStore } from './roomStore.js';
import { YjsWsCoordinator } from './wsSync.js';

// Auto-load .env if present (Option A: set GEMINI_API_KEY once on server)
const serverDir = path.dirname(fileURLToPath(import.meta.url));
for (const envCandidate of [
  path.resolve(serverDir, '../../.env'),
  path.resolve(serverDir, '../.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (fs.existsSync(envCandidate)) {
    try {
      process.loadEnvFile(envCandidate);
    } catch {
      // Ignore malformed env file or already loaded
    }
  }
}

const PORT = Number(process.env.PORT ?? 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN;

export function createAppServer(dataDir?: string, aiProvider: AiProvider = new GeminiAiProvider()) {
  const app = express();
  app.use(
    cors(
      CLIENT_ORIGIN
        ? { origin: CLIENT_ORIGIN.split(',').map((s) => s.trim()), credentials: true }
        : undefined
    )
  );
  app.use(express.json({ limit: '5mb' }));

  const store = new RoomStore(dataDir);
  const wsCoordinator = new YjsWsCoordinator(store);

  const getToken = (req: express.Request): string => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
    const header = req.headers['x-member-token'];
    return typeof header === 'string' ? header.trim() : '';
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'studiomesh-server',
      phase: 6,
      storage: store.storageMode,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json({
      serverConfigured: aiProvider.isServerConfigured(),
      model: aiProvider.getDefaultModel(),
    });
  });

  app.post('/api/rooms', (req, res) => {
    const body = req.body as Partial<CreateRoomRequest>;
    if (!body || typeof body.name !== 'string') {
      res.status(400).json({ error: 'Room name is required.' });
      return;
    }

    const { loaded, session } = store.createRoom({
      name: body.name,
      description: body.description ?? '',
      template: body.template ?? 'react-web',
      displayName: body.displayName ?? 'Room Owner',
      files: body.files ?? {},
      openTabs: body.openTabs ?? [],
      activeFile: body.activeFile ?? null,
      documents: body.documents ?? [],
      deck: body.deck ?? {
        id: 'deck-1',
        title: body.name,
        subtitle: '',
        updatedAt: new Date().toISOString(),
        slides: [],
      },
    });

    res.status(201).json({
      room: store.toWorkspaceRoom(loaded, session.role),
      session,
    });
  });

  app.post('/api/rooms/:roomId/join', (req, res) => {
    const { roomId } = req.params;
    const body = (req.body ?? {}) as Partial<JoinRoomRequest>;
    const result = store.joinRoom(roomId, {
      inviteToken: body.inviteToken,
      memberToken: body.memberToken || getToken(req),
      displayName: body.displayName ?? 'Teammate',
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      room: store.toWorkspaceRoom(result.loaded, result.session.role),
      session: result.session,
    });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const { roomId } = req.params;
    const token = getToken(req);
    const member = store.authenticateMember(roomId, token);
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    res.json({
      room: store.toWorkspaceRoom(loaded, member.role),
      session: {
        roomId,
        memberId: member.id,
        memberToken: token,
        role: member.role,
        displayName: member.displayName,
      },
    });
  });

  app.patch('/api/rooms/:roomId/access', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member || member.role !== 'owner') {
      res.status(403).json({ error: 'Only the room owner can modify room access.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const { inviteEnabled, defaultJoinRole } = req.body as {
      inviteEnabled?: boolean;
      defaultJoinRole?: 'editor' | 'viewer';
    };
    if (typeof inviteEnabled === 'boolean') {
      loaded.record.access.inviteEnabled = inviteEnabled;
    }
    if (defaultJoinRole === 'editor' || defaultJoinRole === 'viewer') {
      loaded.record.access.defaultJoinRole = defaultJoinRole;
    }
    store.schedulePersist(roomId);
    res.json({ access: loaded.record.access });
  });

  app.post('/api/rooms/:roomId/rotate-invite', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member || member.role !== 'owner') {
      res.status(403).json({ error: 'Only the room owner can rotate invite links.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    loaded.record.access.inviteToken = generateId('inv', 18);
    store.schedulePersist(roomId);
    res.json({ access: loaded.record.access });
  });

  app.patch('/api/rooms/:roomId/members/me', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    const { displayName } = (req.body ?? {}) as { displayName?: string };
    const clean = displayName?.trim().slice(0, 40);
    if (!clean) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    member.displayName = clean;
    store.schedulePersist(roomId);
    res.json({
      member: {
        id: member.id,
        displayName: member.displayName,
        role: member.role,
        color: member.color,
        online: member.online,
        lastSeenAt: member.lastSeenAt,
      },
    });
  });

  app.patch('/api/rooms/:roomId/members/:memberId', (req, res) => {
    const { roomId, memberId } = req.params;
    const actor = store.authenticateMember(roomId, getToken(req));
    if (!actor || actor.role !== 'owner') {
      res.status(403).json({ error: 'Only the room owner can change member roles.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const target = loaded.record.members.find((m) => m.id === memberId);
    if (!target || target.role === 'owner') {
      res.status(404).json({ error: 'Target member not found or cannot be modified.' });
      return;
    }
    const { role } = req.body as { role?: 'editor' | 'viewer' };
    if (role !== 'editor' && role !== 'viewer') {
      res.status(400).json({ error: 'Role must be editor or viewer.' });
      return;
    }
    target.role = role;
    store.schedulePersist(roomId);
    res.json({
      member: {
        id: target.id,
        displayName: target.displayName,
        role: target.role,
        color: target.color,
        online: target.online,
        lastSeenAt: target.lastSeenAt,
      },
    });
  });

  app.delete('/api/rooms/:roomId/members/:memberId', (req, res) => {
    const { roomId, memberId } = req.params;
    const actor = store.authenticateMember(roomId, getToken(req));
    if (!actor || actor.role !== 'owner') {
      res.status(403).json({ error: 'Only the room owner can remove members.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const idx = loaded.record.members.findIndex((m) => m.id === memberId);
    if (idx === -1 || loaded.record.members[idx].role === 'owner') {
      res.status(404).json({ error: 'Target member not found or cannot be removed.' });
      return;
    }
    loaded.record.members.splice(idx, 1);
    wsCoordinator.disconnectMember(roomId, memberId);
    store.schedulePersist(roomId);
    res.json({ removedMemberId: memberId });
  });

  app.post('/api/rooms/:roomId/agents/:agentId/conversations', (req, res) => {
    const { roomId, agentId } = req.params as { roomId: string; agentId: AgentId };
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers have read-only access and cannot create agent sessions.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const { title } = (req.body ?? {}) as { title?: string };
    const conv = store.createConversation(loaded, agentId, title);
    res.status(201).json({
      conversation: conv,
      conversations: loaded.record.agentConversations[agentId],
      activeConversationId: conv.id,
    });
  });

  app.post('/api/rooms/:roomId/agents/:agentId/chat', async (req, res) => {
    const { roomId, agentId } = req.params as { roomId: string; agentId: AgentId };
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers have read-only access and cannot run workspace AI agents.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<AgentChatRequest>;
    const prompt = body.prompt?.trim() ?? '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt cannot be empty.' });
      return;
    }

    const conv = store.getOrCreateConversation(loaded, agentId, body.conversationId);
    loaded.record.activeConversationIds[agentId] = conv.id;
    const now = new Date().toISOString();

    if (conv.messages.length === 0) {
      conv.title = prompt.slice(0, 38) + (prompt.length > 38 ? '...' : '');
    }

    const userMessage: AgentMessage = {
      id: generateId('usr', 5),
      role: 'user',
      content: prompt,
      createdAt: now,
    };
    conv.messages.push(userMessage);
    conv.updatedAt = now;

    const byokHeader = req.headers['x-ai-api-key'];
    const apiKeyOverride = typeof byokHeader === 'string' ? byokHeader : undefined;
    const liveFiles = store.getLiveFiles(loaded);

    try {
      let assistantMessage: AgentMessage;
      if (agentId === 'coding') {
        ({ assistantMessage } = await runCodingAgentTurn({
          provider: aiProvider,
          files: liveFiles,
          conversation: conv,
          prompt,
          activeFile: body.activeFile,
          apiKeyOverride,
        }));
      } else if (agentId === 'research') {
        ({ assistantMessage } = await runResearchAgentTurn({
          provider: aiProvider,
          projectName: loaded.record.name,
          files: liveFiles,
          conversation: conv,
          prompt,
          attachments: body.attachments,
          apiKeyOverride,
        }));
      } else if (agentId === 'documentation') {
        ({ assistantMessage } = await runDocumentationAgentTurn({
          provider: aiProvider,
          projectName: loaded.record.name,
          projectDescription: loaded.record.description,
          files: liveFiles,
          existingDocs: loaded.record.documents,
          conversation: conv,
          prompt,
          docKind: body.docKind,
          apiKeyOverride,
        }));
      } else if (agentId === 'presentation') {
        ({ assistantMessage } = await runPresentationAgentTurn({
          provider: aiProvider,
          projectName: loaded.record.name,
          projectDescription: loaded.record.description,
          files: liveFiles,
          documents: loaded.record.documents,
          conversation: conv,
          prompt,
          apiKeyOverride,
        }));
      } else {
        ({ assistantMessage } = await runArchitectAgentTurn({
          provider: aiProvider,
          projectName: loaded.record.name,
          files: liveFiles,
          conversation: conv,
          prompt,
          activeFile: body.activeFile,
          apiKeyOverride,
        }));
      }

      conv.messages.push(assistantMessage);
      conv.updatedAt = assistantMessage.createdAt;
      store.schedulePersist(roomId);
      res.json({ conversation: conv, assistantMessage });
    } catch (err) {
      const gwErr =
        err instanceof AiGatewayError
          ? err
          : new AiGatewayError(
              'PROVIDER_ERROR',
              502,
              err instanceof Error ? err.message : 'Unexpected AI provider error.'
            );

      const errorMessage: AgentMessage = {
        id: generateId('err', 5),
        role: 'assistant',
        content: gwErr.message,
        createdAt: new Date().toISOString(),
        status: gwErr.code === 'MISSING_API_KEY' ? 'unconfigured' : 'error',
        errorMessage: gwErr.message,
      };
      conv.messages.push(errorMessage);
      conv.updatedAt = errorMessage.createdAt;
      store.schedulePersist(roomId);
      res.status(gwErr.statusCode).json({
        error: gwErr.message,
        code: gwErr.code,
        conversation: conv,
        assistantMessage: errorMessage,
      });
    }
  });

  app.post('/api/rooms/:roomId/agents/coding/proposals/resolve', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot approve or apply workspace edits.' });
      return;
    }

    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const body = (req.body ?? {}) as Partial<ResolveProposalRequest>;
    const conv = (loaded.record.agentConversations.coding ?? []).find(
      (c) => c.id === body.conversationId
    );
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const msg = conv.messages.find((m) => m.id === body.messageId);
    const proposal =
      msg?.proposals && typeof body.proposalIndex === 'number'
        ? msg.proposals[body.proposalIndex]
        : undefined;
    if (!proposal) {
      res.status(404).json({ error: 'Proposed edit not found.' });
      return;
    }
    if (proposal.status !== 'pending') {
      res.status(409).json({ error: `Proposal already ${proposal.status}.` });
      return;
    }

    if (body.decision !== 'approve' && body.decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }

    if (body.decision === 'approve') {
      store.applyFileProposalToYDoc(loaded, proposal, member.displayName);
      proposal.status = 'approved';
    } else {
      proposal.status = 'rejected';
      store.schedulePersist(roomId);
    }

    res.json({
      conversation: conv,
      appliedPath: body.decision === 'approve' ? proposal.path : undefined,
    });
  });

  app.post('/api/rooms/:roomId/agents/coding/proposals/resolve-all', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot approve or apply workspace edits.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const { conversationId, messageId, decision } = (req.body ?? {}) as {
      conversationId?: string;
      messageId?: string;
      decision?: 'approve' | 'reject';
    };
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be approve or reject.' });
      return;
    }
    const conv = (loaded.record.agentConversations.coding ?? []).find(
      (c) => c.id === conversationId
    );
    const msg = conv?.messages.find((m) => m.id === messageId);
    if (!conv || !msg?.proposals?.length) {
      res.status(404).json({ error: 'Proposals not found.' });
      return;
    }
    const pending = msg.proposals.filter((p) => p.status === 'pending');
    if (pending.length === 0) {
      res.status(409).json({ error: 'No pending proposals left in this message.' });
      return;
    }

    let appliedPaths: string[] = [];
    if (decision === 'approve') {
      appliedPaths = store.applyFileProposalsBatchToYDoc(
        loaded,
        pending,
        member.displayName
      );
      for (const p of pending) p.status = 'approved';
    } else {
      for (const p of pending) p.status = 'rejected';
      store.schedulePersist(roomId);
    }

    res.json({ conversation: conv, appliedPaths });
  });

  app.post('/api/rooms/:roomId/agents/documentation/save', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot save documentation.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const { conversationId, messageId, content, writeToWorkspace } = (req.body ?? {}) as {
      conversationId?: string;
      messageId?: string;
      content?: string;
      writeToWorkspace?: boolean;
    };

    const conv = (loaded.record.agentConversations.documentation ?? []).find(
      (c) => c.id === conversationId
    );
    const msg = conv?.messages.find((m) => m.id === messageId);
    const draft = msg?.documentDraft;
    if (!conv || !draft) {
      res.status(404).json({ error: 'Document draft not found.' });
      return;
    }

    const finalContent = typeof content === 'string' ? content : draft.content;
    draft.content = finalContent;
    draft.status = 'saved';

    const docRecord: ProjectDocument = {
      id: draft.id,
      title: draft.title,
      kind: draft.kind,
      filePath: draft.filePath,
      content: finalContent,
      updatedAt: new Date().toISOString(),
      sourceFiles: draft.sourceFiles,
    };

    const existingIdx = loaded.record.documents.findIndex(
      (d) => d.id === docRecord.id || d.filePath === docRecord.filePath
    );
    if (existingIdx >= 0) {
      loaded.record.documents[existingIdx] = docRecord;
    } else {
      loaded.record.documents.unshift(docRecord);
    }

    if (writeToWorkspace) {
      store.applyFileProposalToYDoc(
        loaded,
        {
          path: docRecord.filePath,
          action: 'update',
          proposedContent: finalContent,
          summary: `Saved documentation (${docRecord.title})`,
        },
        member.displayName
      );
    } else {
      store.schedulePersist(roomId);
    }

    res.json({
      conversation: conv,
      documents: loaded.record.documents,
      savedDoc: docRecord,
    });
  });

  app.put('/api/rooms/:roomId/documents/:docId', (req, res) => {
    const { roomId, docId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot edit documents.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const { content } = (req.body ?? {}) as { content?: string };
    const doc = loaded.record.documents.find((d) => d.id === docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (typeof content === 'string') {
      doc.content = content;
      doc.updatedAt = new Date().toISOString();
      store.schedulePersist(roomId);
    }
    res.json({ documents: loaded.record.documents });
  });

  app.post('/api/rooms/:roomId/agents/presentation/apply', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot update presentation decks.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const { conversationId, messageId } = (req.body ?? {}) as {
      conversationId?: string;
      messageId?: string;
    };
    const conv = (loaded.record.agentConversations.presentation ?? []).find(
      (c) => c.id === conversationId
    );
    const msg = conv?.messages.find((m) => m.id === messageId);
    const draft = msg?.deckDraft;
    if (!conv || !draft) {
      res.status(404).json({ error: 'Presentation draft not found.' });
      return;
    }

    draft.status = 'applied';
    const deck: PresentationDeck = {
      id: draft.id,
      title: draft.title,
      subtitle: draft.subtitle,
      updatedAt: new Date().toISOString(),
      slides: draft.slides,
    };
    loaded.record.deck = deck;
    store.schedulePersist(roomId);

    res.json({ conversation: conv, deck });
  });

  app.put('/api/rooms/:roomId/deck', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    if (member.role === 'viewer') {
      res.status(403).json({ error: 'Viewers cannot edit presentations.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const body = req.body as { deck?: PresentationDeck };
    if (!body?.deck || !Array.isArray(body.deck.slides)) {
      res.status(400).json({ error: 'Valid deck object is required.' });
      return;
    }
    loaded.record.deck = {
      ...body.deck,
      updatedAt: new Date().toISOString(),
    };
    store.schedulePersist(roomId);
    res.json({ deck: loaded.record.deck });
  });

  app.post('/api/rooms/:roomId/deck/export/pptx', async (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const deck = ((req.body as { deck?: PresentationDeck })?.deck) ?? loaded.record.deck;
    if (!deck || !Array.isArray(deck.slides) || deck.slides.length === 0) {
      res.status(400).json({ error: 'Presentation deck has no slides to export.' });
      return;
    }
    try {
      const buffer = await generateDeckPptxBuffer(deck);
      const safeName = (deck.title || 'presentation')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 48);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pptx"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate PPTX export.',
      });
    }
  });

  app.get('/api/rooms/:roomId/architecture', (req, res) => {
    const { roomId } = req.params;
    const member = store.authenticateMember(roomId, getToken(req));
    if (!member) {
      res.status(401).json({ error: 'Valid room member token required.' });
      return;
    }
    const loaded = store.getOrLoadRoom(roomId);
    if (!loaded) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    const graph = analyzeWorkspaceArchitecture(store.getLiveFiles(loaded));
    res.json(graph);
  });

  // Serve built client SPA in production regardless of cwd
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDistDir = path.resolve(currentDir, '../../client/dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api\/|\/ws\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  server.on('upgrade', (request, socket, head) => {
    wsCoordinator.handleUpgrade(request, socket, head);
  });
  server.on('close', () => {
    wsCoordinator.close();
    store.close();
  });

  return { app, server, store, wsCoordinator };
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  const { server, store } = createAppServer();
  store
    .init()
    .then(() => {
      server.listen(PORT, '0.0.0.0', () => {
        console.log(
          `[StudioMesh Server] Listening on http://0.0.0.0:${PORT} (storage=${store.storageMode})`
        );
      });
    })
    .catch((err) => {
      console.error('[StudioMesh Server] Failed to initialize room store:', err);
      process.exit(1);
    });

  const shutdown = () => {
    void store.closeAsync().finally(() => {
      server.close(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
