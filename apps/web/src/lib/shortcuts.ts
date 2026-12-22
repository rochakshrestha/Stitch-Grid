export interface ShortcutItem {
  keys: string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export const editorShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Tools',
    items: [
      { keys: ['B'], label: 'Draw brush' },
      { keys: ['E'], label: 'Erase' },
      { keys: ['S'], label: 'Select rectangle' },
      { keys: ['W'], label: 'Magic wand' },
      { keys: ['G'], label: 'Fill bucket' },
      { keys: ['L'], label: 'Line tool' },
      { keys: ['R'], label: 'Rectangle tool' },
      { keys: ['I'], label: 'Pick color (eyedropper)' },
    ],
  },
  {
    title: 'Navigation & View',
    items: [
      { keys: ['+'], label: 'Zoom in' },
      { keys: ['-'], label: 'Zoom out' },
      { keys: ['0'], label: 'Fit to screen' },
      { keys: ['Space', 'Drag'], label: 'Pan canvas' },
      { keys: ['?'], label: 'Open shortcuts help' },
    ],
  },
  {
    title: 'Editing',
    items: [
      { keys: ['Ctrl/⌘', 'Z'], label: 'Undo' },
      { keys: ['Ctrl/⌘', 'Shift', 'Z'], label: 'Redo' },
      { keys: ['Ctrl/⌘', 'C'], label: 'Copy selection' },
      { keys: ['Ctrl/⌘', 'X'], label: 'Cut selection' },
      { keys: ['Ctrl/⌘', 'V'], label: 'Paste selection' },
      { keys: ['Ctrl/⌘', 'D'], label: 'Duplicate selection' },
      { keys: ['Backspace'], label: 'Delete selection' },
      { keys: ['Arrows'], label: 'Nudge selection (Shift = 5)' },
      { keys: ['H', 'V'], label: 'Mirror H / V' },
      { keys: ['Esc'], label: 'Cancel / deselect' },
    ],
  },
];
