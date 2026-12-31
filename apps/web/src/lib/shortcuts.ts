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
    ],
  },
  {
    title: 'Edit & clipboard',
    items: [
      { label: 'Save chart', keys: ['Mod+S'] },
      { label: 'Undo', keys: ['Mod+Z'] },
      { label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'] },
      { label: 'Copy selection', keys: ['Mod+C'] },
      { label: 'Cut selection', keys: ['Mod+X'] },
      { label: 'Paste selection', keys: ['Mod+V'] },
      { label: 'Duplicate selection', keys: ['Mod+D'] },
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
      { label: 'Toggle stitch symbols', keys: ['T'] },
      { label: 'Toggle details panel', keys: ['\\'] },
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
      { label: 'Add to a wand selection', text: 'Shift-click a color with the wand or pixel-set selection active' },
      { label: 'Subtract from a wand selection', text: `${ALT_LABEL}-click a color with the wand or pixel-set selection active` },
      { label: 'Move a selected area or cells', text: 'Drag inside the selection (existing colors are preserved)' },
      { label: 'Copy a selected area or cells', text: `${ALT_LABEL}-drag inside the selection` },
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
      { label: 'Switch to Beanie / Sweater / Cardigan / Mittens / Free', keys: ['1', '2', '3', '4', '5'] },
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
      { label: 'Next stitch', keys: ['ArrowRight', 'ArrowDown'] },
      { label: 'Previous stitch', keys: ['ArrowLeft', 'ArrowUp'] },
      { label: 'First stitch', keys: ['Home'] },
      { label: 'Last stitch', keys: ['End'] },
    ],
  },
  {
    title: 'View & help',
    items: [
      { label: 'Zoom at the pointer', text: 'Pinch or Ctrl/⌘ + scroll' },
      { label: 'Zoom in / out / fit', keys: ['Mod+=', 'Mod+-', 'Mod+0'] },
      { label: 'Show shortcuts', keys: ['?'] },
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
      { label: 'Zoom in / out / fit', keys: ['Mod+=', 'Mod+-', 'Mod+0'] },
      { label: 'Show shortcuts', keys: ['?'] },
    ],
  },
];
