import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { Gabarito_700Bold } from '@expo-google-fonts/gabarito/700Bold';
import { setAudioModeAsync } from 'expo-audio';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useReducer, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { currentStory, initial, reduce, type Session } from './flow';
import { besideCaption, captionSize, place, TOP_BAR, type Frame } from './layout';
import type { Gaze } from './Nia';
import { IconButton, Type } from './parts';
import { CoachTable, EndTable, HomeTable, InterviewTable, JobTable, PickTable } from './screens';
import { NiaFigure, Table, Wall } from './Stage';
import { hello, stories, type Spoken } from './stories';
import type { Word } from './speech';
import { color, space } from './theme';
import { useVoice } from './use-voice';

const THINKING_MS = 1900;
const say = (text: string): Spoken => ({ text });

/** What Nia says on each screen. */
function linesFor(s: Session): Spoken[] {
  const story = stories[currentStory(s)];
  switch (s.beat) {
    case 'job':
      return [say('What job are you practicing for?')];
    case 'ask':
      if (s.turn === 'follow') return story.followUp;
      return s.length === 2 && s.asked === 0 && story.question.audio !== undefined
        ? [hello, story.question]
        : [story.question];
    case 'coach':
      return [s.dropped ? say('Okay, I’ll drop that one.') : story.note];
    case 'cleared':
      return [story.cleared];
    default:
      return [];
  }
}

function announce(s: Session): string {
  if (s.trouble === 'mic') return 'The microphone is off.';
  if (s.trouble === 'offline') return 'No internet. Your answer is saved on this phone.';
  if (s.beat === 'listen') return 'Your turn.';
  if (s.beat === 'think') return 'Nia is thinking.';
  return linesFor(s).map((l) => l.text).join(' ');
}

const niaLabel: Record<Session['beat'], string> = {
  home: 'Nia, your practice interviewer',
  job: 'Nia',
  pick: 'Nia, looking at the questions',
  ask: 'Nia, talking',
  listen: 'Nia, listening',
  think: 'Nia, thinking',
  coach: 'Nia',
  cleared: 'Nia',
  end: 'Nia, smiling',
};

function Caption({ words, size, label }: { words: Word[]; size: number; label: string }) {
  return (
    <Type face="display" size={size} ink={color.onRoom} accessibilityLabel={label} maxFontSizeMultiplier={1.25}>
      {words.map((word, i) => (
        <Type
          key={`${word.text}${i}`}
          face="display"
          size={size}
          ink={word.said ? color.onRoom : color.unsaid}
          maxFontSizeMultiplier={1.25}
        >
          {i ? ' ' : ''}
          {word.text}
        </Type>
      ))}
    </Type>
  );
}

