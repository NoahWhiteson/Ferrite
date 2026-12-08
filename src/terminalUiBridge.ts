type TerminalUiBridge = {
  focusTerminal: (id: string) => void;
};

let bridge: TerminalUiBridge | null = null;

export function registerTerminalUiBridge(next: TerminalUiBridge): void {
  bridge = next;
}

export function focusTerminalPanel(id: string): void {
  bridge?.focusTerminal(id);
}