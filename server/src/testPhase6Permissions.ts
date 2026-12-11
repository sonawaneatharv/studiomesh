import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import type { AiProvider, StructuredModelRequest } from './aiClient.js';
import { createAppServer } from './index.js';

class DummyAi implements AiProvider {
  isServerConfigured(): boolean {
    return true;
  }
  getDefaultModel(): string {
    return 'gemini-4-hydrogen';
  }
  async generateStructuredJson<T>(_req: StructuredModelRequest): Promise<{
    data: T;
    rawText: string;
  }> {
    const data = { explanation: 'ok', filesUsed: [], proposals: [] };
    return { data: data as T, rawText: JSON.stringify(data) };
  }
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-p6-'));
  const bundle = createAppServer(tempDir, new DummyAi());
  await new Promise<void>((res) => bundle.server.listen(0, '127.0.0.1', () => res()));
  const addr = bundle.server.address();
  assert(addr && typeof addr === 'object');
  const baseHttp = `http://127.0.0.1:${addr.port}`;
  const baseWs = `ws://127.0.0.1:${addr.port}`;

  try {
    // 1. Owner creates room
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Permissions Room',
        description: 'Phase 6 check',
        template: 'react-web',
        displayName: 'Owner',
        files: {
          'index.html': {
            path: 'index.html',
            language: 'html',
            content: '<h1>Hi</h1>',
            updatedAt: new Date().toISOString(),
          },
        },
        openTabs: ['index.html'],
        activeFile: 'index.html',
        documents: [
          {
            id: 'doc-1',
            title: 'README',
            kind: 'readme',
            filePath: 'README.md',
            content: '# Hi',
            updatedAt: new Date().toISOString(),
            sourceFiles: ['index.html'],
          },
        ],
        deck: { id: 'd1', title: 'Deck', subtitle: '', updatedAt: '', slides: [] },
      }),
    });
    const created = (await createRes.json()) as any;
    const roomId: string = created.room.id;
    const ownerToken: string = created.session.memberToken;
    const inviteToken: string = created.room.access.inviteToken;

    // 2. Editor joins
    const edJoin = (await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteToken, displayName: 'EditorUser' }),
      })
    ).json()) as any;
    const editorToken: string = edJoin.session.memberToken;
    const editorId: string = edJoin.session.memberId;

    // 3. Switch default join role to viewer and join Viewer
    await fetch(`${baseHttp}/api/rooms/${roomId}/access`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-member-token': ownerToken },
      body: JSON.stringify({ defaultJoinRole: 'viewer' }),
    });

    const vwJoin = (await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteToken, displayName: 'ViewerUser' }),
      })
    ).json()) as any;
    const viewerToken: string = vwJoin.session.memberToken;

    // Verify viewer cannot call mutating endpoints
    const viewerBlockedEndpoints = [
      fetch(`${baseHttp}/api/rooms/${roomId}/access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({ inviteEnabled: false }),
      }),
      fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({}),
      }),
      fetch(`${baseHttp}/api/rooms/${roomId}/agents/coding/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({ prompt: 'test' }),
      }),
      fetch(`${baseHttp}/api/rooms/${roomId}/documents/doc-1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({ content: 'hacked' }),
      }),
      fetch(`${baseHttp}/api/rooms/${roomId}/deck`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-member-token': viewerToken },
        body: JSON.stringify({ deck: { id: 'd1', title: 'Hacked', subtitle: '', updatedAt: '', slides: [] } }),
      }),
    ];
    for (const req of viewerBlockedEndpoints) {
      const r = await req;
      assert.equal(r.status, 403, `Expected 403 for viewer on ${r.url}`);
    }
    console.log('[PASS] Viewer role blocked (403) across access, AI agents, docs, and deck mutations.');

    // Verify Editor can edit docs/AI, but cannot rotate invite or remove members
    const editorDocRes = await fetch(`${baseHttp}/api/rooms/${roomId}/documents/doc-1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-member-token': editorToken },
      body: JSON.stringify({ content: '# Updated by Editor' }),
    });
    assert.equal(editorDocRes.status, 200);

    const editorRotateRes = await fetch(`${baseHttp}/api/rooms/${roomId}/rotate-invite`, {
      method: 'POST',
      headers: { 'x-member-token': editorToken },
    });
    assert.equal(editorRotateRes.status, 403);
    console.log('[PASS] Editor permitted on workspace edits and blocked (403) from owner-only controls.');

    // 4. Verify Owner removing a connected member kicks their WebSocket (4403) & revokes API access
    const ws = new WebSocket(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(editorToken)}`
    );
    await new Promise<void>((res) => ws.once('open', () => res()));

    const closedCodePromise = new Promise<number>((res) =>
      ws.once('close', (code) => res(code))
    );

    const delRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/members/${encodeURIComponent(editorId)}`,
      {
        method: 'DELETE',
        headers: { 'x-member-token': ownerToken },
      }
    );
    assert.equal(delRes.status, 200);

    const closedCode = await closedCodePromise;
    assert.equal(closedCode, 4403, 'Removed member WS must close with 4403');

    const postKickRoom = await fetch(`${baseHttp}/api/rooms/${roomId}`, {
      headers: { 'x-member-token': editorToken },
    });
    assert.equal(postKickRoom.status, 401, 'Removed member token must be rejected');
    console.log('[PASS] Owner member removal disconnects WebSocket (4403) and revokes token (401).');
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
