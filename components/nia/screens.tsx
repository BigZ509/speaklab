import { useCallback, useRef, useState, type Dispatch } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedScrollHandler, type SharedValue } from 'react-native-reanimated';
import { WEEKLY_GOAL, type Action, type Session, type Trouble } from './flow';
import type { Frame } from './layout';
import { Page } from './Page';
import { Button, Icon, Paper, Quiet, Type } from './parts';
import { finalStory, stories, type Story } from './stories';
import { color, font, space } from './theme';

type Props = { s: Session; send: Dispatch<Action>; frame: Frame };

function Week({ done }: { done: number }) {
  const label = done >= WEEKLY_GOAL ? 'That’s your 3 for the week' : `${done} of ${WEEKLY_GOAL} this week`;
  return (
    <View style={styles.week} accessible accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: WEEKLY_GOAL }, (_, i) => (
          <View key={i} style={[styles.pip, i < done && { backgroundColor: color.ink }]} />
        ))}
      </View>
      <Type face="strong" size={16}>
        {label}
      </Type>
    </View>
  );
}

const troubles: { value: Trouble; label: string }[] = [
  { value: 'mic', label: 'Microphone off' },
  { value: 'quiet', label: 'Long silence' },
  { value: 'offline', label: 'No internet' },
];

export function HomeTable({ s, send, frame, top, scroll }: Props & { top: number; scroll: SharedValue<number> }) {
  const onScroll = useAnimatedScrollHandler((event) => {
    scroll.set(event.contentOffset.y);
  });
  return (
    <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false}>
      <View style={{ height: top + 22 }} pointerEvents="none" />
      <View style={[styles.pad, { gap: 22, paddingBottom: frame.bottom + 16 }]}>
        <Button label="Start interview" onPress={() => send({ type: 'start' })} />
        <Week done={s.practices} />
        <View style={{ gap: 10, marginTop: 14 }}>
          <Type face="display" size={22} accessibilityRole="header">
            Your latest story
          </Type>
          <Paper style={{ gap: 6 }}>
            <Type face="display" size={21}>
              The launch that moved up a week
            </Type>
            <Type size={16} ink={color.paperSoft}>
              We launched on time, and all twelve pilot customers got access that Friday.
            </Type>
          </Paper>
        </View>
        <Quiet
          icon="zap"
          label="Short on time? Do one question"
          style={{ alignSelf: 'flex-start' }}
          onPress={() => {
            send({ type: 'length', value: 1 });
            send({ type: 'start' });
          }}
        />
        <Type size={14} ink={color.inkSoft}>
          Design preview. Answers are samples and nothing is recorded. See a problem screen:
        </Type>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: -18 }}>
          {troubles.map(({ value, label }) => (
            <Quiet key={value} label={label} onPress={() => send({ type: 'show', value })} />
          ))}
        </View>
      </View>
    </Animated.ScrollView>
  );
}

