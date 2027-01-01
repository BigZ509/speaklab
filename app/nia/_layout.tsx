import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { Gabarito_700Bold } from '@expo-google-fonts/gabarito/700Bold';
import { useFonts } from 'expo-font';
import { Redirect, Stack } from 'expo-router';
import { View } from 'react-native';
import { color } from '@/components/nia/theme';
import { NotebookProvider } from '@/components/nia/use-notebook';

/** The new app. Development only until it replaces the current screens. */
export default function NiaLayout() {
  const [fontsReady] = useFonts({ Figtree_500Medium, Figtree_700Bold, Gabarito_700Bold });
  if (!__DEV__) return <Redirect href="/login" />;
  if (!fontsReady) return <View style={{ flex: 1, backgroundColor: color.room }} />;
  return (
    <NotebookProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.room } }} />
    </NotebookProvider>
  );
}
