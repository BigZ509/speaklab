import { File } from 'expo-file-system';
import { auth } from "@/firebase/config";
import { TranscriptResults } from "@/scripts/types/types";

const SIGN_IN_REQUIRED_MESSAGE = "Please sign in to submit your recording.";
const SIGN_IN_UNCONFIRMED_MESSAGE =
  "We couldn't confirm your sign-in. Check your connection, or sign in again and retry.";
const SESSION_EXPIRED_MESSAGE = "Your session has expired. Please sign in again and retry.";

export async function transcribeAudio(
  recordingAudio: string,
): Promise<TranscriptResults> {
  // Authenticate before reading or uploading any audio (SL-32).
  const idToken = await getIdTokenForUpload();

  const formData = new FormData();
  // SDK 58 uses standard FormData; native URI descriptor objects are unsupported.
  const audio = recordingAudio.startsWith('blob:')
    ? await (await fetch(recordingAudio)).blob()
    : new File(recordingAudio);
  formData.append('audio', audio, 'recording.m4a');

  const response = await fetch(
    "https://speaklab-backend-production.up.railway.app/transcribe",
    {
      method: "POST",
      // Content-Type is left to fetch so the multipart boundary is set.
      headers: { Authorization: `Bearer ${idToken}` },
      body: formData,
    },
  );

  if (response.status === 401) {
    throw new Error(SESSION_EXPIRED_MESSAGE);
  }
  if (!response.ok) {
    // Reject failed requests before analysis.
    throw new Error(`Transcription failed (HTTP ${response.status}). Please try again.`);
  }

  const data: unknown = await response.json();

  // Validate the transcript returned by the server.
  if (!isTranscriptResults(data)) {
    throw new Error("The server returned an invalid transcript. Please try again.");
  }

  return data;
}

// Returns the signed-in user's Firebase ID token. Firebase refreshes it when it
// is near expiry. Firebase error details are not shown to the user.
async function getIdTokenForUpload(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(SIGN_IN_REQUIRED_MESSAGE);
  }

  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    throw new Error(SIGN_IN_UNCONFIRMED_MESSAGE);
  }
  if (!token) {
    throw new Error(SIGN_IN_UNCONFIRMED_MESSAGE);
  }
  return token;
}

function isTranscriptResults(data: unknown): data is TranscriptResults {
  if (typeof data !== "object" || data === null) return false;
  if (!("text" in data) || typeof data.text !== "string") return false;
  if (!("words" in data) || !Array.isArray(data.words)) return false;

  return data.words.every((word: unknown) =>
    typeof word === "object" && word !== null &&
    "word" in word && typeof word.word === "string" &&
    "start" in word && typeof word.start === "number" && Number.isFinite(word.start) &&
    "end" in word && typeof word.end === "number" && Number.isFinite(word.end) &&
    word.start >= 0 && word.end >= word.start
  );
}
