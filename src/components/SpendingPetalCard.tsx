import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, LayoutChangeEvent } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import Svg, { Path, Circle, G, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { chipCompare, spendChange } from '../utils/spendChange';
import { getCategory } from '../constants/categories';

/* "Where it went" petal chart: one petal per category, petal length ∝ √amount. */

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
const MIST = '#B5CEC1';
const FOREST_RAISED = '#124B37';
const TAG_BG = { up: 'rgba(255,168,168,0.14)', down: 'rgba(184,243,107,0.14)', neutral: 'rgba(181,206,193,0.14)' } as const;
const TAG_FG = { up: '#FFA8A8', down: '#B8F36B', neutral: '#B5CEC1' } as const;
const UP = '#FFA8A8';

/** Light tints that read on the forest card when two categories share a family colour. */
const SPARE_COLORS = ['#FFD43B', '#63E6BE', '#E599F7', '#FFC078', '#A5D8FF'];

export interface PetalCategory {
  key: string;
  label: string;
  value: number;
  /** Spend over the same elapsed days last month. */
  previousValue?: number;
}

export interface PetalFonts {
  body?: string;
  bodySemi?: string;
  bodyBold?: string;
  display?: string;
  displayBold?: string;
}

const INNER = 22;
const MIN_R = 34;
const LABEL_W = 84;
const LABEL_H = 34;
const LABEL_GAP = 8;

/* Category name drawn inside a petal (SVG text never wraps or shortens on its own). */
const NAME_SIZE = 11;
const NAME_CHAR_W = NAME_SIZE * 0.52; // average width of a semibold character, slightly generous
const NAME_LINE_H = 12;

/**
 * Lines for a petal's name so it stays inside the petal: the full name on one line,
 * else split onto two lines at a space, else shortened with "…". Same size and style.
 * Geometry is relative to the chart centre; the name's last line sits 14 above the text spot.
 */
function fitPetalName(label: string, p: { textR: number; mid: number; a0: number; a1: number; radius: number }): string[] {
  const rad = (p.mid * Math.PI) / 180;
  const tx = p.textR * Math.cos(rad);
  const ty = p.textR * Math.sin(rad);
  const halfWedge = (p.a1 - p.a0) / 2 - 1.5;
  const inPetal = (x: number, y: number) => {
    const r = Math.hypot(x, y);
    if (r < INNER + 2 || r > p.radius - 3) return false;
    const off = ((((Math.atan2(y, x) * 180) / Math.PI - p.mid) % 360) + 540) % 360 - 180;
    return Math.abs(off) <= halfWedge;
  };
  const fits = (lines: string[]) =>
    lines.every((line, i) => {
      const baseline = ty - 14 - (lines.length - 1 - i) * NAME_LINE_H;
      const half = (line.length * NAME_CHAR_W) / 2;
      const top = baseline - NAME_SIZE * 0.8;
      const bottom = baseline + 2;
      return [
        [tx - half, top],
        [tx + half, top],
        [tx - half, bottom],
        [tx + half, bottom],
      ].every(([x, y]) => inPetal(x, y));
    });

  if (fits([label])) return [label];
  const words = label.split(' ').filter(Boolean);
  for (let k = words.length - 1; k >= 1; k--) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    if (fits(lines)) return lines;
  }
  for (let n = label.length - 1; n >= 3; n--) {
    const short = `${label.slice(0, n).trimEnd()}…`;
    if (fits([short])) return [short];
  }
  return [`${label.slice(0, 3)}…`];
}