export function JobTable({ s, send, frame }: Props) {
  const [adding, setAdding] = useState(false);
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
        {adding ? (
          <TextInput
            accessibilityLabel="Job post"
            multiline
            autoFocus
            placeholder="Paste the job post here"
            placeholderTextColor={color.paperSoft}
            selectionColor={color.room}
            style={styles.post}
          />
        ) : (
          <Quiet
            icon="plus"
            label="Add the job post"
            hint="Optional"
            style={{ alignSelf: 'flex-start' }}
            onPress={() => setAdding(true)}
          />
        )}
        <View style={{ flex: 1 }} />
        <Button label="Next" disabled={!s.job.trim()} onPress={() => send({ type: 'named' })} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function PickTable({ s, send, frame }: Props) {
  return (
    <ScrollView contentContainerStyle={[styles.pad, { flexGrow: 1, paddingTop: 28, paddingBottom: frame.bottom + 10 }]}>
      <Type face="display" size={34} accessibilityRole="header">
        Pick one to start
      </Type>
      <View style={{ marginTop: 10 }}>
        {stories.map((story, i) => (
          <Pressable
            key={story.topic}
            accessibilityRole="button"
            accessibilityLabel={`${story.topic}. ${story.question.text}`}
            accessibilityHint="Starts the interview"
            onPress={() => send({ type: 'pick', story: i })}
            style={({ pressed }) => [styles.question, i > 0 && styles.divided, pressed && { opacity: 0.6 }]}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <Type face="display" size={23}>
                {story.topic}
              </Type>
              <Type size={16}>{story.question.text}</Type>
            </View>
            <Icon name="arrow-right" size={24} />
          </Pressable>
        ))}
      </View>
      <View style={{ flex: 1, minHeight: 12 }} />
      <View style={styles.lengths} accessibilityRole="radiogroup">
        {([2, 1] as const).map((value) => (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: s.length === value }}
            onPress={() => send({ type: 'length', value })}
            style={[styles.length, s.length === value && { backgroundColor: color.ink }]}
          >
            <Type face="strong" size={15} ink={s.length === value ? color.onRoom : color.ink} style={{ textAlign: 'center' }}>
              {value === 2 ? '2 questions, 5 min' : 'Just one'}
            </Type>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

function Problem({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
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

export function InterviewTable({ s, send, frame, speaking }: Props & { speaking: boolean }) {
  const pad = [styles.pad, { flex: 1, paddingTop: 22, paddingBottom: frame.bottom + 14 }];
  if (s.trouble === 'mic')
    return (
      <View style={pad}>
        <Problem title="Your microphone is off" body="Turn it on for SpeakLab in Settings. Your place is saved.">
          <View>
            <Button label="Open Settings" onPress={() => Linking.openSettings().catch(() => {})} />
            <Quiet label="It’s on now" onPress={() => send({ type: 'answer' })} style={{ marginBottom: -8 }} />
          </View>
        </Problem>
      </View>
    );
  if (s.trouble === 'offline')
    return (
      <View style={pad}>
        <Problem title="You’re offline" body="Your answer is safe on this phone. Nia will hear it once you’re back online.">
          <Button label="Try again" onPress={() => send({ type: 'trouble', value: null })} />
        </Problem>
      </View>
    );
  if (s.beat === 'think')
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
        <Button label="I’m done" onPress={() => send({ type: 'done' })} />
      </View>
    );
  return (
    <View style={pad}>
      <Button
        label="Answer"
        icon="mic"
        hint={speaking ? 'Nia is still talking' : undefined}
        onPress={() => send({ type: 'answer' })}
      />
    </View>
  );
}

export function CoachTable({ s, send, frame, story }: Props & { story: Story }) {
  const retried = s.beat === 'cleared';
  const last = s.kept.length + 1 >= s.length;
  const onward = last ? 'Finish' : 'Next question';
  const settled = retried || s.dropped;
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
        <Page story={story} retried={retried} dropped={s.dropped} onMark={showMark} size={frame.height < 720 ? 17 : 18} />
      </ScrollView>
      <View style={[styles.pad, styles.actions, { paddingBottom: frame.bottom + 4 }]}>
        <Button
          label={settled ? onward : story.retryLabel}
          icon={settled ? undefined : 'mic'}
          onPress={() => send({ type: settled ? 'next' : 'retry' })}
        />
        {!settled && (
          <View style={styles.pair}>
            <Quiet label="That’s not right" onPress={() => send({ type: 'drop' })} />
            <Quiet label={onward} onPress={() => send({ type: 'next' })} />
          </View>
        )}
      </View>
    </View>
  );
}

function SavedStory({ story, retried }: { story: Story; retried: boolean }) {
  const [open, setOpen] = useState(false);
  const text = finalStory(story, retried).join(' ');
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
          {text}
        </Type>
      </Paper>
    </Pressable>
  );
}

export function EndTable({ s, send, frame }: Props) {
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 28, paddingBottom: 20, gap: 12 }}>
        <Type face="display" size={34} style={{ paddingHorizontal: 12, marginBottom: 6 }} accessibilityRole="header">
          {s.kept.length > 1 ? 'Two stories to\ntake with you' : 'One story to\ntake with you'}
        </Type>
        {s.kept.map(({ story, retried }) => (
          <SavedStory key={story} story={stories[story]} retried={retried} />
        ))}
      </ScrollView>
      <View style={[styles.pad, styles.actions, { paddingBottom: frame.bottom + 4, gap: 4 }]}>
        <View style={{ marginBottom: 14 }}>
          <Week done={s.practices} />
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
  post: {
    fontFamily: font.body,
    fontSize: 16,
    lineHeight: 23,
    color: color.ink,
    backgroundColor: color.paper,
    borderRadius: 10,
    minHeight: 130,
    padding: 16,
    textAlignVertical: 'top',
  },
  question: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 15 },
  divided: { borderTopWidth: 2, borderColor: color.tableEdge },
  lengths: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 28, backgroundColor: color.tableEdge },
  length: { flex: 1, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: space.button },
  actions: { paddingTop: 10, backgroundColor: color.table },
  pair: { flexDirection: 'row', justifyContent: 'space-between' },
});
