/**
 * Printed chart numbering follows the Stitch Fiddle convention:
 * columns count from right to left (col 1 is the rightmost column) and rows
 * count from bottom to top (row 1 is the bottom row). Internal chart
 * coordinates remain top-left based; these helpers translate between the two.
 */

export function gridColLabel(col: number, width: number, startCol = 1): number {
  return startCol + width - col;
}

export function gridRowLabel(row: number, height: number, startRow = 1): number {
  return startRow + height - row;
}

/** Internal 1-based column index (left = 1) for a printed column label. */
export function gridColIndex(label: number, width: number, startCol = 1): number {
  return width - (label - startCol);
}

/** Internal 1-based row index (top = 1) for a printed row label. */
export function gridRowIndex(label: number, height: number, startRow = 1): number {
  return height - (label - startRow);
}
