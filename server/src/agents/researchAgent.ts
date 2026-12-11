import type {
  AgentCitation,
  AgentConversation,
  AgentMessage,
  ResearchAttachment,
  WorkspaceFile,
} from '@studiomesh/shared';
import { AiGatewayError, type AiProvider } from '../aiClient.js';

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

async function fetchVerifiedWebSources(
  query: string
): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const cleanQuery = query
    .replace(/\b(give me|list of|top \d+|please|find the|can you)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140) || query.slice(0, 140);

  const results: Array<{ title: string; url: string; snippet: string }> = [];
  const wantsRepo = /\b(github|repo|repos|repository|repositories|library|libraries|package|packages|framework|open[- ]source|code|example|template|game)\b/i.test(
    query
  );
  const wantsPaper = /\b(paper|papers|research|ieee|arxiv|journal|study|citation|citations|survey|academic)\b/i.test(
    query
  );

  const tasks: Promise<void>[] = [];

  if (wantsRepo || !wantsPaper) {
    tasks.push(
      (async () => {
        try {
          const res = await fetch(
            `https://api.github.com/search/repositories?q=${encodeURIComponent(cleanQuery)}&sort=stars&order=desc&per_page=5`,
            {
              headers: {
                Accept: 'application/vnd.github+json',
                'User-Agent': 'StudioMesh-Research-Agent',
              },
              signal: AbortSignal.timeout(4500),
            }
          );
          if (!res.ok) return;
          const json = (await res.json()) as {
            items?: Array<{
              full_name?: string;
              html_url?: string;
              description?: string;
              stargazers_count?: number;
              language?: string;
            }>;
          };
          for (const item of json.items ?? []) {
            if (!item.html_url || !item.full_name) continue;
            const stars = typeof item.stargazers_count === 'number' ? `${item.stargazers_count} stars` : '';
            const lang = item.language ? `[${item.language}] ` : '';
            results.push({
              title: `${item.full_name}${stars ? ` (${stars})` : ''}`,
              url: item.html_url,
              snippet: `${lang}${item.description || 'GitHub repository matching query.'}`.trim(),
            });
          }
        } catch {
          // Ignore transient lookup error
        }
      })()
    );
  }

  if (wantsPaper || !wantsRepo) {
    tasks.push(
      (async () => {
        try {
          const res = await fetch(
            `https://api.openalex.org/works?search=${encodeURIComponent(cleanQuery)}&per-page=4`,
            {
              headers: { 'User-Agent': 'StudioMesh-Research-Agent' },
              signal: AbortSignal.timeout(4500),
            }
          );
          if (!res.ok) return;
          const json = (await res.json()) as {
            results?: Array<{
              title?: string;
              doi?: string;
              id?: string;
              publication_year?: number;
            }>;
          };
          for (const work of json.results ?? []) {
            const url = work.doi || work.id;
            if (!url || !work.title) continue;
            results.push({
              title: `${work.title}${work.publication_year ? ` (${work.publication_year})` : ''}`,
              url,
              snippet: `Scholarly publication indexed in OpenAlex (${work.publication_year ?? 'n.d.'}).`,
            });
          }
        } catch {
          // Ignore transient lookup error
        }
      })()
    );
  }

  tasks.push(
    (async () => {
      try {
        const res = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&format=json&srlimit=3`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          query?: { search?: Array<{ title?: string; snippet?: string }> };
        };
        for (const hit of json.query?.search ?? []) {
          if (!hit.title) continue;
          const cleanSnippet = (hit.snippet || '').replace(/<[^>]+>/g, '');
          results.push({
            title: `${hit.title} — Wikipedia`,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`,
            snippet: cleanSnippet,
          });
        }
      } catch {
        // Ignore transient lookup error
      }
    })()
  );

  await Promise.all(tasks);
  return results;
}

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

  let data: ResearchModelOutput;
  let groundedCitations: Array<{ title: string; url: string; snippet?: string }> | undefined;

  try {
    const primaryResult = await opts.provider.generateStructuredJson<ResearchModelOutput>({
      systemInstruction,
      input,
      schema: RESEARCH_SCHEMA,
      apiKeyOverride: opts.apiKeyOverride,
      tools: [{ type: 'google_search' }],
      maxModelAttempts: 1,
    });
    data = primaryResult.data;
    groundedCitations = primaryResult.citations;
  } catch (err) {
    const shouldFallback =
      err instanceof AiGatewayError &&
      (err.code === 'RATE_LIMITED' || err.code === 'PROVIDER_ERROR');
    if (!shouldFallback) {
      throw err;
    }

    const verifiedSources = await fetchVerifiedWebSources(opts.prompt);
    if (verifiedSources.length === 0 && (!opts.attachments || opts.attachments.length === 0)) {
      throw err;
    }

    const fallbackSourcesBlock = verifiedSources
      .map(
        (s, idx) =>
          `[${idx}] ${s.title}\nURL: ${s.url}\nSnippet: ${s.snippet}`
      )
      .join('\n\n');

    const fallbackInput = [
      input,
      fallbackSourcesBlock
        ? `\nVERIFIED LIVE SEARCH RESULTS (use ONLY these real URLs in citations and sourcedFacts):\n${fallbackSourcesBlock}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const fallbackResult = await opts.provider.generateStructuredJson<ResearchModelOutput>({
        systemInstruction: [
          'You are the StudioMesh Research Agent helping a student engineering team.',
          'Synthesize findings strictly from the VERIFIED LIVE SEARCH RESULTS and any UPLOADED MATERIAL provided.',
          'Every URL in citations and every claim in sourcedFacts MUST come directly from the provided sources (never invent or guess URLs).',
          'Put your synthesis, comparisons, and recommendations in generatedExplanation.',
        ].join(' '),
        input: fallbackInput,
        schema: RESEARCH_SCHEMA,
        apiKeyOverride: opts.apiKeyOverride,
      });

      data = fallbackResult.data;
      groundedCitations = [...verifiedSources, ...(fallbackResult.citations ?? [])];
    } catch (fallbackErr) {
      if (
        fallbackErr instanceof AiGatewayError &&
        fallbackErr.code === 'RATE_LIMITED' &&
        verifiedSources.length > 0
      ) {
        data = {
          sourcedFacts: verifiedSources.map((s, idx) => ({
            claim: `${s.title}: ${s.snippet}`,
            sourceIndex: idx,
          })),
          citations: verifiedSources,
          generatedExplanation:
            'Live verifiable sources were retrieved directly from public search APIs, while Gemini AI synthesis hit a temporary rate limit. Wait ~60 seconds (or add a session BYOK key) and resend if you want an AI comparison summary.',
        };
        groundedCitations = verifiedSources;
      } else {
        throw fallbackErr;
      }
    }
  }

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
