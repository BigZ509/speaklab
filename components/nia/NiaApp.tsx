import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useReducer, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { configureAudioSession } from '@/utils/audio-session';
import { initial, reduce, type Session } from './flow';
import { besideCaption, captionSize, place, TOP_BAR, type Frame } from './layout';
import { line, type Spoken } from './lines';
import type { Gaze } from './Nia';
import { addInterview } from './notebook';
import { IconButton, Type } from './parts';
import { suggest } from './questions';
import { CoachTable, EndTable, HomeTable, InterviewTable, JobTable, PickTable } from './screens';
import type { Word } from './speech';
import { NiaFigure, Table, Wall } from './Stage';
import { color, space } from './theme';
import { useInterview } from './use-interview';
import { useNotebook } from './use-notebook';
import { useVoice } from './use-voice';

/** She looks at her notes, then away while she thinks. */
const GLANCE_MS = 850;

/** What Nia says on each screen. */
function linesFor(s: Session, firstTime: boolean): Spoken[] {
  if (s.beat === 'job') return [line('ask-job')];
  if (!s.story) return [];
  switch (s.beat) {
    case 'ask':
      if (s.turn === 'follow') return s.story.followUp;
      return firstTime && s.length === 2 && !s.kept.length ? [line('welcome'), s.story.question] : [s.story.question];
    case 'think':
      return s.trouble === 'unheard' ? [line('didnt-catch')] : [];
    case 'coach':
      return [s.dropped ? line('drop-note') : s.story.note];
    case 'cleared':
      return [s.story.cleared];
    default:
      return [];
  }
}

function promptFor({ trouble, turn, story }: Session): string {
  if (trouble === 'quiet') return 'Take your time. A small story works too.';
  if (!story) return '';
  if (turn === 'retry') return story.retryPrompt;
  return turn === 'follow' ? story.followUp[story.followUp.length - 1].text : story.question.text;
}

