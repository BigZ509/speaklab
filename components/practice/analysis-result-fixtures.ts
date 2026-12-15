import type { AnalysisResult } from './analysis-result';

const unavailable = { status: 'unavailable' as const, reason: 'Not included in this fixture.' };

export const successfulAnalysisFixture: AnalysisResult = {
  schemaVersion: 1,
  status: 'success',
  source: { provider: 'Example provider', model: 'Example ASR', modelVersion: 'fixture-v1' },
  transcript: {
    text: 'Um, I mean we chose the smaller launch group.',
    words: [
      { word: 'Um,', start: 0, end: 0.2 },
      { word: 'I', start: 0.3, end: 0.4 },
      { word: 'mean', start: 0.41, end: 0.7 },
      { word: 'we', start: 0.8, end: 0.95 },
      { word: 'chose', start: 1, end: 1.3 },
      { word: 'the', start: 1.4, end: 1.5 },
      { word: 'smaller', start: 1.6, end: 2 },
      { word: 'launch', start: 2.1, end: 2.5 },
      { word: 'group.', start: 2.6, end: 2.9 },
    ],
  },
  fillerEvents: [
    { phrase: 'um', startWordIndex: 0, endWordIndex: 0, start: 0, end: 0.2 },
    { phrase: 'i mean', startWordIndex: 1, endWordIndex: 2, start: 0.3, end: 0.7 },
  ],
  pace: unavailable,
  pauses: unavailable,
};

export const emptyAnalysisFixture: AnalysisResult = {
  schemaVersion: 1,
  status: 'empty',
  source: { provider: null, model: null, modelVersion: null },
  transcript: { text: '', words: [] },
  fillerEvents: [],
  pace: unavailable,
  pauses: unavailable,
};

export const malformedAnalysisFixture: unknown = {
  schemaVersion: 1,
  status: 'success',
  source: { provider: 'Example provider', model: 'Example ASR', modelVersion: 'fixture-v1' },
  transcript: { text: 'hello', words: [{ word: 'hello', start: 0.1, end: 0.5 }] },
  fillerEvents: [{ phrase: 'invalid filler phrase', startWordIndex: 0, endWordIndex: 3, start: 0.1, end: 0.5 }],
  pace: unavailable,
  pauses: unavailable,
};
