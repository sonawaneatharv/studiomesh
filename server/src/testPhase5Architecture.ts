import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { analyzeWorkspaceArchitecture } from '@studiomesh/shared';
import type { AiProvider, StructuredModelRequest } from './aiClient.js';
import { createAppServer } from './index.js';

class Phase5MockAiProvider implements AiProvider {
  isServerConfigured(): boolean {
    return true;
  }
  getDefaultModel(): string {
    return 'gemini-4-hydrogen';
  }
  async generateStructuredJson<T>(req: StructuredModelRequest): Promise<{
    data: T;
    rawText: string;
  }> {
    assert(req.input.includes('STATIC IMPORT EDGES:'), 'Architect agent must receive static graph');
    assert(req.input.includes('src/utils/format.ts'), 'Architect agent must see updated project files');
    const payload = {
      explanation:
        'src/app.js serves as the entry point importing src/data/sessions.js and src/utils/format.ts.',
      filesUsed: ['src/app.js', 'src/utils/format.ts'],
    };
    return { data: payload as T, rawText: JSON.stringify(payload) };
  }
}

async function main() {
  // 1. Unit check: Python + TS/JS + HTML deterministic static analyzer
  const sampleGraph = analyzeWorkspaceArchitecture({
    'index.html': {
      path: 'index.html',
      language: 'html',
      content: '<link rel="stylesheet" href="src/styles.css"><script type="module" src="src/app.js"></script>',
      updatedAt: '',
    },
    'src/styles.css': {
      path: 'src/styles.css',
      language: 'css',
      content: 'body { margin: 0; }',
      updatedAt: '',
    },
    'src/data/sessions.js': {
      path: 'src/data/sessions.js',
      language: 'javascript',
      content: 'export const sessions = [];',
      updatedAt: '',
    },
    'src/app.js': {
      path: 'src/app.js',
      language: 'javascript',
      content: "import { sessions } from './data/sessions.js';\nimport express from 'express';\nexport function boot() { return sessions; }",
      updatedAt: '',
    },
  });

  assert.equal(sampleGraph.metrics.fileCount, 4);
  assert.equal(sampleGraph.metrics.internalEdgeCount, 3);
  assert.equal(sampleGraph.metrics.externalEdgeCount, 1);
  assert(sampleGraph.edges.some((e) => e.from === 'index.html' && e.to === 'src/app.js'));
  assert(sampleGraph.edges.some((e) => e.from === 'index.html' && e.to === 'src/styles.css'));
  assert(sampleGraph.edges.some((e) => e.from === 'src/app.js' && e.to === 'src/data/sessions.js'));
  assert(sampleGraph.edges.some((e) => e.from === 'src/app.js' && e.to === 'pkg:express'));
  assert(sampleGraph.nodes.find((n) => n.id === 'src/app.js')?.exports.includes('boot'));
  console.log('[PASS] Deterministic static analyzer resolved HTML assets, ES imports, exports, and npm packages.');

  // 2. Server live-update test via Y.Doc mutation + /architecture + Architect Agent
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-p5-'));
  const bundle = createAppServer(tempDir, new Phase5MockAiProvider());
  await new Promise<void>((res) => bundle.server.listen(0, '127.0.0.1', () => res()));
  const addr = bundle.server.address();
  assert(addr && typeof addr === 'object');
  const baseHttp = `http://127.0.0.1:${addr.port}`;

  try {
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Arch Test Room',
        description: 'Phase 5 test',
        template: 'react-web',
        displayName: 'Lead',
        files: {
          'src/app.js': {
            path: 'src/app.js',
            language: 'javascript',
            content: 'export function main() {}\n',
            updatedAt: new Date().toISOString(),
          },
        },
        openTabs: ['src/app.js'],
        activeFile: 'src/app.js',
        documents: [],
        deck: { id: 'd1', title: 'Deck', subtitle: '', updatedAt: '', slides: [] },
      }),
    });
    const created = (await createRes.json()) as any;
    const roomId: string = created.room.id;
    const token: string = created.session.memberToken;

    const initialArch = await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/architecture`, {
        headers: { 'x-member-token': token },
      })
    ).json() as any;
    assert.equal(initialArch.metrics.fileCount, 1);
    assert.equal(initialArch.metrics.internalEdgeCount, 0);

    // Mutate project files in Y.Doc (add src/utils/format.ts and import it from src/app.js)
    const loaded = bundle.store.getOrLoadRoom(roomId)!;
    loaded.doc.transact(() => {
      loaded.doc.getMap<Y.Text>('files').set('src/utils/format.ts', new Y.Text('export const fmt = (s: string) => s;\n'));
      loaded.doc.getMap('fileMeta').set('src/utils/format.ts', {
        language: 'typescript',
        updatedAt: new Date().toISOString(),
      });
      const appText = loaded.doc.getMap<Y.Text>('files').get('src/app.js')!;
      appText.insert(0, "import { fmt } from './utils/format.js';\n");
    });

    const updatedArch = await (
      await fetch(`${baseHttp}/api/rooms/${roomId}/architecture`, {
        headers: { 'x-member-token': token },
      })
    ).json() as any;
    assert.equal(updatedArch.metrics.fileCount, 2);
    assert.equal(updatedArch.metrics.internalEdgeCount, 1);
    assert(
      updatedArch.edges.some(
        (e: any) => e.from === 'src/app.js' && e.to === 'src/utils/format.ts'
      ),
      'Diagram must reflect newly added file and resolved import'
    );
    console.log('[PASS] Architecture diagram updated accurately after adding file and import.');

    // 3. Architect Agent grounded in live static graph
    const archChatRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/architect/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': token },
      body: JSON.stringify({
        prompt: 'Explain how src/app.js connects to other modules.',
        activeFile: 'src/app.js',
      }),
    });
    assert.equal(archChatRes.status, 200);
    const archChat = (await archChatRes.json()) as any;
    assert.deepEqual(archChat.assistantMessage.filesUsed, [
      'src/app.js',
      'src/utils/format.ts',
    ]);
    console.log('[PASS] Architect Agent responded using live static graph and source files.');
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
