import { memo, useId } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';
import { color } from './theme';

export type Mouth = 'rest' | 'small' | 'mid' | 'wide' | 'round' | 'teeth' | 'smile';
export type Gaze = 'you' | 'down' | 'away';

/** Her drawing box. Hair starts at y = 14, chin ends at y = 272. */
export const NIA_BOX = { width: 390, height: 450 } as const;

const skin = '#A8643E';
const skinShade = '#8A4A2C';
const eyelid = '#9A5936';
const hair = '#24112F';
const hairLight = '#3B2149';
const lip = '#7A2A2E';
const inside = '#4A1220';

// Curls are circles on two rings, so the outline stays soft at any size.
const ring = (count: number, rx: number, ry: number, r: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => {
    const a = ((from + ((to - from) * i) / (count - 1)) * Math.PI) / 180;
    return { x: 195 + Math.cos(a) * rx, y: 142 + Math.sin(a) * ry, r: r + (i % 2 ? 4 : -2) };
  });
const outerCurls = ring(13, 98, 92, 33, 158, 382);
const fringe = [
  { x: 128, y: 112, r: 21 },
  { x: 150, y: 90, r: 24 },
  { x: 182, y: 80, r: 25 },
  { x: 214, y: 84, r: 23 },
  { x: 243, y: 94, r: 23 },
  { x: 264, y: 116, r: 19 },
];
const shine = [
  'M118 70 q10 -20 30 -25',
  'M176 42 q18 -9 36 -3',
  'M258 62 q16 8 21 25',
  'M92 128 q-2 -18 8 -31',
];

function MouthShape({ shape }: { shape: Mouth }) {
  switch (shape) {
    case 'small':
      return <Path d="M178 232 Q195 228 212 232 Q208 245 195 245 Q182 245 178 232Z" fill={inside} />;
    case 'mid':
      return (
        <G>
          <Path d="M172 229 Q195 225 218 229 Q214 253 195 253 Q176 253 172 229Z" fill={inside} />
          <Path d="M176 229.5 Q195 226 214 229.5 L212 235 Q195 232 178 235Z" fill="#FFF" />
        </G>
      );
    case 'wide':
      return (
        <G>
          <Path d="M167 226 Q195 221 223 226 Q220 261 195 261 Q170 261 167 226Z" fill={inside} />
          <Path d="M172 226.5 Q195 222 218 226.5 L215.5 234 Q195 230 174.5 234Z" fill="#FFF" />
          <Path d="M180 255 Q195 243 210 255 Q204 261 195 261 Q186 261 180 255Z" fill="#E0685F" />
        </G>
      );
    case 'round':
      return (
        <G>
          <Ellipse cx={195} cy={239} rx={14} ry={15} fill={lip} />
          <Ellipse cx={195} cy={239} rx={9} ry={10} fill={inside} />
        </G>
      );
    case 'teeth':
      return (
        <G>
          <Path d="M175 231 Q195 226 215 231 Q211 243 195 243 Q179 243 175 231Z" fill={lip} />
          <Path d="M179 231.5 Q195 228 211 231.5 L209 237 Q195 235 181 237Z" fill="#FFF" />
        </G>
      );
    case 'smile':
      return (
        <G>
          <Path d="M163 225 Q195 236 227 225 Q219 256 195 256 Q171 256 163 225Z" fill={inside} />
          <Path d="M167 227 Q195 237 223 227 Q221 236 217 240 Q195 246 173 240 Q169 236 167 227Z" fill="#FFF" />
        </G>
      );
    default:
      return (
        <Path d="M170 231 Q195 247 220 230" stroke={lip} strokeWidth={6} strokeLinecap="round" fill="none" />
      );
  }
}

