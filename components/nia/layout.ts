import { NIA_BOX } from './Nia';
import type { Beat, Trouble } from './flow';

export type Frame = { width: number; height: number; top: number; bottom: number };
export type Place = {
  /** Where the table's edge sits. */
  table: number;
  nia: { centerX: number; top: number; scale: number };
};

export const TOP_BAR = 56;
const SHOULDERS_BEHIND_TABLE = 22;

const small = (f: Frame) => f.height < 720;
export const captionSize = (f: Frame) => (small(f) ? 26 : 31);
export const captionHeight = (f: Frame) => (small(f) ? 92 : 112);

/** Table height while Nia talks: the button and its margins, nothing else. */
const restingTable = (f: Frame) => f.bottom + 112;

const problemTable = (f: Frame) => (small(f) ? 228 : 250);

/** Her size on the interview screens. Every other screen scales down from it. */
export function niaSize(f: Frame) {
  const top = f.top + TOP_BAR + captionHeight(f);
  const height = Math.min(
    f.height - restingTable(f) - top + SHOULDERS_BEHIND_TABLE,
    f.width * 1.34,
  );
  return { height, width: (height * NIA_BOX.width) / NIA_BOX.height };
}

/** Her words sit to the left of her when the candidate's page needs the room below. */
export function besideCaption(f: Frame, letters: number) {
  const size = Math.max(18, captionSize(f) - (letters > 90 ? 11 : 7));
  const width = Math.round(f.width * 0.53);
  const lettersPerLine = (width - 24) / (size * 0.56);
  return { size, width, lines: Math.ceil(letters / lettersPerLine) + 1 };
}

/** One place for every beat, so moving between screens is moving around the same table. */
export function place(beat: Beat, trouble: Trouble | null, f: Frame, spokenLength = 0): Place {
  const size = niaSize(f);
  const seatedTop = f.height - restingTable(f) + SHOULDERS_BEHIND_TABLE - size.height;
  const seated = { centerX: f.width / 2, top: seatedTop, scale: 1 };
  switch (beat) {
    case 'home':
      return { nia: seated, table: f.height - f.bottom - (small(f) ? 176 : 206) };
    case 'ask':
      return { nia: seated, table: f.height - restingTable(f) };
    case 'think':
      return {
        nia: seated,
        table: f.height - (trouble === 'unsent' ? f.bottom + problemTable(f) : restingTable(f)),
      };
    case 'listen':
      return { nia: seated, table: f.height - f.bottom - (trouble === 'mic' ? problemTable(f) : 170) };
    case 'job':
    case 'coach':
    case 'cleared': {
      const { size: text, width, lines } = besideCaption(f, spokenLength);
      const table = Math.round(
        f.top + Math.max(f.height * 0.29, TOP_BAR + lines * text * 1.16 + 20),
      );
      // Her hair fills 0.8 of her box. It starts where the words end.
      const scale = Math.min(0.62, (f.width - width) / (size.width * 0.8));
      const top = table - size.height * scale * 0.64;
      return { table, nia: { centerX: f.width - size.width * scale * 0.415, top, scale } };
    }
    case 'pick':
    case 'end': {
      const scale = small(f) ? 0.56 : 0.5;
      const top = f.top + 26;
      return { table: Math.round(top + size.height * scale * 0.72), nia: { centerX: f.width / 2, top, scale } };
    }
  }
}
