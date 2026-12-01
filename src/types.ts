export interface AppFile {
  id: string;
  path: string;
  name: string;
  hash: string;
  size: number;
  page: number;
  totalPages: number;
  zoom: number;
  /** Zoom follows the window width (default). */
  fitWidth: boolean;
  /** 0 = light, 1 = dark, 2 = sepia */
  darkMode: number;
  rotation: number;
  viewMode: 'single' | 'double';
  markdown: string | null;
  pageMarkdown: Record<number, string>;
  /** The document's own page labels (i, ii, 1, 2...), when it has them. */
  pageLabels: string[] | null;
}

export type SidebarTab = 'contents' | 'ask';

export interface Settings {
  accent_color: string;
  panel_font_size: number;
  default_dark_mode: number;
  ai_provider: string;
  ai_base_url: string;
  ai_model: string;
  ai_context_limit: number;
  /** JSON object of key overrides: {"command.id": ["ctrl+j"]} */
  keymap: string;
  /** 'dark' | 'light' | 'system' */
  ui_theme: 'dark' | 'light' | 'system';
  /** Interface scale in [0.8, 1.5] */
  ui_scale: number;
}

export interface OpenFileResult {
  path: string;
  name: string;
  hash: string;
  size: number;
}

export interface RecentFile {
  id: number;
  path: string;
  name: string;
  hash: string | null;
  last_opened_at: number;
  last_page: number;
  last_zoom: number;
  dark_mode: number;
}

export interface AIMessage {
  role: string;
  content: string;
}

export interface AIChatRequest {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
  messages: AIMessage[];
  stream: boolean;
}

export interface SearchHit {
  page: number;
  snippet: string;
  /** Index of the match within its page, used to mark the active hit. */
  localIndex: number;
}
