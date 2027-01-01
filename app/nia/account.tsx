import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { createAccount, resetPassword, signIn } from '@/components/nia/account';
import { Field } from '@/components/nia/Field';
import { Button, Icon, Quiet, Type } from '@/components/nia/parts';
import { TableScreen } from '@/components/nia/TableScreen';
import { color } from '@/components/nia/theme';
import { useNotebook } from '@/components/nia/use-notebook';

export default function Account() {
  const router = useRouter();
  const { user } = useNotebook();
  const [joining, setJoining] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (user) router.dismissTo('/nia');
  }, [router, user]);

  const run = async (action: () => Promise<string | null>, done: string | null = null) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setMessage((await action()) ?? done);
    setBusy(false);
  };
  const submit = () => {
    if (joining && !name.trim()) return setMessage('Enter your name.');
    if (joining && !adult) return setMessage('SpeakLab is for people 18 and over.');
    return run(() => (joining ? createAccount(name, email, password) : signIn(email, password)));
  };
  const forgot = () =>
    email.trim()
      ? run(() => resetPassword(email), 'If that email has an account, a reset link is on its way.')
      : setMessage('Enter your email first.');

  return (
    <TableScreen
      title={joining ? 'Nice to meet you' : 'Good to see you'}
      happy={joining}
      footer={
        <View>
          {message && (
            <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.message}>
              <Type face="strong" size={16}>
                {message}
              </Type>
            </View>
          )}
          <Button label={busy ? 'One moment…' : joining ? 'Create account' : 'Sign in'} disabled={busy} onPress={submit} />
          <Quiet
            label={joining ? 'I have an account' : 'I’m new here'}
            onPress={() => {
              setJoining((on) => !on);
              setMessage(null);
            }}
          />
        </View>
      }
    >
      <View style={{ gap: 18 }}>
        {joining && (
          <Field label="Name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" autoCapitalize="words" returnKeyType="next" />
        )}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          keyboardType="email-address"
          returnKeyType="next"
        />
        <Field
          label="Password"
          secret
          value={password}
          onChangeText={setPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={joining ? 'new-password' : 'current-password'}
          textContentType={joining ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {joining ? (
          <>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel="I’m 18 or older"
              accessibilityState={{ checked: adult }}
              onPress={() => setAdult((on) => !on)}
              style={styles.check}
            >
              <View style={[styles.box, adult && { backgroundColor: color.ink }]}>
                {adult && <Icon name="check" size={18} ink={color.onRoom} />}
              </View>
              <Type face="strong">I’m 18 or older</Type>
            </Pressable>
            <Type size={15} ink={color.inkSoft}>
              When you practice, your recording goes to an outside AI service that turns it into text. The
              recording and your stories are kept on this phone.
            </Type>
          </>
        ) : (
          <Quiet label="Forgot your password?" onPress={forgot} style={{ alignSelf: 'flex-start' }} />
        )}
      </View>
    </TableScreen>
  );
}

const styles = StyleSheet.create({
  message: { paddingBottom: 12 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  box: { width: 28, height: 28, borderRadius: 7, borderWidth: 2.5, borderColor: color.ink, alignItems: 'center', justifyContent: 'center' },
});
