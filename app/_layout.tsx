import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';
import { auth } from '@/firebase/config';
import { useColorScheme } from '@/hooks/use-color-scheme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View, Alert } from 'react-native';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';

export const unstable_settings = { anchor: '(tabs)' };
/** Development only. Set `EXPO_PUBLIC_OPEN_ON=/nia` in `.env` to open the app on a preview screen. */
const OPEN_ON = __DEV__ ? process.env.EXPO_PUBLIC_OPEN_ON : undefined;
export interface AuthContextType { user: User | null; logout: () => void; }
const AuthContext = React.createContext<AuthContextType | undefined>(undefined);

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [user, setUser] = useState<User | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => onAuthStateChanged(auth, firebaseUser => {
    setUser(firebaseUser);
    setIsLoaded(true);
  }), []);

  // Expo Go drops a link's path while sign-in loads, so a local preview can name its start screen instead.
  const router = useRouter();
  useEffect(() => {
    if (isLoaded && OPEN_ON) router.replace(OPEN_ON as Href);
  }, [isLoaded, router]);

  const logout = () => {
    signOut(auth).catch(() => Alert.alert('Could not sign out', 'Please try again.'));
  };
  if (!isLoaded) {
    return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}><ActivityIndicator /></View>;
  }

  return (
    <AuthContext.Provider value={{ user, logout }}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Protected guard={!!user}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="session/[id]" options={{ title: 'Session Detail' }} />
            <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={!user}>
            <Stack.Screen name="login" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={!user}>
            <Stack.Screen name="signup" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Screen name="nia" options={{ headerShown: false }} />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </AuthContext.Provider>
  );
}
