import type { DisplayHotkeyChord } from '@tanstack/react-hotkeys';

export interface ShortcutItem {
  label: string;
  /** Hotkey chords rendered with platform-aware key labels. */
  keys?: DisplayHotkeyChord[];
  /** Plain text for gestures that aren't a single chord (mouse, trackpad, scroll). */
  text?: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`);
const ALT_LABEL = IS_MAC ? 'Option' : 'Alt';

/** Platform-aware chord label for compact badges (e.g. CommandPalette). */
export function formatShortcutChord(chord: DisplayHotkeyChord): string {
  const parts = String(chord).split('+').filter(Boolean);
  if (IS_MAC) {
    return parts
      .map((part) => {
        switch (part) {
          case 'Mod':
            return '⌘';
          case 'Shift':
            return '⇧';
          case 'Alt':
          case 'Option':
            return '⌥';
          case 'Ctrl':
          case 'Control':
            return '⌃';
          case 'ArrowUp':
            return '↑';
          case 'ArrowDown':
            return '↓';
          case 'ArrowLeft':
            return '←';
          case 'ArrowRight':
            return '→';
          case 'Escape':
            return 'Esc';
          case 'Backspace':
            return '⌫';
          case 'Delete':
            return '⌦';
          default:
            return part.length === 1 ? part.toUpperCase() : part;
        }
      })
      .join('');
  }
  return parts
    .map((part) => {
      switch (part) {
        case 'Mod':
          return 'Ctrl';
        case 'Option':
          return 'Alt';
        case 'Control':
          return 'Ctrl';
        case 'ArrowUp':
          return '↑';
        case 'ArrowDown':
          return '↓';
        case 'ArrowLeft':
          return '←';
        case 'ArrowRight':
          return '→';
        case 'Escape':
          return 'Esc';
        default:
          return part.length === 1 ? part.toUpperCase() : part;
      }
    })
    .join('+');
}

export const workspaceShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Create',
    items: [
      { label: 'New blank chart', keys: ['N'] },
      { label: 'New chart from single image', keys: ['I'] },
      { label: 'New multi-part project', keys: ['M'] },
      { label: 'New garment project', keys: ['G'] },
    ],
  },
  {
    title: 'Search & navigation',
    items: [
      { label: 'Focus chart search', keys: ['/'] },
      { label: 'Close creator, menu, or dialog', keys: ['Escape'] },
      { label: 'Show this shortcuts panel', keys: ['?', 'Mod+/'] },
    ],
  },
];

export const editorShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Tools',
    items: [
      { label: 'Draw', keys: ['B'] },
      { label: 'Erase', keys: ['E'] },
      { label: 'Select section', keys: ['S'] },
      { label: 'Select color (wand)', keys: ['W'] },
      { label: 'Fill area', keys: ['G'] },
      { label: 'Line', keys: ['L'] },
      { label: 'Rectangle', keys: ['R'] },
      { label: 'Pick color', keys: ['I'] },
      { label: 'Previous / next palette color', keys: ['[', ']'] },
      { label: 'Jump to palette color 1–9', text: 'Keys 1–9' },
    ],
  },
  {
    title: 'Edit & clipboard',
    items: [
      { label: 'Save chart', keys: ['Mod+S'] },
      { label: 'Undo', keys: ['Mod+Z'] },
      { label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'] },
      { label: 'Select whole chart', keys: ['Mod+A'] },
      { label: 'Invert selection', keys: ['Mod+Shift+I'] },
      { label: 'Copy selection', keys: ['Mod+C'] },
      { label: 'Cut selection', keys: ['Mod+X'] },
      { label: 'Paste selection', keys: ['Mod+V'] },
      { label: 'Duplicate selection', keys: ['Mod+D'] },
      { label: 'Fill selection with current color', keys: ['F'] },
      { label: 'Delete selection', keys: ['Delete', 'Backspace'] },
      { label: 'Deselect / cancel paste', keys: ['Escape'] },
    ],
  },
  {
    title: 'Move & mirror',
    items: [
      { label: 'Nudge one cell', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { label: 'Nudge five cells', keys: ['Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight'] },
      { label: 'Mirror selection horizontally', keys: ['H'] },
      { label: 'Mirror selection vertically', keys: ['V'] },
      { label: 'Toggle live mirror draw (L↔R)', keys: ['M'] },
      { label: 'Toggle live mirror draw (T↕B)', keys: ['Shift+M'] },
    ],
  },
  {
    title: 'View, panels & navigation',
    items: [
      { label: 'Zoom in / out', keys: ['+', '-'] },
      { label: 'Fit to screen', keys: ['0'] },
      { label: 'Toggle grid lines', keys: ['Shift+G'] },
      { label: 'Toggle row & column guide', keys: ['Shift+C'] },
      { label: 'Toggle stitch symbols', keys: ['T'] },
      { label: 'Toggle details panel', keys: ['\\'] },
      { label: 'Export chart', keys: ['Mod+E'] },
      { label: 'Quick actions command palette', keys: ['Mod+K'] },
      { label: 'Open / return to Garment Studio', keys: ['Mod+Shift+G'] },
      { label: 'Show this shortcuts panel', keys: ['?', 'Mod+/'] },
    ],
  },
  {
    title: 'Mouse & trackpad',
    items: [
      { label: 'Pan around the canvas', text: 'Two-finger scroll / scrollbars' },
      { label: 'Pan with mouse', text: 'Space + drag or middle-button drag' },
      { label: 'Zoom at the pointer', text: 'Pinch or Ctrl/⌘ + scroll' },
      { label: 'Pick a color from any tool', text: `${ALT_LABEL}-click a cell` },
      { label: 'Add a box, lasso, or square to selection', text: 'Shift-drag with Select (or use + Add mode)' },
      { label: 'Subtract a box, lasso, or square from selection', text: `${ALT_LABEL}-drag with Select (or use − Sub mode)` },
      { label: 'Keep overlapping selection area', text: `Shift+${ALT_LABEL}-drag with Select (or use ∩ Keep mode)` },
      { label: 'Narrow selection with magic wand', text: 'Select an area, switch to Wand (W), and click inside (In selection mode)' },
      { label: 'Add to a wand selection', text: 'Shift-click a color with the wand' },
      { label: 'Subtract from a wand selection', text: `${ALT_LABEL}-click a color with the wand` },
      { label: 'Move a selected area or cells', text: 'Drag inside the selection (Box + New mode)' },
      { label: 'Select whole rows or columns', text: 'Click or drag row/column numbers' },
      { label: 'Select the whole chart', text: 'Click a corner square' },
    ],
  },
];

export const garmentShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Motif editing & transition',
    items: [
      { label: 'Quick-edit selected motif pixels', keys: ['E'] },
      { label: 'Open selected motif in Chart Editor', keys: ['Shift+E'] },
      { label: 'Select previous / next motif', keys: ['[', ']'] },
      { label: 'Duplicate selected motif', keys: ['Mod+D'] },
      { label: 'Delete selected motif', keys: ['Delete', 'Backspace'] },
      { label: 'Lock / unlock selected motif', keys: ['L'] },
      { label: 'Mirror motif horizontally', keys: ['H'] },
      { label: 'Mirror motif vertically', keys: ['V'] },
      { label: 'Deselect motif / close menus', keys: ['Escape'] },
    ],
  },
  {
    title: 'Position & save',
    items: [
      { label: 'Nudge motif one stitch / row', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { label: 'Nudge motif five stitches / rows', keys: ['Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight'] },
      { label: 'Save layout now', keys: ['Mod+S'] },
      { label: 'Undo', keys: ['Mod+Z'] },
      { label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'] },
    ],
  },
  {
    title: 'Canvas & view',
    items: [
      { label: 'Zoom in / out', keys: ['+', '-'] },
      { label: 'Fit garment grid to canvas', keys: ['0'] },
      { label: 'Toggle shaping & rib guides', keys: ['G'] },
      { label: 'Toggle stitch symbols', keys: ['Y'] },
      { label: 'Toggle focus zoom loupe', keys: ['F'] },
      { label: 'Toggle front / back seam view', keys: ['B'] },
    ],
  },
  {
    title: 'Garment & panels',
    items: [
      { label: 'Switch to Beanie / Sweater / Mittens / Free', keys: ['1', '2', '3', '4'] },
      { label: 'Toggle setup & motifs panel', keys: ['M'] },
      { label: 'Toggle preview & checks panel', keys: ['P'] },
      { label: 'Show this shortcuts panel', keys: ['?', 'Mod+/'] },
    ],
  },
  {
    title: 'Pointer gestures',
    items: [
      { label: 'Move motif on garment grid', text: 'Click & drag a motif' },
      { label: 'Resize motif proportionally', text: 'Drag the orange corner dot' },
      { label: 'Snap motif to center', text: 'Drag near the center line' },
      { label: 'Open motif in full editor', text: 'Double-click motif or press ⇧E' },
    ],
  },
];

export const makeShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { label: 'Next stitch', keys: ['ArrowRight', 'ArrowDown', 'Space'] },
      { label: 'Previous stitch', keys: ['ArrowLeft', 'ArrowUp', 'Shift+Space'] },
      { label: 'First stitch', keys: ['Home'] },
      { label: 'Last stitch', keys: ['End'] },
    ],
  },
  {
    title: 'View & help',
    items: [
      { label: 'Zoom at the pointer', text: 'Pinch or Ctrl/⌘ + scroll' },
      { label: 'Zoom in / out', keys: ['+', '-'] },
      { label: 'Fit to screen', keys: ['0'] },
      { label: 'Show shortcuts', keys: ['?', 'Mod+/'] },
      { label: 'Close dialogs', keys: ['Escape'] },
    ],
  },
];

export const projectShortcutGroups: ShortcutGroup[] = [
  {
    title: 'Tools',
    items: [
      { label: 'Pencil', keys: ['P'] },
      { label: 'Eraser', keys: ['E'] },
      { label: 'Select', keys: ['V'] },
    ],
  },
  {
    title: 'Selection',
    items: [
      { label: 'Erase selected stitches', keys: ['Delete', 'Backspace'] },
      { label: 'Clear selection', keys: ['Escape'] },
    ],
  },
  {
    title: 'View & help',
    items: [
      { label: 'Zoom at the pointer', text: 'Pinch or Ctrl/⌘ + scroll' },
      { label: 'Zoom in / out', keys: ['+', '-'] },
      { label: 'Fit to screen', keys: ['0'] },
      { label: 'Show shortcuts', keys: ['?', 'Mod+/'] },
    ],
  },
];
