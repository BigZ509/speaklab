// Loads the SL-18 evidence modules (and the SL-06/SL-16 modules they use) with
// injected dependencies, for tests that transpile TypeScript into a vm.
// `load(file, dependencies)` is the calling test file's own loader.
function loadEvidenceStack(load, { native, jsxRuntime }) {
  const base = { 'react-native': native, 'react/jsx-runtime': jsxRuntime };
  const analysisResult = load('components/practice/analysis-result.ts', base);
  const alignment = load('speechEngine/timeline/alignment.ts', base);
  const speechTimeline = load('speechEngine/timeline/speech-timeline.ts', { ...base, './alignment': alignment });
  const compat = load('speechEngine/timeline/compat.ts', {
    ...base,
    '@/components/practice/analysis-result': analysisResult,
    './speech-timeline': speechTimeline,
  });
  const tokens = load('components/practice/tokens.ts', base);
  const model = load('components/practice/evidence/evidence-model.ts', {
    ...base,
    '../analysis-result': analysisResult,
    '@/speechEngine/timeline/compat': compat,
    '@/speechEngine/timeline/speech-timeline': speechTimeline,
  });
  const playback = load('components/practice/evidence/evidence-playback.ts', base);
  const format = load('components/practice/evidence/evidence-format.ts', base);
  const ui = { ...base, '../tokens': tokens, './evidence-format': format, './evidence-model': model, './evidence-playback': playback };
  const card = load('components/practice/evidence/evidence-card.tsx', ui);
  const timeline = load('components/practice/evidence/evidence-timeline.tsx', ui);
  const panel = load('components/practice/evidence/evidence-panel.tsx', { ...ui, './evidence-card': card, './evidence-timeline': timeline });
  return { analysisResult, speechTimeline, compat, tokens, model, playback, format, card, timeline, panel };
}

module.exports = { loadEvidenceStack };
