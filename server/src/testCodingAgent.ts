import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import { AiGatewayError, type AiProvider, type StructuredModelRequest } from './aiClient.js';
import { createAppServer } from './index.js';

class MockAiProvider implements AiProvider {
  mode: 'ok' | 'rate_limit' = 'ok';

  isServerConfigured(): boolean {
    return false;
  }

  getDefaultModel(): string {
    return 'gemini-4-hydrogen';
  }

  async generateStructuredJson<T>(req: StructuredModelRequest): Promise<{
    data: T;
    rawText: string;
  }> {
    if (!req.apiKeyOverride) {
      throw new AiGatewayError(
        'MISSING_API_KEY',
        503,
        'No Gemini API key is configured. Set GEMINI_API_KEY on the server or provide a session BYOK key.'
      );
    }
    if (this.mode === 'rate_limit') {
      throw new AiGatewayError(
        'RATE_LIMITED',
        429,
        'Gemini API rate limit reached.'
      );
    }

    assert(req.input.includes('src/app.js'), 'Model input must include project file context');
    const payload = {
      explanation: 'Added a helper greeting export to src/app.js as requested.',
      filesUsed: ['src/app.js'],
      proposals: [
        {
          path: 'src/app.js',
          action: 'update',
          summary: 'Export greetTeam helper function',
          proposedContent: 'export function greetTeam(name) {\n  return `Hello, ${name}!`;\n}\n',
        },
        {
          path: 'src/unused.js',
          action: 'create',
          summary: 'Optional helper file',
          proposedContent: 'export const flag = true;\n',
        },
      ],
    };
    return { data: payload as T, rawText: JSON.stringify(payload) };
  }
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-p3-'));
  const provider = new MockAiProvider();
  let bundle = createAppServer(tempDir, provider);

  await new Promise<void>((res) => bundle.server.listen(0, '127.0.0.1', () => res()));
  const addr = bundle.server.address();
  assert(addr && typeof addr === 'object');
  const baseHttp = `http://127.0.0.1:${addr.port}`;
  const baseWs = `ws://127.0.0.1:${addr.port}`;