const formatINR = (value: number) =>
  `₹${Math.abs(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/** How a spend compares (see utils/spendChange.ts), with the card's colour for it. */
const changeVs = (value: number, previous: number | undefined, vs: string) => {
  const c = spendChange(value, previous, vs);
  return c ? { ...c, color: c.tone === 'up' ? UP : c.tone === 'down' ? LIME : MIST } : null;
};

export const SpendingPetalCard = ({
  categories,
  selectedKey,
  onSelect,
  onOpenBudgets,
  hidden,
  monthLabel,
  previousMonthShort,
  previousTotal,
  font,
  cycleNav,
}: {
  categories: PetalCategory[];
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  onOpenBudgets?: () => void;
  hidden?: boolean;
  monthLabel: string;
  /** e.g. "Oct", used in "vs Oct". */
  previousMonthShort: string;
  /** Total spend over the same elapsed days last month. */
  previousTotal?: number;
  font: PetalFonts;
  /** Look back at earlier cycles: ‹ This cycle · 1–30 Nov ›. The middle opens the full list. */
  cycleNav?: {
    name: string;
    range: string;
    canPrev: boolean;
    canNext: boolean;
    onPrev: () => void;
    onNext: () => void;
    onOpenList: () => void;
  };
}) => {
  const [width, setWidth] = useState(0);
  const total = useMemo(() => categories.reduce((s, c) => s + c.value, 0), [categories]);
  const amount = (v: number) => (hidden ? '₹ •••' : formatINR(v));

  const cx = width / 2;
  // Big flower like the design; names sit inside the big petals, so no side margin is reserved.
  const maxR = Math.max(70, Math.min(118, width / 2 - 40));

  const petals = useMemo(() => {
    const max = Math.max(...categories.map((c) => c.value), 1);
    const used = new Set<string>();
    let spare = 0;
    const slot = 360 / Math.max(categories.length, 1);
    const wedge = slot - 4;
    return categories.map((c, i) => {
      let color = getCategory(c.key === 'others' ? 'other' : c.key).style.softFgDark;
      if (used.has(color)) color = SPARE_COLORS[spare++ % SPARE_COLORS.length];
      used.add(color);
      const mid = -90 + i * slot;
      const radius = MIN_R + (maxR - MIN_R) * Math.sqrt(c.value / max);
      // Name + amount + % fit inside a petal when it is long and wide enough at the text spot.
      const textR = INNER + (radius - INNER) * 0.6;
      const labelInside = radius - INNER >= 62 && (textR * wedge * Math.PI) / 180 >= 60;
      const a0 = mid - wedge / 2;
      const a1 = mid + wedge / 2;
      return {
        ...c,
        nameLines: labelInside ? fitPetalName(c.label, { textR, mid, a0, a1, radius }) : [c.label],
        color,
        pct: total > 0 ? Math.round((c.value / total) * 100) : 0,
        radius,
        textR,
        labelInside,
        pctInside: !labelInside && radius - INNER >= 26,
        mid,
        a0,
        a1,
        change: changeVs(c.value, c.previousValue, previousMonthShort),
        compare: chipCompare(c.value, c.previousValue, previousMonthShort),
      };
    });
  }, [categories, total, maxR, previousMonthShort]);

  const point = (r: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  };
  const p2s = (r: number, deg: number) => {
    const p = point(r, deg);
    return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  };
  const petalPath = (r: number, a0: number, a1: number) =>
    `M ${p2s(INNER, a0)} L ${p2s(r, a0)} A ${r} ${r} 0 0 1 ${p2s(r, a1)} ` +
    `L ${p2s(INNER, a1)} A ${INNER} ${INNER} 0 0 0 ${p2s(INNER, a0)} Z`;

  /** Places a label box just outside the petal tip, anchored by which side of the chart it is on. */
  const labelBox = (r: number, deg: number) => {
    const { x, y } = point(r + LABEL_GAP, deg);
    const cos = Math.cos((deg * Math.PI) / 180);
    const sin = Math.sin((deg * Math.PI) / 180);
    const align: 'left' | 'right' | 'center' = cos > 0.35 ? 'left' : cos < -0.35 ? 'right' : 'center';
    const left = align === 'left' ? x : align === 'right' ? x - LABEL_W : x - LABEL_W / 2;
    const top = sin < -0.35 ? y - LABEL_H : sin > 0.35 ? y : y - LABEL_H / 2;
    return { left: Math.max(0, Math.min(left, width - LABEL_W)), top, align };
  };

  // Chart height: the ring, plus room above/below for outside labels on short vertical petals.
  const SEL_GROW = 6;
  let above = maxR + SEL_GROW + 2;
  let below = maxR + SEL_GROW + 2;
  if (petals.length > 1) {
    for (const p of petals) {
      if (p.labelInside) continue;
      const sin = Math.sin((p.mid * Math.PI) / 180);
      const extent = p.radius + SEL_GROW + LABEL_GAP + (Math.abs(sin) > 0.35 ? LABEL_H : LABEL_H / 2);
      if (sin < 0) above = Math.max(above, extent * Math.max(Math.abs(sin), 0.5));
      else below = Math.max(below, extent * Math.max(Math.abs(sin), 0.5));
    }
  }
  const cy = above;
  const chartH = above + below;

  const selected = petals.find((p) => p.key === selectedKey);
  // The headline always shows the cycle's total; a tapped petal is described once, under the chart
  const headChange = changeVs(total, previousTotal !== undefined && previousTotal > 0 ? previousTotal : undefined, previousMonthShort);

  return (
    <View>
      <View style={styles.ring} pointerEvents="none" />

      <View style={styles.headerRow}>
        <Text style={[styles.title, { fontFamily: font.displayBold, fontWeight: font.displayBold ? undefined : '700' }]}>
          Where it went
        </Text>
        {onOpenBudgets ? (
          <Pressable onPress={onOpenBudgets} hitSlop={10} accessibilityRole="button">
            <Text style={[styles.link, { fontFamily: font.bodyBold, fontWeight: font.bodyBold ? undefined : '700' }]}>
              Budgets
            </Text>
          </Pressable>
        ) : null}
      </View>

      {cycleNav ? (
        <View style={styles.stepper}>
          <Pressable
            onPress={cycleNav.onPrev}
            disabled={!cycleNav.canPrev}
            hitSlop={6}
            style={({ pressed }) => [styles.stepBtn, { backgroundColor: FOREST_RAISED, opacity: cycleNav.canPrev ? 1 : 0.3 }, pressed && { transform: [{ scale: 0.94 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Previous cycle"
          >
            <Feather name="chevron-left" size={18} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={cycleNav.onOpenList}
            style={({ pressed }) => [styles.stepMid, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`${cycleNav.name}, ${cycleNav.range}. Pick another cycle`}
          >
            <Text style={[styles.stepName, { fontFamily: font.bodyBold, fontWeight: font.bodyBold ? undefined : '700' }]} numberOfLines={1}>
              {cycleNav.name}
            </Text>
            <Text style={[styles.stepRange, { fontFamily: font.body }]} numberOfLines={1}>
              {cycleNav.range}
            </Text>
          </Pressable>
          <Pressable
            onPress={cycleNav.onNext}
            disabled={!cycleNav.canNext}
            hitSlop={6}
            style={({ pressed }) => [styles.stepBtn, { backgroundColor: cycleNav.canNext ? FOREST_RAISED : 'transparent', opacity: cycleNav.canNext ? 1 : 0.3 }, pressed && { transform: [{ scale: 0.94 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Next cycle"
          >
            <Feather name="chevron-right" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

      <View style={{ marginTop: cycleNav ? 14 : 10 }}>
        {!cycleNav ? (
          <Text style={[styles.headLabel, { fontFamily: font.bodySemi }]}>{`Spent in ${monthLabel}`}</Text>
        ) : null}
        <View style={styles.headValueRow}>
          <Text style={[styles.headValue, { fontFamily: font.display, fontWeight: font.display ? undefined : '800' }]}>
            {amount(total)}
          </Text>
          {headChange ? (
            <View
              style={[
                styles.changePill,
                {
                  backgroundColor:
                    headChange.color === LIME
                      ? 'rgba(184,243,107,0.16)'
                      : headChange.color === MIST
                      ? 'rgba(181,206,193,0.16)'
                      : 'rgba(255,168,168,0.16)',
                },
              ]}
            >
              <Text style={[styles.changePillText, { color: headChange.color, fontFamily: font.bodyBold }]}>
                {headChange.full}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <View
        style={[styles.chartArea, { height: chartH }]}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 && (
          <Animated.View entering={ZoomIn.delay(150).duration(500)} style={StyleSheet.absoluteFill}>
            <Svg width={width} height={chartH}>
              <Circle cx={cx} cy={cy} r={maxR} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
              <Circle cx={cx} cy={cy} r={(maxR + MIN_R) / 2} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={1} />
              {petals.length === 1 ? (
                <G onPress={() => onSelect(selectedKey === petals[0].key ? null : petals[0].key)}>
                  <Circle cx={cx} cy={cy} r={(maxR + INNER) / 2} fill="none" stroke={petals[0].color} strokeWidth={maxR - INNER} />
                </G>
              ) : (
                petals.map((p) => {
                  const isSel = p.key === selectedKey;
                  const r = p.radius + (isSel ? SEL_GROW : 0);
                  const inside = point((INNER + r) / 2 + 2, p.mid);
                  const t = point(p.textR, p.mid);
                  return (
                    <G key={p.key} onPress={() => onSelect(isSel ? null : p.key)} opacity={selectedKey && !isSel ? 0.3 : 1}>
                      <Path d={petalPath(r, p.a0, p.a1)} fill={p.color} />
                      {p.labelInside ? (
                        <G>
                          {p.nameLines.map((line, li) => (
                            <SvgText
                              key={`n${li}`}
                              x={t.x}
                              y={t.y - 14 - (p.nameLines.length - 1 - li) * NAME_LINE_H}
                              fill={FOREST}
                              fontSize={NAME_SIZE}
                              fontWeight="600"
                              textAnchor="middle"
                            >
                              {line}
                            </SvgText>
                          ))}
                          <SvgText x={t.x} y={t.y + 3} fill={FOREST} fontSize={14} fontWeight="800" textAnchor="middle">
                            {amount(p.value)}
                          </SvgText>
                          <SvgText x={t.x} y={t.y + 18} fill={FOREST} fontSize={11} fontWeight="700" textAnchor="middle" opacity={0.75}>
                            {`${p.pct}%`}
                          </SvgText>
                        </G>
                      ) : p.pctInside ? (
                        <SvgText
                          x={inside.x}
                          y={inside.y + 4}
                          fill={FOREST}
                          fontSize={12}
                          fontWeight="800"
                          textAnchor="middle"
                        >
                          {`${p.pct}%`}
                        </SvgText>
                      ) : null}
                    </G>
                  );
                })
              )}
              <Circle cx={cx} cy={cy} r={INNER - 4} fill={FOREST} />
              <Circle cx={cx} cy={cy} r={5} fill={LIME} />
            </Svg>

            {petals.length > 1 &&
              petals.filter((p) => !p.labelInside).map((p) => {
                const isSel = p.key === selectedKey;
                const r = p.radius + (isSel ? SEL_GROW : 0);
                const box = labelBox(r, p.mid);
                const pctOutside = !p.pctInside;
                return (
                  <Pressable
                    key={`label_${p.key}`}
                    onPress={() => onSelect(isSel ? null : p.key)}
                    style={[
                      styles.petalLabel,
                      { left: box.left, top: box.top, alignItems: box.align === 'left' ? 'flex-start' : box.align === 'right' ? 'flex-end' : 'center' },
                      selectedKey && !isSel && { opacity: 0.35 },
                    ]}
                  >
                    <Text style={[styles.petalName, { fontFamily: font.bodySemi }]} numberOfLines={1}>
                      {p.label}
                      {pctOutside ? ` · ${p.pct}%` : ''}
                    </Text>
                    <Text style={[styles.petalAmount, { fontFamily: font.bodyBold, fontWeight: font.bodyBold ? undefined : '700' }]} numberOfLines={1}>
                      {amount(p.value)}
                    </Text>
                  </Pressable>
                );
              })}
          </Animated.View>
        )}
      </View>

      {/* Option B: the chart carries name, amount and share; how a category compares is shown
          once, for the petal the user taps. Nothing on the card repeats. */}
      {selected ? (
        <Pressable
          onPress={() => onSelect(null)}
          style={[styles.detail, { borderColor: selected.color }]}
          accessibilityRole="button"
          accessibilityLabel={`${selected.label}${
            selected.compare ? `, ${selected.compare.tag}${selected.compare.note && !hidden ? `, ${selected.compare.note}` : ''}` : ''
          }. Tap to clear`}
        >
          <View style={[styles.dot, { backgroundColor: selected.color }]} />
          <Text style={[styles.detailText, { fontFamily: font.body }]} numberOfLines={1}>
            <Text style={{ fontFamily: font.bodyBold, fontWeight: font.bodyBold ? undefined : '700', color: '#FFFFFF' }}>
              {selected.label}
            </Text>
            {selected.compare?.note && !hidden ? <Text style={{ color: MIST }}>{`  ·  ${selected.compare.note}`}</Text> : null}
          </Text>
          {selected.compare ? (
            <View style={[styles.chipTag, { backgroundColor: TAG_BG[selected.compare.tone] }]}>
              <Text style={[styles.chipTagText, { color: TAG_FG[selected.compare.tone], fontFamily: font.bodyBold }]} numberOfLines={1}>
                {hidden && selected.compare.tone !== 'neutral' ? (selected.compare.tone === 'up' ? 'More' : 'Less') : selected.compare.tag}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ) : petals.some((p) => p.compare) ? (
        <Text style={[styles.detailHint, { fontFamily: font.body }]}>Tap a petal to see how it compares</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    alignSelf: 'center',
    top: 120,
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: 1,
    borderColor: 'rgba(184,243,107,0.10)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    color: '#FFFFFF',
  },
  link: {
    fontSize: 13,
    color: LIME,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    marginTop: 14,
    padding: 4,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepMid: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  stepName: {
    fontSize: 14,
    color: '#FFFFFF',
  },
  stepRange: {
    fontSize: 11.5,
    color: MIST,
    marginTop: 1,
  },
  headLabel: {
    fontSize: 13,
    color: MIST,
  },
  headValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
  },
  headValue: {
    fontSize: 32,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  changePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  changePillText: {
    fontSize: 12,
  },
  chartArea: {
    marginTop: 8,
  },
  petalLabel: {
    position: 'absolute',
    width: LABEL_W,
    height: LABEL_H,
    justifyContent: 'center',
  },
  petalName: {
    fontSize: 11,
    color: MIST,
  },
  petalAmount: {
    fontSize: 13,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  detail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  detailText: {
    flex: 1,
    fontSize: 13,
    color: '#FFFFFF',
  },
  detailHint: {
    textAlign: 'center',
    fontSize: 11.5,
    color: MIST,
    marginTop: 4,
  },
  legend: {
    marginTop: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.10)',
  },
  rowLabel: {
    flex: 1,
    fontSize: 13.5,
    color: '#FFFFFF',
  },
  rowAmountCol: {
    alignItems: 'flex-end',
  },
  rowValue: {
    fontSize: 14.5,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  rowNote: {
    fontSize: 11,
    color: MIST,
    marginTop: 1,
  },
  // Wide enough for the longest tag ("Usually < ₹500", "New this cycle") without cutting it
  rowTagCol: {
    width: 116,
    alignItems: 'flex-end',
  },
  // Two per row (a width just under half, plus the 8px gap, so a third never fits and the
  // tags aren't squeezed); flexGrow fills the row, and an odd last chip takes the whole row
  chip: {
    width: '47%',
    flexGrow: 1,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  chipLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  chipLabel: {
    flexShrink: 1,
    fontSize: 12,
    color: MIST,
  },
  chipValue: {
    fontSize: 16,
    color: '#FFFFFF',
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  chipPct: {
    fontSize: 12,
    color: MIST,
  },
  chipNote: {
    fontSize: 11.5,
    color: MIST,
    marginTop: 1,
  },
  chipTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  chipTagText: {
    fontSize: 11.5,
  },
  chipChange: {
    fontSize: 11,
    marginTop: 2,
  },
});
