// The one icon set for goal types: a 24 px grid, 1.75 px rounded line and one lime detail each.
// Use it wherever a goal shows its type, so every screen draws the same icon.

import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '../../../store';
import { FOREST, LIME } from './ticketParts';

/**
 * What the icon sits on: 'forest' (dark green tile), 'lime' (lime tile) or 'plain'
 * (a card or the page; follows light and dark mode).
 */
export type GoalIconTone = 'forest' | 'lime' | 'plain';

const PALE = '#E8F2EC';
const DEEP_LIME = '#5BAE2B';

const KINDS = ['wealth_stash', 'emergency', 'fire', 'home', 'car', 'bike', 'gadget', 'gold', 'travel', 'wedding', 'education', 'business', 'custom'] as const;
type Kind = (typeof KINDS)[number];

const kindOf = (category?: string): Kind => (KINDS as readonly string[]).includes(category || '') ? (category as Kind) : 'custom';

interface Props {
  category?: string;
  size?: number;
  tone?: GoalIconTone;
}

export const GoalIcon: React.FC<Props> = ({ category, size = 20, tone = 'plain' }) => {
  const { isDark } = useTheme();
  const [ink, acc] =
    tone === 'forest' ? [PALE, LIME] : tone === 'lime' ? [FOREST, FOREST] : isDark ? [PALE, LIME] : [FOREST, DEEP_LIME];
  const line = { stroke: ink, strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const dot = { fill: acc };

  const body = (() => {
    switch (kindOf(category)) {
      case 'wealth_stash':
        return (
          <>
            <Path {...line} d="M12 12c-1.9-2.6-3.6-4-5.5-4a4 4 0 1 0 0 8c1.9 0 3.6-1.4 5.5-4Zm0 0c1.9 2.6 3.6 4 5.5 4a4 4 0 1 0 0-8c-1.9 0-3.6 1.4-5.5 4Z" />
            <Circle {...dot} cx={17.5} cy={12} r={1.5} />
          </>
        );
      case 'emergency':
        return (
          <>
            <Path {...line} d="M12 3.25 19 6v5.6c0 4.1-2.8 7.6-7 9.15-4.2-1.55-7-5.05-7-9.15V6Z" />
            <Path {...line} stroke={acc} strokeWidth={2.1} d="M12 9v5.5M9.25 11.75h5.5" />
          </>
        );
      case 'fire':
        return (
          <>
            <Path {...line} d="M3.5 20.5h17M4 16.5l4.5-4.5 3.5 3 7-7M14.5 8H19v4.5" />
            <Circle {...dot} cx={8.5} cy={12} r={1.6} />
          </>
        );
      case 'home':
        return (
          <>
            <Path {...line} d="M3.75 11 12 4l8.25 7M6 9.4V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.4" />
            <Rect {...dot} x={10.25} y={13.5} width={3.5} height={6.5} rx={1} />
          </>
        );
      case 'car':
        return (
          <>
            <Path {...line} d="M3.5 16.5v-3.2c0-.5.2-1 .5-1.4l2.6-4.3a2 2 0 0 1 1.7-1.1h7.4a2 2 0 0 1 1.7 1.1l2.6 4.3c.3.4.5.9.5 1.4v3.2ZM5 12h14" />
            <Circle {...line} fill={acc} cx={7.5} cy={17.5} r={2} />
            <Circle {...line} fill={acc} cx={16.5} cy={17.5} r={2} />
          </>
        );
      case 'bike':
        return (
          <>
            <Circle {...line} cx={5.5} cy={16} r={3.5} />
            <Circle {...line} cx={18.5} cy={16} r={3.5} />
            <Path {...line} d="M5.5 16 9.5 10.5h5L18.5 16M14.5 10.5 13 6.5h3M8 10.5h3.5" />
            <Circle {...dot} cx={5.5} cy={16} r={1.3} />
            <Circle {...dot} cx={18.5} cy={16} r={1.3} />
          </>
        );
      case 'gadget':
        return (
          <>
            <Rect {...line} x={6.5} y={2.75} width={11} height={18.5} rx={2.75} />
            <Path {...line} d="M10 17.75h4" />
            <Rect {...dot} x={10} y={5.25} width={4} height={1.6} rx={0.8} />
          </>
        );
      case 'gold':
        return (
          <>
            <Path {...line} d="M3 20.25 4.6 15.5h5.8l1.6 4.75ZM12 20.25l1.6-4.75h5.8L21 20.25ZM7.5 15.5l1.6-4.75h5.8l1.6 4.75" />
            <Path {...dot} d="M18.5 3.25l.85 1.9 1.9.85-1.9.85-.85 1.9-.85-1.9-1.9-.85 1.9-.85Z" />
          </>
        );
      case 'travel':
        return (
          <>
            <Rect {...line} x={4.5} y={7.5} width={15} height={11.5} rx={2.5} />
            <Path {...line} d="M9.5 7.5v-2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M9 7.5V19M15 7.5V19" />
            <Circle {...dot} cx={8} cy={20.9} r={1.25} />
            <Circle {...dot} cx={16} cy={20.9} r={1.25} />
          </>
        );
      case 'wedding':
        return (
          <>
            <Circle {...line} cx={9} cy={15} r={5} />
            <Circle {...line} cx={15} cy={15} r={5} />
            <Path {...line} fill={acc} stroke={acc} strokeWidth={1} d="M13.2 8.3 15 10.2l1.8-1.9-.8-1.3h-2Z" />
          </>
        );
      case 'education':
        return (
          <>
            <Path {...line} d="M2.75 9.5 12 5.25l9.25 4.25L12 13.75ZM6.75 11.6v4.2c0 1.3 2.35 2.7 5.25 2.7s5.25-1.4 5.25-2.7v-4.2M21.25 9.5v5" />
            <Circle {...dot} cx={21.25} cy={15.9} r={1.35} />
          </>
        );
      case 'business':
        return (
          <>
            <Path {...line} d="M12 2.75c2.9 1.9 4.4 5.1 4.4 8.9v4.6H7.6v-4.6c0-3.8 1.5-7 4.4-8.9ZM7.6 12.5 5 15v3.2l2.6-1.9M16.4 12.5 19 15v3.2l-2.6-1.9" />
            <Circle {...line} cx={12} cy={9.75} r={1.75} />
            <Path {...line} fill={acc} stroke={acc} strokeWidth={1} d="M10.4 18.4 12 21.6l1.6-3.2Z" />
          </>
        );
      default:
        return (
          <>
            <Path {...line} d="M6 21V3.75M6 4.5h11.25L15 8.25 17.25 12H6" />
            <Circle {...dot} cx={10.5} cy={8.25} r={1.4} />
          </>
        );
    }
  })();

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {body}
    </Svg>
  );
};