function Eye({ x, gaze, closed, happy }: { x: number; gaze: Gaze; closed: boolean; happy: boolean }) {
  const instance = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (closed || happy) {
    const d = happy ? `M${x - 15} 180 Q${x} 164 ${x + 15} 180` : `M${x - 15} 176 Q${x} 185 ${x + 15} 176`;
    return <Path d={d} stroke={hair} strokeWidth={6} strokeLinecap="round" fill="none" />;
  }
  const dx = gaze === 'away' ? 5 : 0;
  const dy = gaze === 'down' ? 8 : gaze === 'away' ? -4 : 0;
  // The lid sits on the iris. A full ring of white around it reads as staring.
  const lid = gaze === 'down' ? 177 : gaze === 'away' ? 161 : 165;
  // Unique per drawing: two Nias can be mounted at once, and a shared id loses the clip.
  const id = `nia-eye-${x}-${instance}`;
  return (
    <G>
      <Defs>
        <ClipPath id={id}>
          <Ellipse cx={x} cy={175} rx={16} ry={15} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${id})`}>
        <Rect x={x - 17} y={158} width={34} height={34} fill="#FFF" />
        <Circle cx={x + dx} cy={175 + dy} r={12.5} fill={hair} />
        {gaze !== 'down' && <Circle cx={x + dx + 4.5} cy={171 + dy} r={3.5} fill="#FFF" />}
        <Rect x={x - 17} y={150} width={34} height={lid - 150} fill={eyelid} />
      </G>
      <Path
        d={
          gaze === 'down'
            ? `M${x - 17} ${lid - 3} Q${x} ${lid + 4} ${x + 17} ${lid - 3}`
            : `M${x - 17} ${lid + 6} Q${x - 9} ${lid - 2} ${x} ${lid - 2} Q${x + 9} ${lid - 2} ${x + 17} ${lid + 6}`
        }
        stroke={hair}
        strokeWidth={5.5}
        strokeLinecap="round"
        fill="none"
      />
    </G>
  );
}

export const NiaBody = memo(function NiaBody() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 390 450" style={{ overflow: 'visible' }}>
      <Path d="M8 480 C10 388 46 346 120 330 L160 318 L230 318 L270 330 C344 346 380 388 382 480Z" fill={color.shirt} />
      <Path d="M76 480 Q72 428 84 398" stroke={color.shirtShade} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Path d="M314 480 Q318 428 306 398" stroke={color.shirtShade} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Path d="M150 318 L195 398 L240 318Z" fill="#FFF" />
      <Path d="M164 250 L164 318 Q166 356 195 360 Q224 356 226 318 L226 250Z" fill={skin} />
      <Path d="M164 270 Q195 306 226 270 L226 286 Q195 326 164 288Z" fill={skinShade} />
      <Path d="M158 308 L195 400 L150 388 L122 334 Q138 318 158 308Z" fill={color.shirt} stroke={color.shirtShade} strokeWidth={4} strokeLinejoin="round" />
      <Path d="M232 308 L195 400 L240 388 L268 334 Q252 318 232 308Z" fill={color.shirt} stroke={color.shirtShade} strokeWidth={4} strokeLinejoin="round" />
      <Path d="M195 402 L195 480" stroke={color.shirtShade} strokeWidth={4} />
      <Circle cx={206} cy={428} r={5} fill={color.shirtShade} />
    </Svg>
  );
});

export const NiaHead = memo(function NiaHead({
  mouth,
  gaze,
  closed,
  happy,
}: {
  happy: boolean;
  mouth: Mouth;
  gaze: Gaze;
  closed: boolean;
}) {
  const lift = gaze === 'away' || happy ? -5 : 0;
  return (
    <Svg width="100%" height="100%" viewBox="0 0 390 450" style={{ overflow: 'visible' }}>
      <Ellipse cx={195} cy={138} rx={104} ry={98} fill={hair} />
      {outerCurls.map((c, i) => (
        <Circle key={i} cx={c.x} cy={c.y} r={c.r} fill={hair} />
      ))}
      <Ellipse cx={117} cy={188} rx={13} ry={18} fill={skinShade} />
      <Ellipse cx={273} cy={188} rx={13} ry={18} fill={skinShade} />
      <Path d="M118 150 C118 92 272 92 272 150 L272 192 C272 244 238 273 195 273 C152 273 118 244 118 192Z" fill={skin} />
      <Ellipse cx={144} cy={213} rx={16} ry={11} fill="#D9634A" opacity={0.42} />
      <Ellipse cx={246} cy={213} rx={16} ry={11} fill="#D9634A" opacity={0.42} />
      {fringe.map((c, i) => (
        <Circle key={i} cx={c.x} cy={c.y} r={c.r} fill={hair} />
      ))}
      {shine.map((d) => (
        <Path key={d} d={d} stroke={hairLight} strokeWidth={6} strokeLinecap="round" fill="none" />
      ))}
      <Path d={`M143 ${147 + lift} Q157 ${138 + lift} 175 ${145 + lift}`} stroke={hair} strokeWidth={7.5} strokeLinecap="round" fill="none" />
      <Path d={`M215 ${145 + lift} Q233 ${138 + lift} 247 ${147 + lift}`} stroke={hair} strokeWidth={7.5} strokeLinecap="round" fill="none" />
      <Eye x={160} gaze={gaze} closed={closed} happy={happy} />
      <Eye x={230} gaze={gaze} closed={closed} happy={happy} />
      <Path d="M193 180 Q184 203 188 207 Q195 213 204 207" stroke={skinShade} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <MouthShape shape={mouth} />
      <Circle cx={116} cy={216} r={8} fill="#FFF" />
      <Circle cx={274} cy={216} r={8} fill="#FFF" />
    </Svg>
  );
});
