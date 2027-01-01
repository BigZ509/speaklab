/**
 * Two people at a table.
 * Purple is Nia's side: the room, her words.
 * Yellow is the candidate's side: the table, their voice, their words.
 * Yellow is never used for decoration, so wherever it appears it means "this is yours".
 */
export const color = {
  room: '#5A25C2',
  roomLight: '#6F3BDB',
  /** Words Nia has not said yet. */
  unsaid: '#D2BDFC',
  onRoom: '#FFFFFF',
  table: '#FFD63A',
  tableEdge: '#F2BD12',
  ink: '#22103A',
  /** Secondary text. Passes AA on the table and on paper. */
  inkSoft: '#5B4A35',
  paper: '#FFFFFF',
  paperSoft: '#6A6076',
  rule: '#E4DEEC',
  shirt: '#FF6A4D',
  shirtShade: '#E04F35',
} as const;

export const font = {
  display: 'Gabarito_700Bold',
  body: 'Figtree_500Medium',
  strong: 'Figtree_700Bold',
} as const;

export const space = { gutter: 24, gap: 12, touch: 48, button: 64 } as const;
export const motion = { move: 460, quick: 180 } as const;
