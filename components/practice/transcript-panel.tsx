import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AnalysisWord, FillerEvent } from './analysis-result';
import { practiceSharedStyles, practiceTokens } from './tokens';

type TranscriptPanelProps = {
  transcript: string;
  words?: readonly AnalysisWord[];
  fillerEvents?: readonly FillerEvent[];
};

export function TranscriptPanel({ transcript, words, fillerEvents = [] }: TranscriptPanelProps) {
  const empty = !transcript.trim();
  const content = empty
    ? 'No transcript text was returned. You can practice again.'
    : highlightedTranscript(transcript, words, fillerEvents);

  return (
    <View style={[practiceSharedStyles.card, styles.card]}>
      <Text style={practiceSharedStyles.label}>TRANSCRIPT</Text>
      <ScrollView nestedScrollEnabled style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <Text selectable style={[styles.body, empty && styles.empty]}>{content}</Text>
      </ScrollView>
    </View>
  );
}

function comparableWord(word: string) {
  return word.trim().toLowerCase().replace(/^\p{P}+|\p{P}+$/gu, '');
}

function highlightedTranscript(text: string, words: readonly AnalysisWord[] | undefined, events: readonly FillerEvent[]) {
  if (!words?.length || !events.length) return text;

  // Compare tokens, but render slices of the original text so punctuation and
  // spacing survive. Any word mismatch makes the index mapping unreliable.
  const tokens = Array.from(text.matchAll(/\S+/g));
  if (tokens.length !== words.length || tokens.some(([token], i) =>
    comparableWord(token) !== comparableWord(words[i].word))) return text;

  const highlighted = new Set<number>();
  for (const { startWordIndex, endWordIndex } of events) {
    if (startWordIndex === null || endWordIndex === null) continue;
    for (let i = startWordIndex; i <= endWordIndex; i++) highlighted.add(i);
  }

  const content = [];
  let cursor = 0;
  for (const [i, token] of tokens.entries()) {
    if (!highlighted.has(i)) continue;
    content.push(text.slice(cursor, token.index));
    content.push(
      <Text key={i} accessibilityLabel={`Filler word: ${token[0]}`} style={styles.highlightedWord}>
        {token[0]}
      </Text>,
    );
    cursor = token.index + token[0].length;
  }
  content.push(text.slice(cursor));
  return content;
}

const styles = StyleSheet.create({
  card: { padding: practiceTokens.spacing.lg },
  scroll: { maxHeight: 320, marginTop: practiceTokens.spacing.md },
  scrollContent: { paddingRight: practiceTokens.spacing.xs },
  body: { color: practiceTokens.color.text, ...practiceTokens.type.body },
  empty: { color: practiceTokens.color.textSecondary },
  highlightedWord: { backgroundColor: practiceTokens.color.surfaceSubtle, color: practiceTokens.color.primary, fontWeight: '600' },
});
