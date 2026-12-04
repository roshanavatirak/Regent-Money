// The studio mic: a capsule with two grille lines. Used wherever voice input starts
// (Regent chat, "Say it"), so voice looks the same everywhere.

import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

export function MicGlyph({
  size = 22,
  color,
  accent = color,
  active = false,
}: {
  size?: number;
  color: string;
  /** Grille colour while active (the capsule fills with `color`). */
  accent?: string;
  active?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={8.25}
        y={2.75}
        width={7.5}
        height={12}
        rx={3.75}
        fill={active ? color : 'transparent'}
        stroke={color}
        strokeWidth={1.7}
      />
      <Path
        d="M10.5 7.25h3M10.5 10.25h3"
        stroke={active ? accent : color}
        strokeWidth={1.5}
        strokeLinecap="round"
        opacity={active ? 0.9 : 0.55}
      />
      <Path d="M5.5 11.25a6.5 6.5 0 0 0 13 0" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
      <Path d="M12 17.75v3.5M9 21.25h6" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
    </Svg>
  );
}
