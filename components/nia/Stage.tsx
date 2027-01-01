import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { niaSize, type Frame, type Place } from './layout';
import { NiaBody, NiaHead, type Gaze, type Mouth } from './Nia';
import { color, motion } from './theme';

const ease = Easing.bezier(0.3, 0, 0.1, 1);

function useGlide(target: number, still: boolean) {
  const value = useSharedValue(target);
  useEffect(() => {
    value.set(still ? target : withTiming(target, { duration: motion.move, easing: ease }));
  }, [still, target, value]);
  return value;
}

/**
 * Blinks every few seconds. A blink stays on with Reduce Motion, which is about
 * things sliding and zooming, not small changes in place.
 */
function useBlink(frozen: boolean) {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (frozen) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        setClosed(true);
        timer = setTimeout(() => {
          setClosed(false);
          wait();
        }, 130);
      }, 2400 + Math.random() * 2600);
    };
    wait();
    return () => clearTimeout(timer);
  }, [frozen]);
  return closed;
}

export function NiaFigure({
  at,
  frame,
  mouth,
  gaze,
  speaking,
  still,
  frozen,
  happy,
  label,
}: {
  /** A design-review snapshot: nothing moves at all. */
  frozen: boolean;
  happy: boolean;
  at: Place['nia'];
  frame: Frame;
  mouth: Mouth;
  gaze: Gaze;
  speaking: boolean;
  still: boolean;
  label: string;
}) {
  const size = niaSize(frame);
  const closed = useBlink(frozen);
  const x = useGlide(at.centerX - size.width / 2, still);
  // Transforms scale around the middle, so shift up by the height that scaling removes.
  const y = useGlide(at.top - (size.height * (1 - at.scale)) / 2, still);
  const scale = useGlide(at.scale, still);
  const breath = useSharedValue(0);
  const tilt = useSharedValue(0);

  useEffect(() => {
    if (still) return;
    breath.set(withRepeat(withTiming(1, { duration: 2100, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [breath, still]);

  // Her head moves while she talks. While the candidate talks she stays nearly still.
  useEffect(() => {
    if (still || !speaking) {
      tilt.set(withTiming(gaze === 'away' ? -2.5 : gaze === 'down' ? 1.5 : 0, { duration: still ? 0 : 400 }));
      return;
    }
    tilt.set(
      withRepeat(
        withSequence(
          withTiming(2.2, { duration: 620, easing: Easing.inOut(Easing.quad) }),
          withTiming(-1.4, { duration: 760, easing: Easing.inOut(Easing.quad) }),
          withTiming(0.6, { duration: 540, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        true,
      ),
    );
  }, [gaze, speaking, still, tilt]);

  const seat = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));
  const body = useAnimatedStyle(() => ({ transform: [{ translateY: breath.get() * -2 }] }));
  const head = useAnimatedStyle(() => ({
    transform: [{ translateY: breath.get() * -3.5 }, { rotate: `${tilt.get()}deg` }],
  }));
  return (
    <Animated.View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      pointerEvents="none"
      style={[styles.figure, size, seat]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, body]}>
        <NiaBody />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.neck, head]}>
        <NiaHead mouth={mouth} gaze={gaze} closed={closed} happy={happy} />
      </Animated.View>
    </Animated.View>
  );
}

const WAVE = 64;

/** Sample loudness, shaped like speech: bursts of syllables with pauses between phrases. */
function sampleLevel(seconds: number) {
  const phrase = Math.max(0, Math.sin(seconds * 1.15) + 0.55);
  const syllable = 0.55 + 0.45 * Math.sin(seconds * 9.5) * Math.sin(seconds * 3.7);
  return Math.min(1, phrase * syllable);
}

function wave(width: number, seconds: number, level: number, offset: number) {
  const step = width / 24;
  const at = (x: number) => {
    const p = x / width;
    const swell = Math.sin(p * Math.PI);
    return (
      WAVE - 10 + offset -
      swell * level * (20 + 22 * Math.sin(p * 9 + seconds * 3.2) * Math.cos(p * 5 - seconds * 2.1))
    );
  };
  let d = `M0 ${WAVE + 2} L0 ${at(0).toFixed(1)}`;
  for (let i = 1; i <= 24; i += 1) d += ` L${(i * step).toFixed(1)} ${at(i * step).toFixed(1)}`;
  return `${d} L${width} ${WAVE + 2} Z`;
}

/**
 * The table's edge. It is flat until the candidate talks, then it moves with their voice.
 * With Reduce Motion it keeps one shape and only rises and falls, because it also shows that
 * the microphone is hearing them.
 */
function Edge({
  width,
  live,
  still,
  frozen,
  loudness,
}: {
  width: number;
  live: boolean;
  still: boolean;
  frozen: boolean;
  loudness?: (seconds: number) => number;
}) {
  const [now, setNow] = useState({ seconds: 1.2, level: 0 });
  const moving = live && !frozen && (!still || !!loudness);
  useEffect(() => {
    if (!moving) return;
    const began = Date.now();
    let level = 0;
    const timer = setInterval(() => {
      const seconds = (Date.now() - began) / 1000;
      const heard = loudness ? loudness(seconds) : sampleLevel(seconds);
      // Rise quickly with a word, settle slowly after it.
      level += (heard - level) * (heard > level ? 0.45 : 0.14);
      setNow({ seconds: still ? 1.2 : seconds, level });
    }, 33);
    return () => clearInterval(timer);
  }, [loudness, moving, still]);
  const level = moving ? now.level : live ? 0.5 : 0;
  return (
    <Svg width={width} height={WAVE} style={styles.edge}>
      <Path d={wave(width, now.seconds + 0.5, level * 1.25, 0)} fill={color.tableEdge} />
      <Path d={wave(width, now.seconds, level, 9)} fill={color.table} />
    </Svg>
  );
}

export function Table({
  top,
  frame,
  live,
  still,
  scroll,
  frozen,
  loudness,
  children,
}: {
  frozen: boolean;
  /** The microphone's level. Left out in design review, which has no microphone. */
  loudness?: () => number;
  top: number;
  frame: Frame;
  live: boolean;
  still: boolean;
  scroll: SharedValue<number>;
  children?: ReactNode;
}) {
  const y = useGlide(top, still);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() - scroll.get() }] }));
  return (
    <Animated.View pointerEvents="box-none" style={[styles.table, { height: frame.height + 400 }, slide]}>
      <Edge width={frame.width} live={live} still={still} frozen={frozen} loudness={loudness} />
      {children}
    </Animated.View>
  );
}

/** A lighter shape on the wall, so her hair reads clearly against the room. */
export function Wall({ frame }: { frame: Frame }) {
  const size = frame.width * 1.34;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.wall,
        { width: size, height: size, borderRadius: size / 2, left: (frame.width - size) / 2, top: frame.height * 0.27 },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  figure: { position: 'absolute', left: 0, top: 0 },
  neck: { transformOrigin: '50% 68%' },
  edge: { position: 'absolute', top: -WAVE + 10, left: 0 },
  table: { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: color.table },
  wall: { position: 'absolute', backgroundColor: color.roomLight },
});
