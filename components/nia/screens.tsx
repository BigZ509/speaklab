import { useCallback, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedScrollHandler, type SharedValue } from 'react-native-reanimated';
import { leaveAccount } from './account';
import { MAX_TRIES, type Action, type Session } from './flow';
import type { Frame } from './layout';
import { practicesThisWeek, type Notebook } from './notebook';
import { Page } from './Page';
import { Button, Icon, Paper, Quiet, Type } from './parts';
import type { Question } from './questions';
import { finalStory, type Story } from './story';
import { color, font, space } from './theme';

type Props = { s: Session; send: Dispatch<Action>; frame: Frame };

function Week({ done, goal }: { done: number; goal: number }) {
  const label = done >= goal ? `That’s your ${goal} for the week` : `${done} of ${goal} this week`;
  return (
    <View style={styles.week} accessible accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: goal }, (_, i) => (
          <View key={i} style={[styles.pip, i < done && { backgroundColor: color.ink }]} />
        ))}
      </View>
      <Type face="strong" size={16}>
        {label}
      </Type>
    </View>
  );
}

export function HomeTable({ frame, top, scroll, book, email, begin }: Props & {
  top: number;
  scroll: SharedValue<number>;
  book: Notebook;
  /** Null when nobody is signed in. */
  email: string | null;
  begin: (length: 1 | 2) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const onScroll = useAnimatedScrollHandler((event) => {
    scroll.set(event.contentOffset.y);
  });
  const latest = book.stories[0];
  return (
    <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
      <View style={{ height: top + 22 }} pointerEvents="none" />
      <View style={[styles.pad, { gap: 22, paddingBottom: frame.bottom + 16 }]}>
        <Button label="Start interview" onPress={() => begin(2)} />
        <Week done={practicesThisWeek(book, new Date())} goal={book.weeklyGoal} />
        {latest && (
          <View style={{ gap: 10, marginTop: 14 }}>
            <Type face="display" size={22} accessibilityRole="header">
              Your latest story
            </Type>
            <Paper style={{ gap: 6 }}>
              <Type face="display" size={21}>
                {latest.title}
              </Type>
              <Type size={16} ink={color.paperSoft} numberOfLines={3}>
                {latest.text}
              </Type>
            </Paper>
          </View>
        )}
        <View>
          <Quiet icon="zap" label="Short on time? Do one question" style={styles.start} onPress={() => begin(1)} />
          {email && (
            <Quiet
              icon="log-out"
              label="Sign out"
              hint={`Signed in as ${email}`}
              style={styles.start}
              onPress={async () => setProblem(await leaveAccount())}
            />
          )}
          {problem && <Type face="strong">{problem}</Type>}
        </View>
      </View>
    </Animated.ScrollView>
  );
}

export function JobTable({ s, send, frame }: Props) {
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.pad, { flexGrow: 1, paddingTop: 30, paddingBottom: frame.bottom + 16, gap: 18 }]}
      >
        <TextInput
          accessibilityLabel="Job title"
          autoFocus
          value={s.job}
          onChangeText={(value) => send({ type: 'job', value })}
          onSubmitEditing={() => send({ type: 'named' })}
          placeholder="Job title"
          placeholderTextColor={color.inkSoft}
          returnKeyType="next"
          autoCapitalize="words"
          selectionColor={color.room}
          style={styles.job}
        />
        <View style={{ flex: 1 }} />
        <Button label="Next" disabled={!s.job.trim()} onPress={() => send({ type: 'named' })} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function QuestionRow({ question, divided, onPress }: { question: Question; divided: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${question.topic}. ${question.spoken.text}`}
      accessibilityHint="Starts the interview"
      onPress={onPress}
      style={({ pressed }) => [styles.question, divided && styles.divided, pressed && { opacity: 0.6 }]}
    >
      <View style={{ flex: 1, gap: 4 }}>
        <Type face="display" size={23}>
          {question.topic}
        </Type>
        <Type size={16}>{question.spoken.text}</Type>
      </View>
      <Icon name="arrow-right" size={24} />
    </Pressable>
  );
}

export function PickTable({ s, send, frame, suggestions, pick }: Props & {
  suggestions: Question[];
  pick: (question: string) => void;
}) {
  return (
    <ScrollView contentContainerStyle={[styles.pad, { flexGrow: 1, paddingTop: 28, paddingBottom: frame.bottom + 10 }]}>
      <Type face="display" size={34} accessibilityRole="header">
        Pick one to start
      </Type>
      <View style={{ marginTop: 10 }}>
        {suggestions.map((question, i) => (
          <QuestionRow key={question.id} question={question} divided={i > 0} onPress={() => pick(question.id)} />
        ))}
      </View>
      <View style={{ flex: 1, minHeight: 12 }} />
      <Choice
        label="Interview length"
        value={s.length}
        options={[
          { value: 2, label: '2 questions, 5 min' },
          { value: 1, label: 'Just one' },
        ]}
        onChange={(value) => send({ type: 'length', value })}
      />
    </ScrollView>
  );
}

function Choice<T extends number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            style={[styles.choice, chosen && { backgroundColor: color.ink }]}
          >
            <Type face="strong" size={15} ink={chosen ? color.onRoom : color.ink} style={{ textAlign: 'center' }}>
              {option.label}
            </Type>
          </Pressable>
        );
      })}
    </View>
  );
}

function Problem({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <View style={{ gap: 14, flex: 1 }}>
      <View style={{ gap: 4 }}>
        <Type face="display" size={26} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
          {title}
        </Type>
        <Type size={16} maxFontSizeMultiplier={1.4}>
          {body}
        </Type>
      </View>
      <View style={{ flex: 1 }} />
      {children}
    </View>
  );
}

export function InterviewTable({ s, send, frame, speaking, finish }: Props & { speaking: boolean; finish: () => void }) {
  const pad = [styles.pad, { flex: 1, paddingTop: 22, paddingBottom: frame.bottom + 14 }];
  const answer = () => send({ type: 'answer' });
  if (s.trouble === 'mic')
    return (
      <View style={pad}>
        <Problem title="Your microphone is off" body="Turn it on for SpeakLab in Settings, then come back here.">
          <View>
            <Button label="Open Settings" onPress={() => Linking.openSettings().catch(() => {})} />
            <Quiet label="It’s on now" onPress={answer} style={{ marginBottom: -8 }} />
          </View>
        </Problem>
      </View>
    );
  if (s.trouble === 'unsent')
    return (
      <View style={pad}>
        <Problem title="That didn’t send" body="Your answer is safe on this phone. Check your connection and try again.">
          <Button label="Try again" onPress={() => send({ type: 'trouble', value: null })} />
        </Problem>
      </View>
    );
  if (s.beat === 'think' && !s.trouble)
    return (
      <View style={[pad, { justifyContent: 'center', alignItems: 'center' }]}>
        <View style={styles.saved}>
          <Icon name="check" size={20} />
          <Type face="strong" size={17}>
            Answer saved
          </Type>
        </View>
      </View>
    );
  if (s.beat === 'listen')
    return (
      <View style={pad}>
        <Type face="display" size={36} style={{ textAlign: 'center' }} maxFontSizeMultiplier={1.2}>
          Your turn
        </Type>
        <View style={{ flex: 1 }} />
        <Button label="I’m done" onPress={finish} />
      </View>
    );
  return (
    <View style={pad}>
      <Button
        label="Answer"
        icon="mic"
        hint={speaking ? 'Nia is still talking' : undefined}
        onPress={answer}
      />
    </View>
  );
}

export function CoachTable({ s, send, frame, story, next }: Props & { story: Story; next: () => void }) {
  const after = s.beat === 'cleared';
  const last = s.kept.length + 1 >= s.length;
  const onward = last ? 'Finish' : 'Next question';
  const canRetry = after ? !s.fixed && s.tries < MAX_TRIES : !!story.about && !s.dropped;
  const scroller = useRef<ScrollViewInstance>(null);
  const visible = useRef(0);
  const showMark = useCallback((bottom: number) => {
    const needed = bottom + 40 - visible.current;
    if (visible.current && needed > 0) scroller.current?.scrollTo({ y: needed, animated: false });
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scroller}
        onLayout={({ nativeEvent: { layout } }) => {
          visible.current = layout.height;
        }}
        contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 16, paddingBottom: 16 }}
      >
        <Page story={story} retried={after} dropped={s.dropped} onMark={showMark} size={frame.height < 720 ? 17 : 18} />
      </ScrollView>
      <View style={[styles.pad, styles.actions, { paddingBottom: frame.bottom + 4 }]}>
        {canRetry ? (
          <>
            <Button
              label={after ? 'Try once more' : story.retryLabel}
              icon="mic"
              onPress={() => send({ type: 'retry' })}
            />
            <View style={styles.pair}>
              {after ? <View /> : <Quiet label="That’s not right" onPress={() => send({ type: 'drop' })} />}
              <Quiet label={onward} onPress={next} />
            </View>
          </>
        ) : (
          <Button label={onward} onPress={next} />
        )}
      </View>
    </View>
  );
}

function KeptStory({ story, retried }: { story: Story; retried: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={story.title}
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((on) => !on)}
    >
      <Paper style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <Type face="display" size={22} style={{ flex: 1 }}>
            {story.title}
          </Type>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={22} />
        </View>
        <Type size={16} ink={color.paperSoft} numberOfLines={open ? undefined : 2}>
          {finalStory(story, retried).join(' ')}
        </Type>
      </Paper>
    </Pressable>
  );
}

export function EndTable({ s, send, frame, book }: Props & { book: Notebook }) {
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 28, paddingBottom: 20, gap: 12 }}>
        <Type face="display" size={34} style={{ paddingHorizontal: 12, marginBottom: 6 }} accessibilityRole="header">
          {s.kept.length > 1 ? 'Two stories to\ntake with you' : 'One story to\ntake with you'}
        </Type>
        {s.kept.map(({ story, retried }) => (
          <KeptStory key={story.id} story={story} retried={retried} />
        ))}
      </ScrollView>
      <View style={[styles.pad, styles.actions, { paddingBottom: frame.bottom + 4, gap: 4 }]}>
        <View style={{ marginBottom: 14 }}>
          <Week done={practicesThisWeek(book, new Date())} goal={book.weeklyGoal} />
        </View>
        <Button label="Done" onPress={() => send({ type: 'leave' })} />
        <Quiet label="Practice another" onPress={() => send({ type: 'again' })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: space.gutter },
  week: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  pip: { width: 18, height: 18, borderRadius: 9, borderWidth: 2.5, borderColor: color.ink },
  start: { alignSelf: 'flex-start' },
  job: {
    fontFamily: font.display,
    fontSize: 32,
    color: color.ink,
    minHeight: 60,
    paddingVertical: 8,
    borderBottomWidth: 3,
    borderColor: color.ink,
    // The thick underline and cursor already show focus.
    outlineWidth: 0,
  },
  question: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15 },
  divided: { borderTopWidth: 2, borderColor: color.tableEdge },
  choices: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 28, backgroundColor: color.tableEdge },
  choice: { flex: 1, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: space.button },
  actions: { paddingTop: 10, backgroundColor: color.table },
  pair: { flexDirection: 'row', justifyContent: 'space-between' },
});
