/**
 * Stitch Fiddle numbering helpers:
 * - Columns count right-to-left starting at startCol (default 1 at the rightmost column).
 * - Rows count bottom-to-top starting at startRow (default 1 at the bottom row).
 */
export function gridColLabel(col: number, width: number, startCol = 1): number {
  return startCol + (width - col);
}

export function gridRowLabel(row: number, height: number, startRow = 1): number {
  return startRow + (height - row);
}