  try {
    // 1. Create room
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Coding Agent Test Room',
        description: 'Phase 3 test',
        template: 'react-web',
        displayName: 'Alice',
        files: {
          'src/app.js': {
            path: 'src/app.js',
            language: 'javascript',
            content: 'console.log("init");\n',
            updatedAt: new Date().toISOString(),
          },
        },
        openTabs: ['src/app.js'],
        activeFile: 'src/app.js',
        documents: [],
        deck: { id: 'd1', title: 'Deck', subtitle: '', updatedAt: '', slides: [] },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as any;
    const roomId: string = created.room.id;
    const ownerToken: string = created.session.memberToken;

    // 2. Missing API key error check
    const missingKeyRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-member-token': ownerToken,
      },
      body: JSON.stringify({ prompt: 'Explain src/app.js', activeFile: 'src/app.js' }),
    });
    assert.equal(missingKeyRes.status, 503);
    const missingJson = (await missingKeyRes.json()) as any;
    assert.equal(missingJson.code, 'MISSING_API_KEY');
    assert.equal(missingJson.assistantMessage.status, 'unconfigured');
    console.log('[PASS] Missing API key returns clear 503 MISSING_API_KEY and records unconfigured notice.');

    // 3. Rate limit provider error check
    provider.mode = 'rate_limit';
    const rateRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-member-token': ownerToken,
        'x-ai-api-key': 'test-byok-key',
      },
      body: JSON.stringify({ prompt: 'Add greetTeam', activeFile: 'src/app.js' }),
    });
    assert.equal(rateRes.status, 429);
    const rateJson = (await rateRes.json()) as any;
    assert.equal(rateJson.code, 'RATE_LIMITED');
    console.log('[PASS] Rate limit returns clear 429 RATE_LIMITED provider error.');

    // 4. Create a new conversation & submit successful Coding Agent request with BYOK key
    provider.mode = 'ok';
    const newConvRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/conversations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': ownerToken,
        },
        body: JSON.stringify({ title: 'Feature Sprint' }),
      }
    );
    assert.equal(newConvRes.status, 201);
    const convCreated = (await newConvRes.json()) as any;
    const convId: string = convCreated.conversation.id;

    const chatRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-member-token': ownerToken,
        'x-ai-api-key': 'test-byok-key',
      },
      body: JSON.stringify({
        conversationId: convId,
        prompt: 'Add greetTeam helper to src/app.js',
        activeFile: 'src/app.js',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = (await chatRes.json()) as any;
    assert.deepEqual(chatJson.assistantMessage.filesUsed, ['src/app.js']);
    assert.equal(chatJson.assistantMessage.proposals.length, 2);
    assert.equal(chatJson.assistantMessage.proposals[0].status, 'pending');
    console.log('[PASS] Coding request returned project-grounded explanation, filesUsed, and pending edit proposals.');

    // 5. Connect a live Yjs WS client to verify approved edit broadcasts in real time
    const collaboratorDoc = new Y.Doc();
    const ws = new WebSocket(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(ownerToken)}`
    );
    await new Promise<void>((resolve) => {
      ws.on('open', () => {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, 0);
        syncProtocol.writeSyncStep1(enc, collaboratorDoc);
        ws.send(encoding.toUint8Array(enc));
      });
      ws.on('message', (raw: Buffer) => {
        const dec = decoding.createDecoder(new Uint8Array(raw));
        const msgType = decoding.readVarUint(dec);
        if (msgType === 0) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, 0);
          const syncType = syncProtocol.readSyncMessage(dec, enc, collaboratorDoc, 'remote');
          if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
          if (syncType === syncProtocol.messageYjsSyncStep2) resolve();
        }
      });
    });

    // Approve proposal 0
    const approveRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/proposals/resolve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': ownerToken,
        },
        body: JSON.stringify({
          conversationId: convId,
          messageId: chatJson.assistantMessage.id,
          proposalIndex: 0,
          decision: 'approve',
        }),
      }
    );
    assert.equal(approveRes.status, 200);
    const approveJson = (await approveRes.json()) as any;
    assert.equal(approveJson.appliedPath, 'src/app.js');
    assert.equal(approveJson.conversation.messages[1].proposals[0].status, 'approved');

    // Reject proposal 1
    const rejectRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/proposals/resolve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': ownerToken,
        },
        body: JSON.stringify({
          conversationId: convId,
          messageId: chatJson.assistantMessage.id,
          proposalIndex: 1,
          decision: 'reject',
        }),
      }
    );
    assert.equal(rejectRes.status, 200);
    const rejectJson = (await rejectRes.json()) as any;
    assert.equal(rejectJson.conversation.messages[1].proposals[1].status, 'rejected');

    // Wait briefly for WS update to reach collaboratorDoc
    const start = Date.now();
    while (
      !collaboratorDoc.getMap<Y.Text>('files').get('src/app.js')?.toString().includes('greetTeam')
    ) {
      if (Date.now() - start > 3000) throw new Error('Approved edit did not sync over WS');
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.equal(
      collaboratorDoc.getMap<Y.Text>('files').get('src/unused.js'),
      undefined,
      'Rejected proposal must not be created'
    );
    console.log('[PASS] Approved edit applied and broadcast over Yjs; rejected edit was not applied.');

    // 6. Verify viewer cannot approve edits
    const inviteToken = created.room.access.inviteToken;
    await fetch(`${baseHttp}/api/rooms/${roomId}/access`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-member-token': ownerToken },
      body: JSON.stringify({ defaultJoinRole: 'viewer' }),
    });
    const viewerJoin = await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, displayName: 'Viewer' }),
    });
    const viewerToken = ((await viewerJoin.json()) as any).session.memberToken;
    const viewerResolveRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/proposals/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({
          conversationId: convId,
          messageId: chatJson.assistantMessage.id,
          proposalIndex: 0,
          decision: 'approve',
        }),
      }
    );
    assert.equal(viewerResolveRes.status, 403);
    console.log('[PASS] Viewer role blocked from approving Coding Agent edits (403).');

    // 6b. Verify batch Approve All syncs multiple proposals in one Yjs transaction
    const batchConvRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/conversations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': ownerToken,
        },
        body: JSON.stringify({ title: 'Batch Apply Sprint' }),
      }
    );
    assert.equal(batchConvRes.status, 201);
    const batchConvId: string = ((await batchConvRes.json()) as any).conversation.id;

    const batchChatRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-member-token': ownerToken,
        'x-ai-api-key': 'test-byok-key',
      },
      body: JSON.stringify({
        conversationId: batchConvId,
        prompt: 'Apply all feature updates across files',
        activeFile: 'src/app.js',
      }),
    });
    assert.equal(batchChatRes.status, 200);
    const batchChatJson = (await batchChatRes.json()) as any;
    const batchMsgId: string = batchChatJson.assistantMessage.id;

    const viewerBatchRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/proposals/resolve-all`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({
          conversationId: batchConvId,
          messageId: batchMsgId,
          decision: 'approve',
        }),
      }
    );
    assert.equal(viewerBatchRes.status, 403);

    const approveAllRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/coding/proposals/resolve-all`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': ownerToken },
        body: JSON.stringify({
          conversationId: batchConvId,
          messageId: batchMsgId,
          decision: 'approve',
        }),
      }
    );
    assert.equal(approveAllRes.status, 200);
    const approveAllJson = (await approveAllRes.json()) as any;
    assert.deepEqual(approveAllJson.appliedPaths, ['src/app.js', 'src/unused.js']);
    assert.equal(approveAllJson.conversation.messages[1].proposals[0].status, 'approved');
    assert.equal(approveAllJson.conversation.messages[1].proposals[1].status, 'approved');

    const batchStart = Date.now();
    while (!collaboratorDoc.getMap<Y.Text>('files').get('src/unused.js')) {
      if (Date.now() - batchStart > 3000) {
        throw new Error('Batch-approved file src/unused.js did not sync over WS');
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    console.log('[PASS] Batch resolve-all synced multiple edits to Y.Doc and blocked viewers.');

    ws.close();
    collaboratorDoc.destroy();

    // 7. Verify conversation history persists across server reload
    bundle.store.close();
    bundle.server.closeAllConnections();
    await new Promise<void>((res) => bundle.server.close(() => res()));

    bundle = createAppServer(tempDir, provider);
    await new Promise<void>((res) => bundle.server.listen(0, '127.0.0.1', () => res()));
    const addr2 = bundle.server.address();
    assert(addr2 && typeof addr2 === 'object');
    const reloadRes = await fetch(`http://127.0.0.1:${addr2.port}/api/rooms/${roomId}`, {
      headers: { 'x-member-token': ownerToken },
    });
    assert.equal(reloadRes.status, 200);
    const reloaded = (await reloadRes.json()) as any;
    const savedConv = reloaded.room.agentConversations.coding.find(
      (c: any) => c.id === convId
    );
    assert(savedConv && savedConv.messages.length === 2, 'Coding conversation history must persist');
    assert.equal(savedConv.messages[1].proposals[0].status, 'approved');
    console.log('[PASS] Coding conversation history & proposal statuses persisted across restart.');
  } finally {
    bundle.store.close();
    bundle.server.closeAllConnections();
    await new Promise<void>((res) => bundle.server.close(() => res()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
