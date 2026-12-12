// Separators between phrases; Recursive draws both, so they keep the grid.
const SEPARATORS = ["→", "↗"] as const;

/** Phrases run together, spaces shown as middle dots, so no cell is blank. */
export function textStream(phrases: readonly string[]): string {
  return (
    phrases
      // Strip wide emoji before inserting the single-cell arrow separators.
      .map((phrase) => phrase.replaceAll(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, ""))
      .map((phrase, i) => `${phrase} ${SEPARATORS[i % SEPARATORS.length]} `)
      .join("")
      .replaceAll(/\s+/g, "·")
  );
}

export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Keep the stream aligned even across blank cells and row boundaries.
export function renderRows<T>(
  levels: ArrayLike<T>,
  cols: number,
  stream: string,
  renderRun: (level: T, escaped: string, length: number) => string,
): string[] {
  if (!stream) throw new Error("A text grid needs at least one phrase");
  const chars = Array.from(new Intl.Segmenter().segment(stream), (s) => s.segment);
  const rows: string[] = [];
  for (let start = 0; start < levels.length; start += cols) {
    let html = "";
    let i = start;
    const end = Math.min(start + cols, levels.length);
    while (i < end) {
      const level = levels[i];
      const from = i;
      let run = "";
      while (i < end && levels[i] === level) {
        run += chars[i % chars.length];
        i++;
      }
      html += renderRun(level, escapeHtml(run), i - from);
    }
    rows.push(html);
  }
  return rows;
}
