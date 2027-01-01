import { Directory, File, Paths } from 'expo-file-system';

/** One folder per person, so a shared phone never mixes recordings. */
const folder = (userId: string) => new Directory(Paths.document, 'nia-answers', userId);

/** Moves an answer somewhere iOS will not clean up, before anything is sent. */
export function keepRecording(uri: string, userId: string, name: string): string {
  if (uri.startsWith('blob:')) return uri;
  const directory = folder(userId);
  directory.create({ intermediates: true, idempotent: true });
  const kept = new File(directory, `${name}.m4a`);
  if (kept.exists) kept.delete();
  new File(uri).copy(kept);
  return kept.uri;
}

export const recordingUri = (userId: string, name: string) => new File(folder(userId), name).uri;

/** Deletes every recording that no saved story uses, including ones from interviews left early. */
export function sweepRecordings(userId: string, inUse: readonly string[]) {
  try {
    const directory = folder(userId);
    if (!directory.exists) return;
    for (const item of directory.list()) {
      if (item instanceof File && !inUse.includes(item.name)) item.delete();
    }
  } catch {
    // The next launch tries again.
  }
}
