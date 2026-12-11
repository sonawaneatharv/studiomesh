import { GoogleGenAI } from '@google/genai';

export class AiGatewayError extends Error {
  constructor(
    public readonly code:
      | 'MISSING_API_KEY'
      | 'INVALID_API_KEY'
      | 'RATE_LIMITED'
      | 'PROVIDER_ERROR',
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'AiGatewayError';
  }
}

export interface StructuredModelRequest {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
  apiKeyOverride?: string;
  model?: string;
  tools?: Array<{ type: 'google_search' }>;
}

export interface AiProvider {
  isServerConfigured: () => boolean;
  getDefaultModel: () => string;
  generateStructuredJson: <T>(req: StructuredModelRequest) => Promise<{
    data: T;
    rawText: string;
    citations?: Array<{ title: string; url: string; snippet?: string }>;
  }>;
}

export function getServerApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  return key && key.trim() ? key.trim() : undefined;
}

export function getDefaultModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
}

function extractTextFromInteraction(interaction: unknown): string {
  const anyInt = interaction as {
    output_text?: string | null;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof anyInt?.output_text === 'string' && anyInt.output_text.trim()) {
    return anyInt.output_text;
  }
  if (Array.isArray(anyInt?.outputs)) {
    const parts = anyInt.outputs
      .filter((o) => o?.type === 'text' && typeof o.text === 'string')
      .map((o) => o.text as string);
    if (parts.length > 0) return parts.join('\n');
  }
  return '';
}

function extractCitationsFromInteraction(
  interaction: unknown
): Array<{ title: string; url: string; snippet?: string }> {
  const anyInt = interaction as {
    outputs?: Array<{
      type?: string;
      annotations?: Array<{
        url?: string;
        title?: string;
        source?: string;
        uri?: string;
      }>;
    }>;
  };
  const citations: Array<{ title: string; url: string; snippet?: string }> = [];
  const seen = new Set<string>();
  if (Array.isArray(anyInt?.outputs)) {
    for (const out of anyInt.outputs) {
      if (!Array.isArray(out?.annotations)) continue;
      for (const ann of out.annotations) {
        const url = ann?.url || ann?.uri;
        if (typeof url === 'string' && /^https?:\/\//i.test(url) && !seen.has(url)) {
          seen.add(url);
          citations.push({
            title: ann?.title || ann?.source || url,
            url,
          });
        }
      }
    }
  }
  return citations;
}

function classifyProviderError(err: unknown): AiGatewayError {
  if (err instanceof AiGatewayError) return err;
  const anyErr = err as { status?: number; code?: number; message?: string };
  const msg = anyErr?.message || String(err);
  const lower = msg.toLowerCase();
  const status = Number(anyErr?.status ?? anyErr?.code ?? 0);

  if (status === 401 || status === 403 || lower.includes('api key not valid') || lower.includes('invalid api key')) {
    return new AiGatewayError(
      'INVALID_API_KEY',
      401,
      'The Gemini API key was rejected. Check your server GEMINI_API_KEY or session BYOK key.'
    );
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return new AiGatewayError(
      'RATE_LIMITED',
      429,
      'Gemini API rate limit or quota reached. Wait a moment and retry, or use a different API key.'
    );
  }
  return new AiGatewayError(
    'PROVIDER_ERROR',
    502,
    `AI provider request failed: ${msg}`
  );
}

export class GeminiAiProvider implements AiProvider {
  isServerConfigured(): boolean {
    return Boolean(getServerApiKey());
  }

  getDefaultModel(): string {
    return getDefaultModel();
  }

  async generateStructuredJson<T>(req: StructuredModelRequest): Promise<{
    data: T;
    rawText: string;
    citations?: Array<{ title: string; url: string; snippet?: string }>;
  }> {
    const apiKey = req.apiKeyOverride?.trim() || getServerApiKey();
    if (!apiKey) {
      throw new AiGatewayError(
        'MISSING_API_KEY',
        503,
        'No Gemini API key is configured. Set GEMINI_API_KEY on the server or provide a session BYOK key in the AI settings panel.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { retryOptions: { attempts: 1 } },
    });
    const primaryModel = req.model || getDefaultModel();
    const candidates = Array.from(
      new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'])
    );

    let lastError: unknown;
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      try {
        const interaction = await ai.interactions.create({
          model,
          input: req.input,
          system_instruction: req.systemInstruction,
          store: false,
          tools: req.tools as never,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: req.schema,
          },
        });

        const rawText = extractTextFromInteraction(interaction);
        if (!rawText) {
          throw new AiGatewayError(
            'PROVIDER_ERROR',
            502,
            'AI provider returned an empty response.'
          );
        }

        const cleaned = rawText
          .replace(/^```json\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();

        const data = JSON.parse(cleaned) as T;
        const citations = extractCitationsFromInteraction(interaction);
        return { data, rawText, citations };
      } catch (err) {
        lastError = err;
        if (err instanceof SyntaxError) {
          throw new AiGatewayError(
            'PROVIDER_ERROR',
            502,
            'AI provider returned malformed JSON output.'
          );
        }
        const classified = classifyProviderError(err);
        if (classified.code === 'INVALID_API_KEY') {
          throw classified;
        }
        const msgLower = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isTransientOrCapacity =
          classified.code === 'RATE_LIMITED' ||
          msgLower.includes('503') ||
          msgLower.includes('service_unavailable') ||
          msgLower.includes('high demand');
        if (isTransientOrCapacity && i < candidates.length - 1) {
          continue;
        }
        throw classified;
      }
    }
    throw classifyProviderError(lastError);
  }
}
