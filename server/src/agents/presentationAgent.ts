import type {
  AgentConversation,
  AgentMessage,
  DeckDraftProposal,
  PresentationSlide,
  ProjectDocument,
  WorkspaceFile,
} from '@studiomesh/shared';
import type { AiProvider } from '../aiClient.js';
import { selectRelevantFiles } from './codingAgent.js';

interface PresentationModelOutput {
  explanation: string;
  title: string;
  subtitle: string;
  sourceFiles: string[];
  slides: Array<{
    title: string;
    subtitle?: string;
    bullets: string[];
    speakerNotes?: string;
    codeHighlight?: string;
  }>;
}

const DECK_SCHEMA = {
  type: 'object',
  properties: {
    explanation: { type: 'string' },
    title: { type: 'string' },
    subtitle: { type: 'string' },
    sourceFiles: { type: 'array', items: { type: 'string' } },
    slides: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          subtitle: { type: 'string' },
          bullets: { type: 'array', items: { type: 'string' } },
          speakerNotes: { type: 'string' },
          codeHighlight: { type: 'string' },
        },
        required: ['title', 'bullets'],
      },
    },
  },
  required: ['explanation', 'title', 'subtitle', 'sourceFiles', 'slides'],
};

export async function runPresentationAgentTurn(opts: {
  provider: AiProvider;
  projectName: string;
  projectDescription: string;
  files: Record<string, WorkspaceFile>;
  documents: ProjectDocument[];
  conversation: AgentConversation;
  prompt: string;
  apiKeyOverride?: string;
}): Promise<{ assistantMessage: AgentMessage }> {
  const { selected, allPaths } = selectRelevantFiles(opts.files, opts.prompt);

  const filesSection = selected
    .map(
      (f) =>
        `=== FILE: ${f.path} (${f.language}) ===\n${f.content}\n=== END FILE: ${f.path} ===`
    )
    .join('\n\n');

  const docsSection = opts.documents
    .map((d) => `=== DOC: ${d.title} (${d.kind}) ===\n${d.content.slice(0, 2500)}`)
    .join('\n\n');

  const systemInstruction = [
    'You are the StudioMesh Presentation Agent for a student project team.',
    'Create a concise, structured, presentation-ready slide deck strictly grounded in the real project files, features, architecture, and documents.',
    'Keep each slide scannable (3-5 crisp bullets) with optional speaker notes and codeHighlight file path.',
  ].join(' ');

  const input = [
    `PROJECT NAME: ${opts.projectName}`,
    `DESCRIPTION: ${opts.projectDescription}`,
    `FILES (${allPaths.length}): ${allPaths.join(', ') || '(none)'}`,
    docsSection ? `\nPROJECT DOCUMENTS:\n${docsSection}` : '',
    `\nPROJECT SOURCE FILES:\n${filesSection || '(no files)'}`,
    `\nUSER REQUEST:\n${opts.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data } = await opts.provider.generateStructuredJson<PresentationModelOutput>({
    systemInstruction,
    input,
    schema: DECK_SCHEMA,
    apiKeyOverride: opts.apiKeyOverride,
  });

  const validPaths = new Set(allPaths);
  const sourceFiles = (data.sourceFiles ?? []).filter((p) => validPaths.has(p));
  const usedFiles = sourceFiles.length > 0 ? sourceFiles : selected.map((f) => f.path).slice(0, 5);

  const slides: PresentationSlide[] = (data.slides ?? []).map((s, idx) => ({
    id: `slide_${Date.now().toString(36)}_${idx}`,
    title: s.title || `Slide ${idx + 1}`,
    subtitle: s.subtitle,
    bullets: Array.isArray(s.bullets) ? s.bullets.filter(Boolean) : [],
    speakerNotes: s.speakerNotes,
    codeHighlight: s.codeHighlight,
  }));

  const deckDraft: DeckDraftProposal = {
    id: `deck_${Date.now().toString(36)}`,
    title: data.title || opts.projectName,
    subtitle: data.subtitle || opts.projectDescription,
    slides,
    sourceFiles: usedFiles,
    status: 'pending',
  };

  const assistantMessage: AgentMessage = {
    id: `deckmsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content:
      data.explanation ||
      `Generated ${slides.length} slides grounded in your project codebase.`,
    createdAt: new Date().toISOString(),
    filesUsed: usedFiles,
    deckDraft,
    status: 'ok',
  };

  return { assistantMessage };
}
