import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, Type } from './parts';
import { color, font } from './theme';

/** A line to write on. The label stays visible while typing. */
export function Field({ label, secret, ...props }: TextInputProps & { label: string; secret?: boolean }) {
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <Type face="strong" size={15} ink={color.inkSoft}>
        {label}
      </Type>
      <View style={[styles.line, focused && { borderBottomWidth: 4, paddingBottom: 0 }]}>
        <TextInput
          {...props}
          accessibilityLabel={label}
          secureTextEntry={secret && !shown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          selectionColor={color.room}
          placeholderTextColor={color.inkSoft}
          style={styles.input}
        />
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide password' : 'Show password'}
            onPress={() => setShown((on) => !on)}
            style={styles.eye}
          >
            <Icon name={shown ? 'eye-off' : 'eye'} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2.5, paddingBottom: 1.5, borderColor: color.ink },
  input: { flex: 1, fontFamily: font.strong, fontSize: 21, color: color.ink, minHeight: 48, outlineWidth: 0 },
  eye: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
