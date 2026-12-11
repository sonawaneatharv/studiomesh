import {
  analyzeWorkspaceArchitecture,
  type AgentConversation,
  type AgentMessage,
  type WorkspaceFile,
} from '@studiomesh/shared';
import type { AiProvider } from '../aiClient.js';
import { selectRelevantFiles } from './codingAgent.js';

interface ArchitectModelOutput {
  explanation: string;
  filesUsed: string[];
}

const ARCHITECT_SCHEMA = {
  type: 'object',
  properties: {
    explanation: {
      type: 'string',
      description:
        'Architecture explanation, module dependency analysis, and recommendations grounded in the static analysis graph.',
    },
    filesUsed: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['explanation', 'filesUsed'],
};

export async function runArchitectAgentTurn(opts: {
  provider: AiProvider;
  projectName: string;
  files: Record<string, WorkspaceFile>;
  conversation: AgentConversation;
  prompt: string;
  activeFile?: string | null;
  apiKeyOverride?: string;
}): Promise<{ assistantMessage: AgentMessage }> {
  const graph = analyzeWorkspaceArchitecture(opts.files);
  const { selected, allPaths } = selectRelevantFiles(
    opts.files,
    opts.prompt,
    opts.activeFile
  );

  const recentHistory = opts.conversation.messages
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.status !== 'error'))
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');

  const nodeSummary = graph.nodes
    .map(
      (n) =>
        `- ${n.path} [layer=${n.layer}, kind=${n.kind}, exports=${n.exports.join(',') || 'none'}]`
    )
    .join('\n');

  const edgeSummary = graph.edges
    .map((e) => `- ${e.from} --(${e.kind}: ${e.rawSpecifier})--> ${e.to}`)
    .join('\n');

  const filesPreview = selected
    .slice(0, 8)
    .map((f) => `=== ${f.path} ===\n${f.content.slice(0, 2200)}`)
    .join('\n\n');

  const systemInstruction = [
    'You are the StudioMesh Architect Agent supporting a live static-analysis architecture diagram.',
    'Explain system architecture, data flow, layering, coupling, and potential structural improvements strictly using the deterministic static dependency graph and source files provided.',
    'Never invent imports or files not present in the static analysis output.',
  ].join(' ');

  const input = [
    `PROJECT: ${opts.projectName}`,
    `STATIC GRAPH METRICS: files=${graph.metrics.fileCount}, internalEdges=${graph.metrics.internalEdgeCount}, externalEdges=${graph.metrics.externalEdgeCount}, entryPoints=[${graph.metrics.entryPoints.join(', ')}], orphanFiles=[${graph.metrics.orphanFiles.join(', ')}], circularPairs=${JSON.stringify(graph.metrics.circularPairs)}`,
    `\nNODES:\n${nodeSummary || '(none)'}`,
    `\nSTATIC IMPORT EDGES:\n${edgeSummary || '(no edges detected)'}`,
    recentHistory ? `\nRECENT CONVERSATION:\n${recentHistory}` : '',
    filesPreview ? `\nSOURCE EXCERPTS:\n${filesPreview}` : '',
    `\nUSER QUESTION:\n${opts.prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  const { data } = await opts.provider.generateStructuredJson<ArchitectModelOutput>({
    systemInstruction,
    input,
    schema: ARCHITECT_SCHEMA,
    apiKeyOverride: opts.apiKeyOverride,
  });

  const validPaths = new Set(allPaths);
  const filesUsed = (data.filesUsed ?? []).filter((p) => validPaths.has(p));

  const assistantMessage: AgentMessage = {
    id: `arch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content: data.explanation || 'Architecture analysis complete.',
    createdAt: new Date().toISOString(),
    filesUsed: filesUsed.length > 0 ? filesUsed : selected.slice(0, 4).map((f) => f.path),
    status: 'ok',
  };

  return { assistantMessage };
}