function announcementFor(s: Session, lines: Spoken[]): string {
  if (s.trouble === 'mic') return 'The microphone is off.';
  if (s.trouble === 'unsent') return 'Your answer is saved on this phone, but it couldn’t be sent.';
  if (s.beat === 'listen') return 'Your turn. The microphone is on.';
  if (s.beat === 'think' && !s.trouble) return 'Nia is thinking.';
  return lines.map((l) => l.text).join(' ');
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

export type NiaAppProps = {
  /** Design review only: open one moment, held still at a point in her line. */
  preview?: { start: Partial<Session>; frozenAt?: number };
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function NiaApp({ preview }: NiaAppProps) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const scroll = useSharedValue(0);
  const { user, book, status, update } = useNotebook();
  const [s, send] = useReducer(reduce, { ...initial, ...preview?.start });
  const [glancedAt, setGlancedAt] = useState<string | null>(null);
  const frozenAt = preview?.frozenAt;
  const frozen = frozenAt !== undefined;
  const still = reduceMotion || frozen;
  const interview = useInterview(s, send, {
    userId: user?.uid ?? null,
    memory: book.memory,
    paused: !!preview,
  });

  const frame: Frame = {
    width: Math.min(window.width, 480),
    height: window.height,
    top: Math.max(insets.top, 10),
    bottom: Math.max(insets.bottom, 14),
  };
  const lines = linesFor(s, book.practices.length === 0);
  const spokenLength = lines.reduce((n, l) => n + l.text.length, 0);
  const at = place(s.beat, s.trouble, frame, spokenLength);
  const sceneKey = [s.story?.id, s.beat, s.turn, s.dropped, s.tries, s.trouble === 'unheard'].join();
  const voice = useVoice(lines, sceneKey, frozenAt);
  const announcement = announcementFor(s, lines);

  useEffect(() => {
    configureAudioSession();
  }, []);

  useEffect(() => {
    send({ type: 'job', value: book.job });
  }, [book.job]);

  // Her voice already says her own lines. Only announce what has no sound.
  useEffect(() => {
    if (Platform.OS !== 'web' && (s.beat === 'listen' || s.beat === 'think')) {
      AccessibilityInfo.announceForAccessibility(announcement);
    }
  }, [announcement, s.beat]);

  useEffect(() => {
    if (s.beat !== 'home') scroll.set(0);
  }, [s.beat, scroll]);

  const thinking = s.beat === 'think' && !s.trouble && !frozen;
  useEffect(() => {
    if (!thinking) return;
    const look = setTimeout(() => setGlancedAt(sceneKey), GLANCE_MS);
    return () => clearTimeout(look);
  }, [sceneKey, thinking]);

  const finished = s.beat === 'end' && !preview;
  useEffect(() => {
    if (finished) update((b) => addInterview(b, s.kept, interview.memory, new Date().toISOString()));
  }, [finished, interview.memory, s.kept, update]);

  // Wait for the saved sign-in, so nobody sees the wrong Home for a moment.
  if (user === undefined || status === 'loading') return <View style={styles.room} />;

  const interviewing = s.beat === 'ask' || s.beat === 'listen' || s.beat === 'think';
  const beside = s.beat === 'job' || s.beat === 'coach' || s.beat === 'cleared';
  const smiling = s.beat === 'end' || (s.beat === 'cleared' && s.fixed && !voice.speaking);
  const gaze: Gaze =
    s.beat === 'pick' ? 'down' : thinking ? (glancedAt === sceneKey ? 'away' : 'down') : 'you';
  const size = captionSize(frame);
  const side = besideCaption(frame, spokenLength);
  const told = book.stories.map((b) => b.questionId);
  const next = () => {
    const skip = [...s.kept.map((k) => k.story.questionId), s.story?.questionId ?? ''];
    send({ type: 'next', question: suggest(told, skip)[0].id, id: newId() });
  };
  const pick = (question: string) => {
    update((b) => ({ ...b, job: s.job }));
    send({ type: 'pick', question, id: newId() });
  };

  const caption = () => {
    if (s.beat === 'home')
      return (
        <Type
          face="display"
          size={size + 15}
          ink={color.onRoom}
          accessibilityRole="header"
          maxFontSizeMultiplier={1.15}
        >
          {'Ready when\nyou are.'}
        </Type>
      );
    if (s.beat === 'think' && s.trouble !== 'unheard')
      return (
        <Type face="display" size={size} ink={s.trouble ? color.onRoom : color.unsaid}>
          {s.trouble ? 'I’ll be right here.' : 'Nia’s thinking…'}
        </Type>
      );
    if (s.beat === 'listen')
      return (
        <Type face="display" size={size} ink={color.onRoom} maxFontSizeMultiplier={1.25}>
          {promptFor(s)}
        </Type>
      );
    if (!voice.words.length) return null;
    return (
      <Caption words={voice.words} size={beside ? side.size : size} label={lines.map((l) => l.text).join(' ')} />
    );
  };

  const table = { s, send, frame };
  return (
    <View style={styles.room}>
      <StatusBar style="light" />
      <View style={[styles.column, { width: frame.width }]}>
        <Wall frame={frame} />
        <View
          pointerEvents="none"
          style={[
            styles.caption,
            {
              top: frame.top + TOP_BAR + (s.beat === 'home' ? -6 : 0),
              width: beside ? side.width : frame.width,
            },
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
          still={still}
          frozen={frozen}
          happy={s.beat === 'end'}
          label={niaLabel[s.beat]}
        />
        <Table
          top={at.table}
          frame={frame}
          live={s.beat === 'listen' && s.trouble !== 'mic'}
          still={still}
          frozen={frozen}
          loudness={preview ? undefined : interview.level}
          scroll={scroll}
        />
        <Animated.View
          key={`${s.beat}${s.trouble === 'quiet' ? '' : (s.trouble ?? '')}${s.story?.id ?? ''}`}
          entering={still ? undefined : FadeIn.duration(220).delay(140)}
          pointerEvents="box-none"
          style={s.beat === 'home' ? StyleSheet.absoluteFill : [styles.onTable, { top: at.table }]}
        >
          {s.beat === 'home' && (
            <HomeTable
              {...table}
              top={at.table}
              scroll={scroll}
              book={book}
              email={user?.email ?? null}
              begin={(length) => {
                // Recordings are sent from an account, so that comes first.
                if (!user) return router.push('/nia/account');
                send({ type: 'length', value: length });
                send({ type: 'start' });
              }}
            />
          )}
          {s.beat === 'job' && <JobTable {...table} />}
          {s.beat === 'pick' && (
            <PickTable {...table} suggestions={suggest(told, [], 3)} pick={pick} />
          )}
          {interviewing && <InterviewTable {...table} speaking={voice.speaking} finish={interview.finish} />}
          {(s.beat === 'coach' || s.beat === 'cleared') && s.story && (
            <CoachTable {...table} story={s.story} next={next} />
          )}
          {s.beat === 'end' && <EndTable {...table} book={book} />}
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
            <IconButton
              label="Leave interview"
              icon="x"
              onPress={() => send({ type: 'leave' })}
            />
          )}
          {interviewing && s.length === 2 && (
            <Type face="strong" size={15} ink={color.onRoom} maxFontSizeMultiplier={1.4}>
              Question {s.kept.length + 1} of 2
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
