import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../..');
const serverEntry = path.resolve(currentDir, 'index.js');

async function waitForServer(url: string, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

async function main() {
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-e2e-'));
  const port = 4399;

  const child = spawn(process.execPath, [serverEntry], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: tempDataDir,
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}`;

  try {
    await waitForServer(`${baseHttp}/api/health`);

    // 1. Verify SPA static serving & health/AI status endpoints
    const spaRes = await fetch(`${baseHttp}/`);
    assert.equal(spaRes.status, 200);
    const html = await spaRes.text();
    assert(html.includes('StudioMesh'), 'Built SPA index.html must load');

    const health = (await (await fetch(`${baseHttp}/api/health`)).json()) as any;
    assert.equal(health.ok, true);

    const aiStatus = (await (await fetch(`${baseHttp}/api/ai/status`)).json()) as any;
    assert.equal(typeof aiStatus.serverConfigured, 'boolean');
    assert.equal(typeof aiStatus.model, 'string');
    console.log('[PASS] Production server serves built SPA, /api/health, and /api/ai/status.');

    // 2. Create room, join remote-style teammate, sync Yjs edit, inspect architecture, export PPTX
    const created = (await (
      await fetch(`${baseHttp}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'E2E Production Room',
          description: 'Full stack check',
          template: 'react-web',
          displayName: 'Owner',
          files: {
            'index.html': {
              path: 'index.html',
              language: 'html',
              content: '<script type="module" src="src/app.js"></script>',
              updatedAt: new Date().toISOString(),
            },
            'src/app.js': {
              path: 'src/app.js',
              language: 'javascript',
              content: 'export const ready = true;\n',
              updatedAt: new Date().toISOString(),
            },
          },
          openTabs: ['src/app.js'],
          activeFile: 'src/app.js',
          documents: [],
          deck: {
            id: 'd-e2e',
            title: 'E2E Demo Deck',
            subtitle: 'Production verification',
            updatedAt: new Date().toISOString(),
            slides: [
              {
                id: 's1',
                title: 'Production E2E Slide',
                bullets: ['Served from single-origin Node process'],
              },
            ],
          },
        }),
      })
    ).json()) as any;

    const roomId: string = created.room.id;
    const ownerToken: string = created.session.memberToken;
    const inviteToken: string = created.room.access.inviteToken;

    const joined = (await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteToken, displayName: 'RemoteTeammate' }),
      })
    ).json()) as any;
    assert.equal(joined.session.role, 'editor');

    // Connect WS & sync Yjs
    const doc = new Y.Doc();
    const ws = new WebSocket(
      `${baseWs}/ws/rooms/${roomId}?token=${encodeURIComponent(joined.session.memberToken)}`
    );
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, 0);
        syncProtocol.writeSyncStep1(enc, doc);
        ws.send(encoding.toUint8Array(enc));
      });
      ws.on('message', (raw: Buffer) => {
        const dec = decoding.createDecoder(new Uint8Array(raw));
        if (decoding.readVarUint(dec) === 0) {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, 0);
          const syncType = syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
          if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
          if (syncType === syncProtocol.messageYjsSyncStep2) resolve();
        }
      });
      ws.on('error', reject);
    });

    assert.equal(
      doc.getMap<Y.Text>('files').get('src/app.js')?.toString(),
      'export const ready = true;\n'
    );
    ws.close();
    doc.destroy();

    const arch = (await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/architecture`, {
        headers: { 'x-member-token': ownerToken },
      })
    ).json()) as any;
    assert.equal(arch.metrics.internalEdgeCount, 1);

    const pptxRes = await fetch(`${baseHttp}/api/rooms/${roomId}/deck/export/pptx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': ownerToken },
      body: JSON.stringify({}),
    });
    assert.equal(pptxRes.status, 200);
    const pptxBuf = Buffer.from(await pptxRes.arrayBuffer());
    assert.equal(pptxBuf[0], 0x50);
    assert.equal(pptxBuf[1], 0x4b);

    console.log('[PASS] Production E2E flow (room create/join, WS Yjs sync, architecture, PPTX export) passed.');
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    if (stderr.trim()) {
      console.error('[E2E Server Stderr]', stderr);
    }
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
