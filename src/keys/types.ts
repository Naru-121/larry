/**
 * A command the user can run from a key binding, the command palette (Ctrl+K)
 * or the cheat sheet (?). Every action in Larry is one of these.
 */
export interface Command {
  /** Stable id, used for user key overrides in Settings ("keymap" JSON). */
  id: string;
  /** Short human label shown in the palette, e.g. "Next page". */
  label: string;
  /** Group for the cheat sheet, e.g. "Navigate", "View", "Tabs", "AI". */
  group: string;
  /**
   * Key bindings. Each entry is a combo or a space-separated sequence:
   * "ctrl+k", "shift+g", "g g", "?", "space", "alt+arrowleft", "pagedown".
   * Lowercase, modifiers in the order ctrl+alt+shift+meta.
   */
  keys: string[];
  run: () => void;
  /** Keys work, but the command is not listed in the palette or the cheat sheet. */
  hidden?: boolean;
  /** Text shown instead of the formatted keys, for commands whose keys are not one binding (e.g. "Ctrl+1…9"). Keys stay empty so the handler never matches them. */
  display?: string;
  /** When present and false, the command is hidden from the palette and its keys do nothing. */
  when?: () => boolean;
}
