import type {
  AgentConversation,
  AgentMessage,
  DocumentDraftProposal,
  ProjectDocument,
  WorkspaceFile,
} from '@studiomesh/shared';
import type { AiProvider } from '../aiClient.js';
import { selectRelevantFiles } from './codingAgent.js';

interface DocumentationModelOutput {
  explanation: string;
  title: string;
  kind: 'readme' | 'srs' | 'report' | 'notes';
  filePath: string;
  content: string;
  sourceFiles: string[];
}

const DOC_SCHEMA = {
  type: 'object',
  properties: {
    explanation: {
      type: 'string',
      description: 'Short summary of what was drafted or updated and which project files were used.',
    },
    title: { type: 'string' },
    kind: { type: 'string', enum: ['readme', 'srs', 'report', 'notes'] },
    filePath: { type: 'string', description: 'Recommended workspace markdown path, e.g. README.md or docs/SRS.md' },
    content: { type: 'string', description: 'Complete markdown document grounded in actual project code.' },
    sourceFiles: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['explanation', 'title', 'kind', 'filePath', 'content', 'sourceFiles'],
};

export async function runDocumentationAgentTurn(opts: {
  provider: AiProvider;
  projectName: string;
  projectDescription: string;
  files: Record<string, WorkspaceFile>;
  existingDocs: ProjectDocument[];
  conversation: AgentConversation;
  prompt: string;
  docKind?: 'readme' | 'srs' | 'report' | 'notes';
  apiKeyOverride?: string;
}): Promise<{ assistantMessage: AgentMessage }> {
  const { selected, allPaths } = selectRelevantFiles(opts.files, opts.prompt);

  const filesSection = selected
    .map(
      (f) =>
        `=== FILE: ${f.path} (${f.language}) ===\n${f.content}\n=== END FILE: ${f.path} ===`
    )
    .join('\n\n');

  const docsSummary = opts.existingDocs
    .map((d) => `- ${d.title} (${d.kind}, ${d.filePath}): ${d.content.slice(0, 600)}`)
    .join('\n');

  const systemInstruction = [
    'You are the StudioMesh Documentation Agent for a student engineering project.',
    'Draft or update clear, well-structured Markdown documentation (README, SRS, Project Report, or Notes) strictly grounded in the real workspace files and dependencies.',
    'Never invent endpoints, dependencies, modules, or features that do not exist in the provided codebase.',
  ].join(' ');

  const input = [
    `PROJECT NAME: ${opts.projectName}`,
    `DESCRIPTION: ${opts.projectDescription}`,
    opts.docKind ? `REQUESTED DOCUMENT KIND: ${opts.docKind}` : '',
    `WORKSPACE FILES (${allPaths.length}):\n${allPaths.join('\n') || '(empty)'}`,
    docsSummary ? `\nEXISTING DOCUMENTS:\n${docsSummary}` : '',
    `\nACTUAL PROJECT SOURCE FILES:\n${filesSection || '(no files)'}`,
    `\nUSER REQUEST:\n${opts.prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { data } = await opts.provider.generateStructuredJson<DocumentationModelOutput>({
    systemInstruction,
    input,
    schema: DOC_SCHEMA,
    apiKeyOverride: opts.apiKeyOverride,
  });

  const validPaths = new Set(allPaths);
  const sourceFiles = (data.sourceFiles ?? []).filter((p) => validPaths.has(p));
  const usedFiles = sourceFiles.length > 0 ? sourceFiles : selected.map((f) => f.path).slice(0, 5);

  const kind =
    data.kind === 'srs' || data.kind === 'report' || data.kind === 'notes'
      ? data.kind
      : 'readme';

  const defaultPathMap: Record<typeof kind, string> = {
    readme: 'README.md',
    srs: 'docs/SRS.md',
    report: 'docs/PROJECT_REPORT.md',
    notes: 'docs/NOTES.md',
  };

  const draft: DocumentDraftProposal = {
    id: `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: data.title?.trim() || `${kind.toUpperCase()} Document`,
    kind,
    filePath: data.filePath?.trim().replace(/^\/+/, '') || defaultPathMap[kind],
    content: data.content || '',
    sourceFiles: usedFiles,
    status: 'pending',
  };

  const assistantMessage: AgentMessage = {
    id: `docmsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content: data.explanation || `Drafted ${draft.title} for review.`,
    createdAt: new Date().toISOString(),
    filesUsed: usedFiles,
    documentDraft: draft,
    status: 'ok',
  };

  return { assistantMessage };
}
