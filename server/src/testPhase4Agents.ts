import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AiProvider, StructuredModelRequest } from './aiClient.js';
import { createAppServer } from './index.js';

class Phase4MockAiProvider implements AiProvider {
  isServerConfigured(): boolean {
    return true;
  }
  getDefaultModel(): string {
    return 'gemini-4-hydrogen';
  }

  async generateStructuredJson<T>(req: StructuredModelRequest): Promise<{
    data: T;
    rawText: string;
    citations?: Array<{ title: string; url: string; snippet?: string }>;
  }> {
    if (req.tools?.some((t) => t.type === 'google_search')) {
      assert(
        req.input.includes('crdt-notes.md'),
        'Research agent must receive uploaded reference attachment'
      );
      const payload = {
        sourcedFacts: [
          {
            claim: 'Yjs implements sequence and map CRDTs for conflict-free collaborative editing.',
            sourceIndex: 0,
          },
          {
            claim: 'Local notes specify offline-first merge tolerance under 300ms.',
            sourceIndex: 1,
          },
        ],
        citations: [
          {
            title: 'Yjs Official Documentation',
            url: 'https://docs.yjs.dev/',
            snippet: 'Shared types and CRDT synchronization',
          },
          {
            title: 'Uploaded: crdt-notes.md',
            url: 'uploaded://crdt-notes.md',
          },
        ],
        generatedExplanation:
          'Synthesizing these sources, Yjs fits StudioMesh because its shared Y.Text binds directly to Monaco.',
      };
      return {
        data: payload as T,
        rawText: JSON.stringify(payload),
        citations: [
          { title: 'Yjs GitHub', url: 'https://github.com/yjs/yjs' },
        ],
      };
    }

    if (req.systemInstruction.includes('Documentation Agent')) {
      assert(req.input.includes('src/app.js'), 'Documentation agent must inspect project files');
      const payload = {
        explanation: 'Drafted SRS grounded in package.json and src/app.js.',
        title: 'CampusPulse Software Requirements Specification',
        kind: 'srs',
        filePath: 'docs/SRS.md',
        content:
          '# CampusPulse SRS\n\n## Architecture\n- Bootstrapped via `src/app.js`.\n- Packaged in `package.json`.',
        sourceFiles: ['src/app.js', 'package.json'],
      };
      return { data: payload as T, rawText: JSON.stringify(payload) };
    }

    assert(
      req.input.includes('CampusPulse SRS'),
      'Presentation agent must incorporate saved project docs alongside code'
    );
    const deckPayload = {
      explanation: 'Created a 2-slide presentation grounded in project code and SRS.',
      title: 'CampusPulse Architecture Deck',
      subtitle: 'Semester Team Demo',
      sourceFiles: ['src/app.js', 'package.json'],
      slides: [
        {
          title: 'CampusPulse Overview',
          subtitle: 'Collaborative Student Tracker',
          bullets: [
            'Built around src/app.js modular entry point',
            'Backed by SRS specifications in docs/SRS.md',
          ],
          speakerNotes: 'Introduce problem and core files.',
          codeHighlight: 'src/app.js',
        },
        {
          title: 'Tech Stack & Roadmap',
          bullets: ['JavaScript ES Modules', 'Exported to PPTX and PDF'],
        },
      ],
    };
    return { data: deckPayload as T, rawText: JSON.stringify(deckPayload) };
  }
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiomesh-p4-'));
  const bundle = createAppServer(tempDir, new Phase4MockAiProvider());
  await new Promise<void>((res) => bundle.server.listen(0, '127.0.0.1', () => res()));
  const addr = bundle.server.address();
  assert(addr && typeof addr === 'object');
  const baseHttp = `http://127.0.0.1:${addr.port}`;

