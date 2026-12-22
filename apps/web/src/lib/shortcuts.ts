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
    title: 'Move & mirror selection',
    items: [
      { label: 'Nudge one cell', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { label: 'Nudge five cells', keys: ['Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight'] },
      { label: 'Mirror horizontally', keys: ['H'] },
      { label: 'Mirror vertically', keys: ['V'] },
    ],
  },
  {
    title: 'View & help',
    items: [
      { label: 'Zoom in', keys: ['+', '='] },
      { label: 'Zoom out', keys: ['-', '_'] },
      { label: 'Fit to screen', keys: ['0'] },
      { label: 'Zoom in / out / fit (browser keys)', keys: ['Mod+=', 'Mod+-', 'Mod+0'] },
      { label: 'Show this shortcuts panel', keys: ['?'] },
    ],
  },
  {
    title: 'Mouse & trackpad',
    items: [
      { label: 'Pan around the canvas', text: 'Two-finger scroll / scrollbars' },
      { label: 'Pan with mouse', text: 'Space + drag or middle-button drag' },
      { label: 'Zoom at the pointer', text: 'Pinch or Ctrl/⌘ + scroll' },
      { label: 'Pick a color from any tool', text: 'Alt-click a cell' },
      { label: 'Add to a wand selection', text: 'Shift-click a color with the wand or pixel-set selection active' },
      { label: 'Subtract from a wand selection', text: 'Alt-click a color with the wand or pixel-set selection active' },
      { label: 'Select whole rows or columns', text: 'Click or drag row/column numbers' },
      { label: 'Select the whole chart', text: 'Click a corner square' },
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
