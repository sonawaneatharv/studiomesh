import type {
  AgentCitation,
  AgentConversation,
  AgentMessage,
  ResearchAttachment,
  WorkspaceFile,
} from '@studiomesh/shared';
import type { AiProvider } from '../aiClient.js';

interface ResearchModelOutput {
  sourcedFacts: Array<{
    claim: string;
    sourceIndex: number;
  }>;
  citations: Array<{
    title: string;
    url: string;
    snippet?: string;
  }>;
  generatedExplanation: string;
}

const RESEARCH_SCHEMA = {
  type: 'object',
  properties: {
    sourcedFacts: {
      type: 'array',
      description: 'Factual statements backed directly by a specific citation or uploaded source.',
      items: {
        type: 'object',
        properties: {
          claim: { type: 'string' },
          sourceIndex: {
            type: 'integer',
            description: '0-based index into the citations array.',
          },
        },
        required: ['claim', 'sourceIndex'],
      },
    },
    citations: {
      type: 'array',
      description: 'Verifiable sources with URLs (or attached material references).',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          url: { type: 'string' },
          snippet: { type: 'string' },
        },
        required: ['title', 'url'],
      },
    },
    generatedExplanation: {
      type: 'string',
      description:
        'AI synthesis, design guidance, and recommendations clearly distinct from direct sourced facts.',
    },
  },
  required: ['sourcedFacts', 'citations', 'generatedExplanation'],
};

export async function runResearchAgentTurn(opts: {
  provider: AiProvider;
  projectName: string;
  files: Record<string, WorkspaceFile>;
  conversation: AgentConversation;
  prompt: string;
  attachments?: ResearchAttachment[];
  apiKeyOverride?: string;
}): Promise<{ assistantMessage: AgentMessage }> {
  const fileNames = Object.keys(opts.files)
    .filter((p) => !p.endsWith('/.gitkeep'))
    .sort()
    .slice(0, 40);

  const recentHistory = opts.conversation.messages
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.status !== 'error'))
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');

  const attachmentSection =
    opts.attachments && opts.attachments.length > 0
      ? opts.attachments
          .map(
            (a) =>
              `=== UPLOADED MATERIAL: ${a.name} ===\n${a.content.slice(0, 12000)}\n=== END ${a.name} ===`
          )
          .join('\n\n')
      : '';

  const systemInstruction = [
    'You are the StudioMesh Research Agent helping a student engineering team.',
    'Use Google Search grounding and any uploaded materials provided.',
    'Strictly separate verifiable sourced facts (in sourcedFacts + citations with real URLs or uploaded:// names) from your own synthesis/interpretation (in generatedExplanation).',
    'Never fabricate URLs. Only cite real URLs found in search results or uploaded materials.',
  ].join(' ');

  const input = [
    `PROJECT: ${opts.projectName}`,
    `PROJECT FILES: ${fileNames.join(', ') || '(none)'}`,
    attachmentSection ? `\n${attachmentSection}` : '',
    recentHistory ? `\nRECENT CONVERSATION:\n${recentHistory}` : '',
    `\nRESEARCH TOPIC / QUESTION:\n${opts.prompt}`,
  ]
    .filter(Boolean)
    .join('\n');

  const { data, citations: groundedCitations } =
    await opts.provider.generateStructuredJson<ResearchModelOutput>({
      systemInstruction,
      input,
      schema: RESEARCH_SCHEMA,
      apiKeyOverride: opts.apiKeyOverride,
      tools: [{ type: 'google_search' }],
    });

  const mergedCitations: AgentCitation[] = [];
  const seenUrls = new Set<string>();

  for (const c of [...(data.citations ?? []), ...(groundedCitations ?? [])]) {
    if (!c || typeof c.url !== 'string' || !c.url.trim()) continue;
    const cleanUrl = c.url.trim();
    if (!/^https?:\/\//i.test(cleanUrl) && !cleanUrl.startsWith('uploaded://')) {
      continue;
    }
    if (seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    mergedCitations.push({
      title: c.title?.trim() || cleanUrl,
      url: cleanUrl,
      snippet: c.snippet?.trim(),
    });
  }

  const sourcedFacts = Array.isArray(data.sourcedFacts)
    ? data.sourcedFacts.filter((f) => f && typeof f.claim === 'string' && f.claim.trim())
    : [];

  const assistantMessage: AgentMessage = {
    id: `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content: data.generatedExplanation || 'Research completed.',
    createdAt: new Date().toISOString(),
    citations: mergedCitations,
    research: {
      sourcedFacts,
      generatedExplanation: data.generatedExplanation || '',
    },
    status: 'ok',
  };

  return { assistantMessage };
}
