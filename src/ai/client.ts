import type { AIMessage } from '../types';
import { aiChatStream } from '../lib/tauri';

export interface ChatTransport {
  providerId: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export function streamAnswer(t: ChatTransport, messages: AIMessage[], onToken: (token: string) => void): Promise<string> {
  return aiChatStream({ provider: t.providerId, base_url: t.baseUrl, api_key: t.apiKey, model: t.model, messages, stream: true }, onToken);
}

export const SYSTEM_PROMPT =
  'You are Larry, a sharp reading assistant inside a PDF reader. ' +
  'Answer using ONLY the provided document context when possible. ' +
  'Cite the page(s) you used inline as [p. N]. ' +
  'If the context does not contain the answer, say so plainly. ' +
  'Be concise; use Markdown.';
