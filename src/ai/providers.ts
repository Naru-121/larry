export interface ProviderDef {
  id: 'openai' | 'anthropic';
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
}

/** Cloud providers only: you bring the API key, Larry brings the document. */
export const PROVIDERS: ProviderDef[] = [
  {
    id: 'openai',
    label: 'OpenAI-compatible',
    description: 'Gemini, Groq, OpenRouter, OmniRoute, OpenAI: anything with a /v1/chat/completions API.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude through the Anthropic Messages API.',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-haiku-5-5',
  },
];

/** Quick presets for the base URL field. */
export const PRESETS: { label: string; provider: 'openai' | 'anthropic'; base: string }[] = [
  { label: 'Gemini (free tier)', provider: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { label: 'Groq (free tier)', provider: 'openai', base: 'https://api.groq.com/openai/v1' },
  { label: 'OpenRouter', provider: 'openai', base: 'https://openrouter.ai/api/v1' },
  { label: 'OmniRoute (local)', provider: 'openai', base: 'http://localhost:20128/v1' },
  { label: 'Anthropic', provider: 'anthropic', base: 'https://api.anthropic.com' },
];

export const getProvider = (id: string): ProviderDef => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];

export const AI_SERVICE = 'larry-ai';
