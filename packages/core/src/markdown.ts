/**
 * Escape user-controlled text interpolated into Markdown/HTML exports.
 * Neutralizes raw HTML, emphasis/link delimiters, table pipes and newlines.
 */
export function escapeMarkdown(value: unknown): string {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}\[\]|])/g, '\\$1');
}
