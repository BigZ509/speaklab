// Loads the app's own feedback engine (TypeScript) without a build step or packages.
import { registerHooks } from 'node:module';

const TYPES_ONLY = '@/scripts/types/types'; // imported as a value in places, but only holds types
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === TYPES_ONLY) return { url: 'data:text/javascript,export const TranscriptResults = null;', format: 'module', shortCircuit: true };
    if (context.parentURL?.includes('/speechEngine/') && specifier.startsWith('.')) {
      return { url: new URL(`${specifier}.ts`, context.parentURL).href, format: 'module-typescript', shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const load = (file) => import(new URL(`../../speechEngine/${file}.ts`, import.meta.url).href);
const { mapAnswer } = await load('answer-map/answer-map');
const { buildLabelRequest, applyAiLabels } = await load('answer-map/ai-labels');
const { coach } = await load('coaching/coach');
const { ASKS, PROGRESS } = await load('coaching/patterns');
const { evidenceOfFix } = await load('findings/detectors');

export { mapAnswer, buildLabelRequest, applyAiLabels, coach, evidenceOfFix, ASKS, PROGRESS };
