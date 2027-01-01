import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Paper, Quiet, Type } from './parts';
import type { Story } from './stories';
import { color } from './theme';

/** "Hear it". The preview has no recording, so it says so instead of pretending to play. */
function Hear({ label }: { label: string }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setPlaying(false), 2200);
    return () => clearTimeout(timer);
  }, [playing]);
  return (
    <Quiet
      icon={playing ? 'volume-x' : 'play'}
      label={playing ? 'No sound in this preview' : label}
      onPress={() => setPlaying((on) => !on)}
      style={styles.hear}
    />
  );
}

function Yours({ children, size }: { children: string; size: number }) {
  return (
    <Type size={size}>
      <Type size={size} style={styles.highlight}>
        {children}
      </Type>
    </Type>
  );
}

/** An empty space on the page, exactly where the candidate's next words belong. */
function Slot({ label }: { label: string }) {
  return (
    <View style={styles.slot}>
      <Type face="display" size={19}>
        {label}
      </Type>
    </View>
  );
}

/**
 * The candidate's answer, with the one fix marked where it goes.
 * After a retry, the new words fill the same space.
 */
export function Page({
  story,
  retried,
  dropped,
  size,
  onMark,
}: {
  story: Story;
  retried: boolean;
  dropped: boolean;
  size: number;
  /** Where the marked space ends, so the screen can bring it into view. */
  onMark: (bottom: number) => void;
}) {
  const { mark, answer } = story;
  const [spots, setSpots] = useState<{ slot?: number; line?: number }>({});
  const marked = !dropped;
  const [nested, setNested] = useState<{ wrap?: number; slot?: number }>({});
  const markEnd =
    mark.kind === 'move' || nested.slot === undefined || nested.wrap === undefined
      ? null
      : nested.wrap + nested.slot;
  useEffect(() => {
    if (markEnd !== null) onMark(markEnd);
  }, [markEnd, onMark]);
  const space = !marked ? null : (
    <View
      key="slot"
      onLayout={({ nativeEvent: { layout } }) => {
        setSpots((s) => ({ ...s, slot: layout.y + layout.height / 2 }));
        setNested((n) => ({ ...n, slot: layout.y + layout.height }));
      }}
    >
      {retried ? (
        <View>
          <Yours size={size}>{story.retry}</Yours>
          <Hear label="Hear it now" />
        </View>
      ) : (
        <Slot label={mark.slot} />
      )}
    </View>
  );
  const arrow =
    marked && mark.kind === 'move' && !retried && spots.slot !== undefined && spots.line !== undefined
      ? { from: spots.line, to: spots.slot }
      : null;

  return (
    <Paper style={{ paddingLeft: 34, gap: 12 }}>
      <Type face="strong" size={15} ink={color.paperSoft} accessibilityRole="header">
        {story.question.text}
      </Type>
      {mark.kind === 'move' && space}
      {answer.map((sentence, i) => {
        const here = marked && i === mark.sentence;
        return (
          <View
            key={sentence}
            style={{ gap: 12 }}
            onLayout={
              here
                ? ({ nativeEvent: { layout } }) => {
                    setSpots((s) => ({ ...s, line: layout.y + size * 0.72 }));
                    setNested((n) => ({ ...n, wrap: layout.y }));
                  }
                : undefined
            }
          >
            <View>
              {here && !retried ? (
                <Yours size={size}>{sentence}</Yours>
              ) : (
                <Type
                  size={size}
                  ink={here && mark.kind !== 'missing' ? color.paperSoft : color.ink}
                >
                  {sentence}
                </Type>
              )}
              {here && <Hear label={retried ? 'Hear it before' : 'Hear it'} />}
            </View>
            {here && mark.kind !== 'move' && space}
          </View>
        );
      })}
      {arrow && <MoveArrow from={arrow.from} to={arrow.to} />}
    </Paper>
  );
}

/** Drawn in the margin, from the good line up to where it should go. */
function MoveArrow({ from, to }: { from: number; to: number }) {
  const height = from - to + 16;
  const end = height - 8;
  return (
    <View pointerEvents="none" aria-hidden style={[styles.margin, { top: to - 8, height }]}>
      <Svg width={26} height={height}>
        <Path
          d={`M22 ${end} Q7 ${end} 7 ${end - 16} L7 24 Q7 8 21 8 M15 2 L22 8 L15 14`}
          stroke={color.ink}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  highlight: { backgroundColor: color.table },
  hear: { alignSelf: 'flex-start', justifyContent: 'flex-start', marginBottom: -8 },
  slot: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: color.ink,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  margin: { position: 'absolute', left: 7, width: 26 },
});
