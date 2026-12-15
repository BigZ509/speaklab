export type FillerResults = ReadonlyMap<string, readonly unknown[]>;

/** The rule-based analyzer flags candidates, so the summary says "possible". */
export function fillerSummaryCopy(count: number): string {
  if (count === 0) return 'No filler words detected in this response.';
  return `possible filler ${count === 1 ? 'word' : 'words'} detected in this response.`;
}
