import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { niaSize, TOP_BAR, type Frame } from './layout';
import { IconButton, Type } from './parts';
import { NiaFigure } from './Stage';
import { color, space } from './theme';

const HEADER = 118;

/**
 * A screen outside the interview: the same table, with Nia sitting at the far side of it.
 * The header is her side, so it holds what she would say. Everything of yours goes on the table.
 */
export function TableScreen({
  title,
  happy = false,
  footer,
  children,
}: {
  title: string;
  happy?: boolean;
  /** Stays at the bottom while the rest scrolls. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const frame: Frame = {
    width: Math.min(window.width, 480),
    height: window.height,
    top: Math.max(insets.top, 10),
    bottom: Math.max(insets.bottom, 14),
  };
  const edge = frame.top + TOP_BAR + HEADER;
  // Show her from hair to collar above the table.
  const scale = (HEADER + 16) / (niaSize(frame).height * 0.68);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/nia'));
  return (
    <View style={styles.room}>
      <StatusBar style="light" />
      <View style={[styles.column, { width: frame.width }]}>
        <NiaFigure
          at={{ centerX: frame.width - 84, top: edge - HEADER - 20, scale }}
          frame={frame}
          mouth={happy ? 'smile' : 'rest'}
          gaze="you"
          speaking={false}
          still={still}
          frozen={false}
          happy={happy}
          label="Nia"
        />
        <View style={[styles.title, { height: edge, width: frame.width - 168 }]} pointerEvents="none">
          <Type face="display" size={32} ink={color.onRoom} accessibilityRole="header" maxFontSizeMultiplier={1.2}>
            {title}
          </Type>
        </View>
        <View style={[styles.back, { top: frame.top }]}>
          <IconButton label="Back" icon="arrow-left" onPress={back} />
        </View>
        <View style={[styles.table, { top: edge }]}>
          <View style={styles.edge} />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                flexGrow: 1,
                paddingHorizontal: space.gutter,
                paddingTop: 24,
                paddingBottom: footer ? 20 : frame.bottom + 20,
              }}
            >
              {children}
            </ScrollView>
            {footer && (
              <View style={{ paddingHorizontal: space.gutter, paddingTop: 10, paddingBottom: frame.bottom + 4 }}>
                {footer}
              </View>
            )}
          </KeyboardAvoidingView>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  room: { flex: 1, backgroundColor: color.room, overflow: 'hidden' },
  column: { flex: 1, alignSelf: 'center', overflow: 'hidden' },
  title: { position: 'absolute', top: 0, left: space.gutter, justifyContent: 'flex-end', paddingBottom: 18 },
  back: { position: 'absolute', left: 12 },
  table: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.table },
  edge: { height: 8, backgroundColor: color.tableEdge },
});
