import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { auth } from '@/firebase/config';
import { isAnalysisResult } from './analysis-result';
import {
  createLocalSessionHistorySource,
  type AudioFileStore,
  type SessionHistorySource,
} from './session-history-store';

const HISTORY_AUDIO_DIRECTORY = 'speaklab-history';

function createExpoAudioFileStore(): AudioFileStore {
  return {
    async saveAudio(sourceUri, sessionId) {
      if (!sourceUri || sourceUri.startsWith('blob:')) return null;
      try {
        const dir = new Directory(Paths.document, HISTORY_AUDIO_DIRECTORY);
        dir.create({ intermediates: true, idempotent: true });
        const src = new File(sourceUri);
        const dst = new File(dir, `${sessionId}.m4a`);
        if (dst.exists) dst.delete();
        src.copy(dst);
        return dst.uri;
      } catch {
        return null;
      }
    },

    async checkAudio(uri) {
      if (!uri) return { status: 'unavailable', reason: 'not-saved' };
      try {
        const file = new File(uri);
        return file.exists
          ? { status: 'available', uri }
          : { status: 'unavailable', reason: 'expired' };
      } catch {
        return { status: 'unavailable', reason: 'expired' };
      }
    },

    async deleteAudio(uri) {
      if (!uri) return;
      try {
        const file = new File(uri);
        if (file.exists) file.delete();
      } catch {
        // Ignore cleanup errors for already-removed files.
      }
    },
  };
}

/**
 * Local (on-device) history for the signed-in user. This stands in for backend
 * persistence (SL-12) until it exists; screens only depend on SessionHistorySource.
 */
export function getCurrentUserHistorySource(): SessionHistorySource {
  const userId = auth.currentUser?.uid;
  // Screens using history sit behind Stack.Protected, so this only trips during sign-out races.
  if (!userId) throw new Error('Sign in to view your interview history.');
  return getSessionHistorySource(userId);
}

function getSessionHistorySource(userId: string): SessionHistorySource {
  return createLocalSessionHistorySource({
    userId,
    storage: AsyncStorage,
    audioStore: createExpoAudioFileStore(),
    isAnalysisResult,
  });
}
