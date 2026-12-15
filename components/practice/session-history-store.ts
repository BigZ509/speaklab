import type { AnalysisResult } from './analysis-result';
import type { InterviewSession, SessionAudio } from './session-history';

export const HISTORY_ENVELOPE_VERSION = 1;
export const DEFAULT_MAX_SESSIONS = 50;

export type SessionHistoryStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

export type AudioFileStore = {
  saveAudio: (sourceUri: string, sessionId: string) => Promise<string | null>;
  checkAudio: (uri: string | null) => Promise<SessionAudio>;
  deleteAudio: (uri: string | null) => Promise<void>;
};

export type LoadedSessionEntry =
  | { kind: 'valid'; session: InterviewSession; audio: SessionAudio }
  | { kind: 'corrupt'; id: string; recordedAt: string | null };

export type ValidSessionEntry = Extract<LoadedSessionEntry, { kind: 'valid' }>;

export const isValidEntry = (entry: LoadedSessionEntry): entry is ValidSessionEntry =>
  entry.kind === 'valid';

export type SessionHistoryLoadResult = {
  entries: LoadedSessionEntry[];
};

export type SaveSessionInput = {
  id: string;
  questionId: string;
  questionText: string;
  recordedAt: string;
  durationSeconds: number | null;
  sourceAudioUri: string | null;
  analysis: AnalysisResult;
};

export interface SessionHistorySource {
  loadAll: () => Promise<SessionHistoryLoadResult>;
  /** Throws SessionHistoryReadError rather than overwrite history it cannot read. */
  save: (input: SaveSessionInput) => Promise<InterviewSession>;
  /** Returns false when the session was already gone. */
  remove: (id: string) => Promise<boolean>;
  /** Recovery for unreadable history: drops every saved session and any audio it can still find. */
  clearAll: () => Promise<void>;
}

/** The saved history exists but cannot be understood (bad JSON or an unknown format version). */
export class SessionHistoryReadError extends Error {
  constructor(message = 'Could not read saved interview history.') {
    super(message);
    this.name = 'SessionHistoryReadError';
  }
}

/** User-facing message for a failed history read or write. */
export function historyErrorMessage(error: unknown, fallback = 'Could not load saved interview history.'): string {
  return error instanceof SessionHistoryReadError ? error.message : fallback;
}

export function historyStorageKey(userId: string): string {
  return `speaklab:history:v${HISTORY_ENVELOPE_VERSION}:${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidStoredSession(
  raw: unknown,
  isAnalysisResult: (value: unknown) => value is AnalysisResult,
): raw is InterviewSession {
  if (!isRecord(raw)) return false;
  return (
    typeof raw.id === 'string' && raw.id.length > 0 &&
    typeof raw.questionId === 'string' && raw.questionId.length > 0 &&
    typeof raw.questionText === 'string' &&
    typeof raw.recordedAt === 'string' && Number.isFinite(Date.parse(raw.recordedAt)) &&
    (raw.durationSeconds === null || (typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds) && raw.durationSeconds >= 0)) &&
    (raw.audioUri === null || typeof raw.audioUri === 'string') &&
    isAnalysisResult(raw.analysis)
  );
}

export function createLocalSessionHistorySource({
  userId,
  storage,
  audioStore,
  isAnalysisResult,
  maxSessions = DEFAULT_MAX_SESSIONS,
}: {
  userId: string;
  storage: SessionHistoryStorage;
  audioStore: AudioFileStore;
  isAnalysisResult: (value: unknown) => value is AnalysisResult;
  maxSessions?: number;
}): SessionHistorySource {
  const key = historyStorageKey(userId);

  async function readRawSessions(): Promise<unknown[]> {
    const raw = await storage.getItem(key);
    if (raw === null) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SessionHistoryReadError('Saved history data is not valid JSON.');
    }
    if (!isRecord(parsed) || parsed.version !== HISTORY_ENVELOPE_VERSION || !Array.isArray(parsed.sessions)) {
      throw new SessionHistoryReadError('Saved history format is unsupported.');
    }
    return parsed.sessions;
  }

  async function writeRawSessions(sessions: unknown[]): Promise<void> {
    await storage.setItem(key, JSON.stringify({ version: HISTORY_ENVELOPE_VERSION, sessions }));
  }

  async function loadAll(): Promise<SessionHistoryLoadResult> {
    const rawList = await readRawSessions();
    const entries: LoadedSessionEntry[] = await Promise.all(
      rawList.map(async (item, index): Promise<LoadedSessionEntry> => {
        if (isValidStoredSession(item, isAnalysisResult)) {
          const audio = await audioStore.checkAudio(item.audioUri);
          return { kind: 'valid', session: item, audio };
        }
        const fallbackId = isRecord(item) && typeof item.id === 'string' ? item.id : `corrupt-${index}`;
        const recordedAt = isRecord(item) && typeof item.recordedAt === 'string' ? item.recordedAt : null;
        return { kind: 'corrupt', id: fallbackId, recordedAt };
      }),
    );
    return { entries };
  }

  async function save(input: SaveSessionInput): Promise<InterviewSession> {
    // Deliberately not caught: writing over an envelope we cannot read would erase it.
    const existing = await readRawSessions();

    const duplicate = existing.find(
      (item): item is InterviewSession => isValidStoredSession(item, isAnalysisResult) && item.id === input.id,
    );
    if (duplicate) return duplicate;

    const durableUri = input.sourceAudioUri
      ? await audioStore.saveAudio(input.sourceAudioUri, input.id)
      : null;

    const session: InterviewSession = {
      id: input.id,
      questionId: input.questionId,
      questionText: input.questionText,
      recordedAt: input.recordedAt,
      durationSeconds: input.durationSeconds,
      audioUri: durableUri,
      analysis: input.analysis,
    };

    const updated = [session, ...existing];
    await writeRawSessions(updated.slice(0, maxSessions));
    for (const evicted of updated.slice(maxSessions)) {
      await audioStore.deleteAudio(audioUriOf(evicted));
    }
    return session;
  }

  async function remove(id: string): Promise<boolean> {
    const existing = await readRawSessions();
    const target = existing.find(item => isRecord(item) && item.id === id);
    if (!target) return false;
    await writeRawSessions(existing.filter(item => item !== target));
    await audioStore.deleteAudio(audioUriOf(target));
    return true;
  }

  async function clearAll(): Promise<void> {
    const raw = await storage.getItem(key);
    await storage.removeItem(key);
    for (const uri of audioUrisInRawEnvelope(raw)) {
      await audioStore.deleteAudio(uri);
    }
  }

  return { loadAll, save, remove, clearAll };
}

function audioUriOf(item: unknown): string | null {
  return isRecord(item) && typeof item.audioUri === 'string' ? item.audioUri : null;
}

/** Best effort: finds audio paths in an envelope that may be corrupt or from another version. */
function audioUrisInRawEnvelope(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.sessions)) return [];
    return parsed.sessions.map(audioUriOf).filter((uri): uri is string => uri !== null);
  } catch {
    return [];
  }
}