  try {
    // Create room
    const createRes = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'CampusPulse',
        description: 'Student tracker',
        template: 'react-web',
        displayName: 'Lead',
        files: {
          'package.json': {
            path: 'package.json',
            language: 'json',
            content: '{"name":"campuspulse","version":"1.0.0"}',
            updatedAt: new Date().toISOString(),
          },
          'src/app.js': {
            path: 'src/app.js',
            language: 'javascript',
            content: 'export function start() { return "ok"; }\n',
            updatedAt: new Date().toISOString(),
          },
        },
        openTabs: ['src/app.js'],
        activeFile: 'src/app.js',
        documents: [],
        deck: { id: 'd1', title: 'Initial', subtitle: '', updatedAt: '', slides: [] },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as any;
    const roomId: string = created.room.id;
    const token: string = created.session.memberToken;

    // 1. Research agent with citation separation & uploaded attachment
    const resRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/research/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': token },
      body: JSON.stringify({
        prompt: 'Compare CRDT sync with uploaded notes',
        attachments: [{ name: 'crdt-notes.md', content: 'Merge tolerance under 300ms.' }],
      }),
    });
    assert.equal(resRes.status, 200);
    const resJson = (await resRes.json()) as any;
    assert.equal(resJson.assistantMessage.research.sourcedFacts.length, 2);
    assert(resJson.assistantMessage.citations.length >= 2);
    assert(resJson.assistantMessage.research.generatedExplanation.includes('Synthesizing'));
    console.log('[PASS] Research Agent returned separated sourcedFacts, citations, and generatedExplanation.');

    // 2. Documentation agent draft -> review & save to docs + workspace files
    const docRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/documentation/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': token },
      body: JSON.stringify({ prompt: 'Generate SRS document', docKind: 'srs' }),
    });
    assert.equal(docRes.status, 200);
    const docJson = (await docRes.json()) as any;
    assert.equal(docJson.assistantMessage.documentDraft.status, 'pending');
    assert.deepEqual(docJson.assistantMessage.documentDraft.sourceFiles, ['src/app.js', 'package.json']);

    const saveDocRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/documentation/save`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': token },
        body: JSON.stringify({
          conversationId: docJson.conversation.id,
          messageId: docJson.assistantMessage.id,
          writeToWorkspace: true,
        }),
      }
    );
    assert.equal(saveDocRes.status, 200);
    const savedDocJson = (await saveDocRes.json()) as any;
    assert.equal(savedDocJson.savedDoc.filePath, 'docs/SRS.md');

    const roomAfterDoc = await (
      await fetch(`${baseHttp}/api/rooms/${roomId}`, {
        headers: { 'x-member-token': token },
      })
    ).json() as any;
    assert(roomAfterDoc.room.files['docs/SRS.md']?.content.includes('src/app.js'));
    console.log('[PASS] Documentation Agent drafted SRS from real code and saved to Docs & Y.Doc files.');

    // 3. Presentation agent draft -> apply -> export valid .pptx binary
    const deckRes = await fetch(`${baseHttp}/api/rooms/${roomId}/agents/presentation/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': token },
      body: JSON.stringify({ prompt: 'Create project demo presentation' }),
    });
    assert.equal(deckRes.status, 200);
    const deckJson = (await deckRes.json()) as any;
    assert.equal(deckJson.assistantMessage.deckDraft.slides.length, 2);

    const applyRes = await fetch(
      `${baseHttp}/api/rooms/${roomId}/agents/presentation/apply`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-member-token': token },
        body: JSON.stringify({
          conversationId: deckJson.conversation.id,
          messageId: deckJson.assistantMessage.id,
        }),
      }
    );
    assert.equal(applyRes.status, 200);

    const pptxRes = await fetch(`${baseHttp}/api/rooms/${roomId}/deck/export/pptx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-member-token': token },
      body: JSON.stringify({}),
    });
    assert.equal(pptxRes.status, 200);
    assert(
      pptxRes.headers
        .get('content-type')
        ?.includes('application/vnd.openxmlformats-officedocument.presentationml.presentation')
    );
    const pptxBuf = Buffer.from(await pptxRes.arrayBuffer());
    assert(pptxBuf.length > 5000, 'PPTX buffer must be non-empty');
    assert.equal(pptxBuf[0], 0x50, 'PPTX ZIP magic byte P');
    assert.equal(pptxBuf[1], 0x4b, 'PPTX ZIP magic byte K');
    console.log(`[PASS] Presentation Agent applied deck and exported valid .pptx (${pptxBuf.length} bytes).`);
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
