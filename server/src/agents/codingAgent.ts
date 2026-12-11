import type {
  AgentConversation,
  AgentMessage,
  FileEditProposal,
  WorkspaceFile,
} from '@studiomesh/shared';
import type { AiProvider } from '../aiClient.js';

interface CodingModelOutput {
  explanation: string;
  filesUsed: string[];
  proposals: Array<{
    path: string;
    action: 'create' | 'update' | 'delete';
    summary: string;
    proposedContent?: string;
  }>;
}

const CODING_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    explanation: {
      type: 'string',
      description: 'Clear explanation, debugging help, or answer grounded in the workspace files.',
    },
    filesUsed: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact file paths from the workspace that were used to answer.',
    },
    proposals: {
      type: 'array',
      description:
        'Optional file edit proposals when the user asks to write, fix, refactor, or create code. Leave empty for pure questions.',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          action: { type: 'string', enum: ['create', 'update', 'delete'] },
          summary: { type: 'string' },
          proposedContent: {
            type: 'string',
            description: 'Complete new file contents for create or update actions.',
          },
        },
        required: ['path', 'action', 'summary'],
      },
    },
  },
  required: ['explanation', 'filesUsed', 'proposals'],
};

const MAX_CONTEXT_CHARS = 42000;

export function selectRelevantFiles(
  files: Record<string, WorkspaceFile>,
  prompt: string,
  activeFile?: string | null
): { selected: WorkspaceFile[]; allPaths: string[] } {
  const allPaths = Object.keys(files)
    .filter((p) => !p.endsWith('/.gitkeep'))
    .sort();
  const promptLower = prompt.toLowerCase();

  const scored = allPaths.map((filePath) => {
    let score = 0;
    const base = filePath.split('/').pop()?.toLowerCase() ?? '';
    if (activeFile && filePath === activeFile) score += 100;
    if (promptLower.includes(filePath.toLowerCase()) || (base && promptLower.includes(base))) {
      score += 80;
    }
    if (filePath === 'package.json' || filePath === 'README.md' || filePath === 'index.html') {
      score += 40;
    }
    if (filePath.startsWith('src/')) score += 20;
    return { file: files[filePath], score };
  });

  scored.sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));

  const selected: WorkspaceFile[] = [];
  let totalChars = 0;
  for (const item of scored) {
    const len = item.file.content.length;
    if (totalChars + len > MAX_CONTEXT_CHARS && selected.length > 0) {
      continue;
    }
    selected.push(item.file);
    totalChars += len;
  }

  return { selected, allPaths };
}

export async function runCodingAgentTurn(opts: {
  provider: AiProvider;
  files: Record<string, WorkspaceFile>;
  conversation: AgentConversation;
  prompt: string;
  activeFile?: string | null;
  apiKeyOverride?: string;
}): Promise<{
  assistantMessage: AgentMessage;
  filesProvidedToModel: string[];
}> {
  const { selected, allPaths } = selectRelevantFiles(
    opts.files,
    opts.prompt,
    opts.activeFile
  );

  const recentHistory = opts.conversation.messages
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.status !== 'error'))
    .slice(-8)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');

  const filesSection = selected
    .map(
      (f) =>
        `=== FILE: ${f.path} (${f.language}) ===\n${f.content}\n=== END FILE: ${f.path} ===`
    )
    .join('\n\n');

  const hasIndexHtml = allPaths.includes('index.html');
  const pkgJsonRaw = opts.files['package.json']?.content ?? '';
  let hasFrameworkDeps = false;
  try {
    const parsedPkg = JSON.parse(pkgJsonRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const depNames = [
      ...Object.keys(parsedPkg.dependencies ?? {}),
      ...Object.keys(parsedPkg.devDependencies ?? {}),
    ].join(' ');
    hasFrameworkDeps = /\b(react|react-dom|vue|svelte|next|nuxt|angular|@angular\/core)\b/i.test(
      depNames
    );
  } catch {
    hasFrameworkDeps = false;
  }

  const runtimeGuidance =
    hasIndexHtml && !hasFrameworkDeps
      ? [
          'IMPORTANT RUNTIME RULE: This workspace runs directly inside a zero-build in-browser HTML/CSS/ES-Module preview rooted at index.html.',
          'Do NOT write JSX/TSX or import unbundled npm packages like react, vue, or lucide-react.',
          'Use clean standard HTML5, CSS3, and vanilla browser ES Modules (.js with relative imports like ./components/loginView.js).',
          'Whenever adding a new page or UI feature (e.g. a login page, signup page, dashboard, or modal), ALWAYS wire it visibly into index.html AND src/app.js (or add a visible navigation toggle/form/view in index.html + src/app.js) AND include those updated files inside proposals so opening the Preview tab immediately renders and lets the user interact with the feature.',
        ].join(' ')
      : 'Match the existing language, framework, and module conventions in the workspace.';

  const systemInstruction = [
    'You are the StudioMesh Coding Agent — an expert agentic pair-programmer inside a collaborative browser IDE.',
    'Always inspect and ground your changes in the provided project files and paths.',
    runtimeGuidance,
    'When proposing code edits (create/update/delete), ALWAYS provide the COMPLETE, working file contents in proposedContent (never use "// ... existing code" or truncated placeholders).',
    'NEVER claim in explanation that you updated or wired a file unless that exact file path is present in your proposals array with its complete updated content.',
    'If the user asks to build or change a feature, propose ALL coordinated file updates needed (HTML, CSS, entry JS, and new components) so the feature works end-to-end immediately after approval.',
    'If the user only asks a question or wants an explanation, return an empty proposals array.',
  ].join(' ');

  const input = [
    `WORKSPACE FILE TREE (${allPaths.length} files):`,
    allPaths.join('\n') || '(empty workspace)',
    '',
    `ACTIVE EDITOR FILE: ${opts.activeFile || '(none)'}`,
    '',
    recentHistory ? `RECENT CONVERSATION:\n${recentHistory}\n` : '',
    `RELEVANT PROJECT FILES:\n${filesSection || '(no files)'}`,
    '',
    `USER REQUEST:\n${opts.prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  const { data } = await opts.provider.generateStructuredJson<CodingModelOutput>({
    systemInstruction,
    input,
    schema: CODING_RESPONSE_SCHEMA,
    apiKeyOverride: opts.apiKeyOverride,
  });

  const validFilesSet = new Set(allPaths);
  const modelFilesUsed = Array.isArray(data.filesUsed)
    ? data.filesUsed.filter((p) => validFilesSet.has(p))
    : [];
  const filesProvidedToModel = selected.map((f) => f.path);
  const filesUsed =
    modelFilesUsed.length > 0 ? modelFilesUsed : filesProvidedToModel.slice(0, 4);

  const proposals: FileEditProposal[] = Array.isArray(data.proposals)
    ? data.proposals
        .filter((p) => p && typeof p.path === 'string' && p.path.trim())
        .map((p) => ({
          path: p.path.trim().replace(/^\/+/, ''),
          action: p.action === 'create' || p.action === 'delete' ? p.action : 'update',
          summary: p.summary || 'Proposed change',
          proposedContent: p.proposedContent,
          status: 'pending' as const,
        }))
    : [];

  const assistantMessage: AgentMessage = {
    id: `ast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content: data.explanation || 'Completed analysis.',
    createdAt: new Date().toISOString(),
    filesUsed,
    proposals,
    status: 'ok',
  };

  return { assistantMessage, filesProvidedToModel };
}
