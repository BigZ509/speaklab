import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextProps, type ViewStyle } from 'react-native';
import { color, font, space } from './theme';

export type IconName = ComponentProps<typeof Feather>['name'];

export function Type({
  size = 17,
  face = 'body',
  ink = color.ink,
  style,
  ...props
}: TextProps & { size?: number; face?: keyof typeof font; ink?: string }) {
  const ratio = face === 'display' ? (size > 28 ? 1.06 : 1.16) : 1.42;
  return (
    <Text
      {...props}
      style={[
        {
          fontFamily: font[face],
          fontSize: size,
          lineHeight: Math.round(size * ratio),
          color: ink,
          letterSpacing: face === 'display' ? size * -0.012 : 0,
        },
        style,
      ]}
    />
  );
}

export function Icon({ name, size = 20, ink = color.ink }: { name: IconName; size?: number; ink?: string }) {
  return <Feather name={name} size={size} color={ink} accessible={false} aria-hidden />;
}

type TapProps = { label: string; onPress: () => void; hint?: string; selected?: boolean; disabled?: boolean };

/** The one main action on a screen. */
export function Button({ label, onPress, hint, disabled, icon }: TapProps & { icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        pressed && { transform: [{ scale: 0.97 }] },
        disabled && { opacity: 0.45 },
      ]}
    >
      {icon && <Icon name={icon} ink={color.onRoom} size={22} />}
      <Type face="display" size={22} ink={color.onRoom} maxFontSizeMultiplier={1.5}>
        {label}
      </Type>
    </Pressable>
  );
}

/** A secondary action. Plain words, full touch height. */
export function Quiet({ label, onPress, hint, selected, icon, ink = color.ink, style }: TapProps & {
  icon?: IconName;
  ink?: string;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.quiet, pressed && { opacity: 0.6 }, style]}
    >
      {icon && <Icon name={icon} size={17} ink={ink} />}
      <Type face="strong" size={16} ink={ink} maxFontSizeMultiplier={1.6}>
        {label}
      </Type>
    </Pressable>
  );
}

export function IconButton({ label, icon, onPress }: TapProps & { icon: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={25} ink={color.onRoom} />
    </Pressable>
  );
}

/** A sheet of the candidate's own words, lying on the table. */
export function Paper({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.paper, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: space.button,
    borderRadius: space.button / 2,
    paddingHorizontal: 28,
    paddingVertical: 14,
    backgroundColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  quiet: {
    minHeight: space.touch,
    minWidth: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  icon: { width: space.touch, height: space.touch, alignItems: 'center', justifyContent: 'center' },
  paper: { backgroundColor: color.paper, borderRadius: 10, padding: 20 },
});