export function NiaApp({ start, frozenAt }: { start?: Partial<Session>; frozenAt?: number }) {
  const [fontsReady] = useFonts({ Figtree_500Medium, Figtree_700Bold, Gabarito_700Bold });
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const scroll = useSharedValue(0);
  const [s, send] = useReducer(reduce, { ...initial, ...start });
  const [glancedAt, setGlancedAt] = useState<string | null>(null);
  const story = stories[currentStory(s)];
  const frame: Frame = {
    width: Math.min(window.width, 480),
    height: window.height,
    top: Math.max(insets.top, 10),
    bottom: Math.max(insets.bottom, 14),
  };
  const lines = linesFor(s);
  const spokenLength = lines.reduce((n, l) => n + l.text.length, 0);
  const at = place(s.beat, s.trouble, frame, spokenLength);
  const sceneKey = [s.beat, s.turn, s.asked, s.dropped].join();
  const voice = useVoice(fontsReady ? lines : [], sceneKey, frozenAt);
  const announcement = announce(s);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);

  useEffect(() => {
    // Her voice already says her own lines. Only announce what has no sound.
    if (Platform.OS !== 'web' && (s.beat === 'listen' || s.beat === 'think')) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [announcement, s.beat]);

  useEffect(() => {
    if (s.beat !== 'home') scroll.set(0);
  }, [s.beat, scroll]);

  useEffect(() => {
    if (s.beat !== 'think' || s.trouble || frozenAt !== undefined) return;
    const look = setTimeout(() => setGlancedAt(sceneKey), THINKING_MS * 0.45);
    const reply = setTimeout(() => send({ type: 'heard' }), THINKING_MS);
    return () => {
      clearTimeout(look);
      clearTimeout(reply);
    };
  }, [frozenAt, s.beat, s.trouble, sceneKey]);

  if (!fontsReady) return <View style={styles.room} />;

  const interviewing = s.beat === 'ask' || s.beat === 'listen' || s.beat === 'think';
  const beside = s.beat === 'job' || s.beat === 'coach' || s.beat === 'cleared';
  const smiling = s.beat === 'end' || (s.beat === 'cleared' && !voice.speaking);
  const gaze: Gaze =
    s.beat === 'pick' ? 'down' : s.beat === 'think' && !s.trouble ? (glancedAt === sceneKey ? 'away' : 'down') : 'you';
  const size = captionSize(frame);
  const side = besideCaption(frame, spokenLength);

  const caption = () => {
    if (s.beat === 'home')
      return (
        <Type face="display" size={size + 15} ink={color.onRoom} accessibilityRole="header" maxFontSizeMultiplier={1.15}>
          {'Ready when\nyou are.'}
        </Type>
      );
    if (s.beat === 'think')
      return (
        <Type face="display" size={size} ink={s.trouble ? color.onRoom : color.unsaid}>
          {s.trouble ? 'I’ll be right here.' : 'Nia’s thinking…'}
        </Type>
      );
    if (s.beat === 'listen') {
      const prompt =
        s.trouble === 'quiet'
          ? 'Take your time. A small story works too.'
          : s.turn === 'retry'
            ? story.retryPrompt
            : s.turn === 'follow'
              ? story.followUp[story.followUp.length - 1].text
              : story.question.text;
      return (
        <Type face="display" size={size} ink={color.onRoom} maxFontSizeMultiplier={1.25}>
          {prompt}
        </Type>
      );
    }
    if (!voice.words.length) return null;
    return <Caption words={voice.words} size={beside ? side.size : size} label={lines.map((l) => l.text).join(' ')} />;
  };

  return (
    <View style={styles.room}>
      <StatusBar style="light" />
      <View style={[styles.column, { width: frame.width }]}>
        <Wall frame={frame} />
        <View
          pointerEvents="none"
          style={[
            styles.caption,
            { top: frame.top + TOP_BAR + (s.beat === 'home' ? -6 : 0), width: beside ? side.width : frame.width },
          ]}
        >
          {caption()}
        </View>
        <NiaFigure
          at={at.nia}
          frame={frame}
          mouth={smiling ? 'smile' : voice.mouth}
          gaze={gaze}
          speaking={voice.speaking && lines.length > 0}
          still={still || frozenAt !== undefined}
          frozen={frozenAt !== undefined}
          happy={s.beat === 'end'}
          label={niaLabel[s.beat]}
        />
        <Table
          top={at.table}
          frame={frame}
          live={s.beat === 'listen' && s.trouble !== 'mic'}
          still={still || frozenAt !== undefined}
          scroll={scroll}
        />
        <Animated.View
          key={`${s.beat}${s.trouble ?? ''}${s.asked}`}
          entering={still || frozenAt !== undefined ? undefined : FadeIn.duration(220).delay(140)}
          pointerEvents="box-none"
          style={s.beat === 'home' ? StyleSheet.absoluteFill : [styles.onTable, { top: at.table }]}
        >
          {s.beat === 'home' && <HomeTable s={s} send={send} frame={frame} top={at.table} scroll={scroll} />}
          {s.beat === 'job' && <JobTable s={s} send={send} frame={frame} />}
          {s.beat === 'pick' && <PickTable s={s} send={send} frame={frame} />}
          {interviewing && <InterviewTable s={s} send={send} frame={frame} speaking={voice.speaking} />}
          {(s.beat === 'coach' || s.beat === 'cleared') && <CoachTable s={s} send={send} frame={frame} story={story} />}
          {s.beat === 'end' && <EndTable s={s} send={send} frame={frame} />}
        </Animated.View>

        <View style={[styles.bar, { top: frame.top }]} pointerEvents="box-none">
          {s.beat === 'home' ? (
            <Type face="display" size={21} ink={color.onRoom} style={{ paddingLeft: 12 }}>
              SpeakLab
            </Type>
          ) : s.beat === 'job' || s.beat === 'pick' ? (
            <IconButton label="Back" icon="arrow-left" onPress={() => send({ type: 'back' })} />
          ) : s.beat === 'end' ? (
            <View />
          ) : (
            <IconButton label="Leave interview" icon="x" onPress={() => send({ type: 'leave' })} />
          )}
          {interviewing && s.length === 2 && (
            <Type face="strong" size={15} ink={color.onRoom} maxFontSizeMultiplier={1.4}>
              Question {s.asked + 1} of 2
            </Type>
          )}
          {s.beat === 'ask' || s.beat === 'coach' || s.beat === 'cleared' ? (
            <IconButton label="Say it again" icon="rotate-ccw" onPress={voice.replay} />
          ) : (
            <View style={{ width: space.touch }} />
          )}
        </View>
      </View>
      {Platform.OS === 'web' && (
        <View aria-live="polite" style={styles.hidden}>
          <Type>{announcement}</Type>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { flex: 1, backgroundColor: color.room, overflow: 'hidden' },
  column: { flex: 1, alignSelf: 'center', overflow: 'hidden', backgroundColor: color.room },
  caption: { position: 'absolute', left: 0, paddingHorizontal: space.gutter },
  onTable: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
});
