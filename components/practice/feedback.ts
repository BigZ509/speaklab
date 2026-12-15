export type FillerResults = ReadonlyMap<string, readonly unknown[]>;

export function fillerSummaryCopy(count: number): string {
  if (count === 0) return 'No filler words detected in this response.';
  return `filler ${count === 1 ? 'word' : 'words'} detected in this response.`;
}
