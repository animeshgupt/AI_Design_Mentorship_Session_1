/**
 * The coach's text without Markdown marks: bold and italic stars, headings, code ticks and "-"
 * bullets. Line breaks stay. Sharps ("F#", "#9") and lone stars are left alone.
 */
export function plainText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[\s(])\*(?=\S)([^*\n]*?\S)\*(?=$|[\s).,;:!?])/gm, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[-*][ \t]+/gm, '$1• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
