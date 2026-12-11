import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { createAppServer } from './index.js';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

interface TestYClient {
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  ws: WebSocket;
  close: () => Promise<void>;
}

function connectYClient(
  wsUrl: string,
  user: { memberId: string; name: string; color: string; role: string }
): Promise<TestYClient> {
  return new Promise((resolve, reject) => {
    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalStateField('user', user);

    const ws = new WebSocket(wsUrl);
    let synced = false;

    const sendBytes = (bytes: Uint8Array) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(bytes);
      }
    };

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      sendBytes(encoding.toUint8Array(enc));
    });

    awareness.on(
      'update',
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
        const changed = added.concat(updated, removed);
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          enc,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed)
        );
        sendBytes(encoding.toUint8Array(enc));
      }
    );

    ws.on('open', () => {
      const syncEnc = encoding.createEncoder();
      encoding.writeVarUint(syncEnc, MSG_SYNC);
      syncProtocol.writeSyncStep1(syncEnc, doc);
      sendBytes(encoding.toUint8Array(syncEnc));

      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID])
      );
      sendBytes(encoding.toUint8Array(awEnc));
    });

    ws.on('message', (raw: Buffer) => {
      const bytes = new Uint8Array(raw);
      const dec = decoding.createDecoder(bytes);
      const type = decoding.readVarUint(dec);
      if (type === MSG_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
        if (encoding.length(enc) > 1) {
          sendBytes(encoding.toUint8Array(enc));
        }
        if (syncType === syncProtocol.messageYjsSyncStep2 && !synced) {
          synced = true;
          resolve({
            doc,
            awareness,
            ws,
            close: () =>
              new Promise((res) => {
                ws.once('close', () => {
                  awareness.destroy();
                  doc.destroy();
                  res();
                });
                ws.close();
              }),
          });
        }
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          awareness,
          decoding.readVarUint8Array(dec),
          'remote'
        );
      }
    });

    ws.on('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000, label = 'condition') {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for: ${label}`);
    }
    await new Promise((r) => setTimeout(r, 35));
  }
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-p2-'));
  let appBundle = createAppServer(tempDir);

  await new Promise<void>((resolve) => {
    appBundle.server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = appBundle.server.address();
  assert(addr && typeof addr === 'object', 'Server must bind to port');
  let baseHttp = `http://127.0.0.1:${addr.port}`;
  let baseWs = `ws://127.0.0.1:${addr.port}`;

  try {
    // 1. Client A creates room
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Multi-Client Test Room',
        description: 'Phase 2 automated test',
        template: 'react-web',
        displayName: 'Alice',
        files: {
          'src/app.js': {
            path: 'src/app.js',
            language: 'javascript',
            content: 'console.log("hello");\n',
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
    const inviteToken: string = created.room.access.inviteToken;
    const aliceSession = created.session;

    assert(roomId.startsWith('rm_') && roomId.length >= 18, 'Room ID must be hard-to-guess');
    assert(inviteToken.startsWith('inv_') && inviteToken.length >= 24, 'Invite token must be secure');

    // 2. Client B joins via invite token
    const joinRes = await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, displayName: 'Bob' }),
    });
    assert.equal(joinRes.status, 200);
    const joined = (await joinRes.json()) as any;
    const bobSession = joined.session;
    assert.equal(bobSession.role, 'editor');

    // 3. Connect two separate Yjs WebSocket clients
    const clientA = await connectYClient(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(aliceSession.memberToken)}`,
      { memberId: aliceSession.memberId, name: 'Alice', color: '#818cf8', role: 'owner' }
    );
    const clientB = await connectYClient(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(bobSession.memberToken)}`,
      { memberId: bobSession.memberId, name: 'Bob', color: '#34d399', role: 'editor' }
    );

    // Verify presence
    await waitFor(
      () =>
        Array.from(clientA.awareness.getStates().values()).some(
          (s) => (s as any)?.user?.name === 'Bob'
        ) &&
        Array.from(clientB.awareness.getStates().values()).some(
          (s) => (s as any)?.user?.name === 'Alice'
        ),
      4000,
      'mutual presence awareness'
    );
    console.log('[PASS] Two clients joined room and observed mutual live presence.');

    // Verify shared code editing & new file sync
    clientA.doc.transact(() => {
      const yText = clientA.doc.getMap<Y.Text>('files').get('src/app.js')!;
      yText.insert(yText.length, 'console.log("from Alice");\n');
    });

    await waitFor(
      () =>
        clientB.doc.getMap<Y.Text>('files').get('src/app.js')?.toString().includes('from Alice') ??
        false,
      4000,
      'Alice edit synced to Bob'
    );

    clientB.doc.transact(() => {
      clientB.doc.getMap<Y.Text>('files').set('src/helper.js', new Y.Text('export const x = 42;\n'));
    });

    await waitFor(
      () => clientA.doc.getMap<Y.Text>('files').get('src/helper.js')?.toString() === 'export const x = 42;\n',
      4000,
      'Bob new file synced to Alice'
    );
    console.log('[PASS] Real-time shared code edits & file creation synchronized between clients.');

    // Verify team chat sync
    clientB.doc.getArray('chat').push([
      {
        id: 'm1',
        senderId: bobSession.memberId,
        senderName: 'Bob',
        senderColor: '#34d399',
        text: 'Hey Alice, helper.js is ready!',
        createdAt: new Date().toISOString(),
      },
    ]);

    await waitFor(
      () =>
        clientA.doc
          .getArray<any>('chat')
          .toArray()
          .some((m) => m.text === 'Hey Alice, helper.js is ready!'),
      4000,
      'chat message synced from Bob to Alice'
    );
    console.log('[PASS] Team chat message synchronized in real time.');

    // 4. Test disconnect, server restart persistence, and reconnect recovery
    await clientA.close();
    await clientB.close();
    appBundle.store.close();
    appBundle.server.closeAllConnections();
    await new Promise<void>((res) => appBundle.server.close(() => res()));

    // Restart server from persisted disk store
    appBundle = createAppServer(tempDir);
    await new Promise<void>((resolve) => {
      appBundle.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr2 = appBundle.server.address();
    assert(addr2 && typeof addr2 === 'object');
    baseHttp = `http://127.0.0.1:${addr2.port}`;
    baseWs = `ws://127.0.0.1:${addr2.port}`;

    const reconnectedBob = await connectYClient(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(bobSession.memberToken)}`,
      { memberId: bobSession.memberId, name: 'Bob', color: '#34d399', role: 'editor' }
    );
    assert(
      reconnectedBob.doc.getMap<Y.Text>('files').get('src/app.js')?.toString().includes('from Alice'),
      'Persisted edit must survive disconnect and server restart'
    );
    assert(
      reconnectedBob.doc
        .getArray<any>('chat')
        .toArray()
        .some((m) => m.text === 'Hey Alice, helper.js is ready!'),
      'Persisted chat must survive disconnect and server restart'
    );
    console.log('[PASS] Persistence and reconnect recovery verified across server restart.');

    // 5. Test invite rotation & viewer write enforcement
    const rotateRes = await fetch(`${baseHttp}/api/rooms/${roomId}/rotate-invite`, {
      method: 'POST',
      headers: { 'x-member-token': aliceSession.memberToken },
    });
    assert.equal(rotateRes.status, 200);

    const staleJoinRes = await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteToken, displayName: 'Intruder' }),
    });
    assert.equal(staleJoinRes.status, 403, 'Old invite token must be rejected after rotation');

    const demoteRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/members/${bobSession.memberId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-member-token': aliceSession.memberToken,
        },
        body: JSON.stringify({ role: 'viewer' }),
      }
    );
    assert.equal(demoteRes.status, 200);

    reconnectedBob.doc.transact(() => {
      reconnectedBob.doc
        .getMap<Y.Text>('files')
        .get('src/app.js')!
        .insert(0, '// UNAUTHORIZED VIEWER WRITE\n');
    });
    await new Promise((r) => setTimeout(r, 150));
    const serverLoaded = appBundle.store.getOrLoadRoom(roomId)!;
    const serverContent = serverLoaded.doc.getMap<Y.Text>('files').get('src/app.js')!.toString();
    assert(
      !serverContent.includes('UNAUTHORIZED VIEWER WRITE'),
      'Server must reject Yjs updates from viewer role'
    );
    console.log('[PASS] Invite link rotation and server-side viewer write enforcement verified.');

    await reconnectedBob.close();
  } finally {
    appBundle.store.close();
    appBundle.server.closeAllConnections();
    await new Promise<void>((res) => appBundle.server.close(() => res()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
