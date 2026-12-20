import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RupeeRefreshScrollView } from '../components/RupeeRefreshScrollView';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  Platform,
  useWindowDimensions,
  LayoutChangeEvent,
  NativeSyntheticEvent,
  NativeScrollEvent,
  StyleProp,
  ViewStyle,
  NativeModules,
  Share,
  Linking,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSpring,
  Easing,
  LinearTransition,
  type EntryAnimationsValues,
} from 'react-native-reanimated';
import Svg, { Path, Circle } from 'react-native-svg';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import {
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  Figtree_500Medium,
  Figtree_600SemiBold,
  Figtree_700Bold,
} from '@expo-google-fonts/figtree';
import { useTheme, useSyncStatusStore, useBudgetStore, useAuthStore, usePeerStore, useIncomeStore, useTransactionStore } from '../store';
import { NeedsReviewSheet } from '../features/needsReview/NeedsReviewSheet';
import { useAutoFixStore } from '../features/needsReview/autoFixStore';
import { unseenCount } from '../features/needsReview/autoFixModel';
import { isNeedsReview } from '../features/needsReview/needsReviewModel';
import { freshnessNote } from '../utils/syncFreshness';
import { HomeCardFace } from '../features/homeCards/HomeCardView';
import { useHomeCardsStore } from '../features/homeCards/homeCardsStore';
import { localDay, selectCards } from '../features/homeCards/selectCards';
import { themeFor, PRESETS, type CardTheme } from '../features/homeCards/themes';
import type { ActionKey, ArtKey } from '../features/homeCards/schema';
import { useIsFocused } from '@react-navigation/native';
import { isExcludedFromBudget, spendAmount } from '../services/budgetService';
import { CategoryIcon } from '../components/CategoryIcon';
import { ActivityFilterChips, ActivityRow } from '../components/ActivityFeed';
import { SpendingPetalCard } from '../components/SpendingPetalCard'
import { TourTarget } from '../features/tour/TourTarget';
import { tourTargets } from '../features/tour/tourStore';
import { attributionService } from '../services/attributionService';
import { buildInviteMessage } from '../utils/inviteMessage';
import { ActivityBank, ActivityFilter, ActivityItem, filterActivity } from '../hooks/useActivityFeed';
import { counterpartyName } from '../services/counterpartyService';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface DashboardCategory {
  key: string;
  label: string;
  value: number;
  /** Spend in this category over the same elapsed days last month. */
  previousValue?: number;
  color: string;
}

export interface DashboardTx {
  id: string;
  merchant?: string;
  amount: number | string;
  type?: string;
  category?: string;
  timestamp: number | string;
  [key: string]: any;
}

export interface HomeDashboardProps {
  userName?: string;
  unreadCount: number;
  netWorth: number;
  netWorthHistory: number[];
  previousNetWorth?: number | null;
  previousMonthLabel?: string;
  income: number;
  spent: number;
  transactions: DashboardTx[];
  /** Credits + debits, newest first, for the Recent card. */
  activity: ActivityItem[];
  /** Linked accounts shown as bank-wise filter chips (logo + masked number). */
  banks: ActivityBank[];
  categories: DashboardCategory[];
  /** Total spend over the same elapsed days last month (or last salary cycle). */
  previousSpentSamePeriod?: number;
  /** Fills "Spent in …": a month name, or "this salary cycle". Defaults to the current month. */
  periodLabel?: string;
  /** Fills "… vs …": last month's short name, or "last cycle". */
  previousPeriodLabel?: string;
  /**
   * "Where it went" for an earlier cycle the user stepped back to (absent = this cycle).
   * The rest of Home always shows this cycle.
   */
  petalView?: {
    categories: DashboardCategory[];
    previousTotal?: number;
    periodLabel: string;
    previousLabel: string;
  };
  /** The ‹ cycle › stepper on "Where it went". */
  cycleNav?: {
    name: string;
    range: string;
    canPrev: boolean;
    canNext: boolean;
    onPrev: () => void;
    onNext: () => void;
    onOpenList: () => void;
  };
  /** One line about the salary cycle under Money in / Money out. */
  cycleCaption?: string | null;
  /** The period Money in / Money out cover, on the divider above them ("December so far", "15 Nov – 14 Dec"). */
  flowPeriod?: string | null;
  /** Opens the salary day setting from the caption. */
  onPressCycleCaption?: () => void;
  /** Income without bonuses and other one-offs, for "you kept X%" cards. Defaults to `income`. */
  regularIncome?: number;
  /** Spending without yearly costs (school fees, insurance), for the same cards. Defaults to `spent`. */
  regularSpent?: number;
  /** "cycle" turns card titles' "this month" into "this cycle"; "rolling" into "in the last 30 days". */
  periodWord?: 'month' | 'cycle' | 'rolling';
  /** The payday question card, shown under the hero until the user answers it. */
  paydayQuestion?: React.ReactNode;
  /** "Salary received? Add it" (salary due, not seen as a credit), or today's "added · Undo". */
  salaryMark?: { kind: 'mark' | 'undo'; what?: string; label?: string; onPress: () => void } | null;
  hasBanks: boolean;
  /** True once the cash wallet exists; until then a banner offers to set it up. */
  hasCash?: boolean;
  smsTrackingOn: boolean;
  refreshing: boolean;
  bottomInset: number;
  onRefresh: () => void;
  onOpenMenu: () => void;
  onOpenNotifications: () => void;
  /** Scan & pay (Android); no button when missing. */
  onOpenScanPay?: () => void;
  onOpenNetWorth: () => void;
  onAddBank: () => void;
  onAddExpense: () => void;
  onOpenCalendar: () => void;
  onOpenBudgets: () => void;
  /** Money lent to / borrowed from friends. */
  onOpenBorrowLend?: () => void;
  onOpenSubscriptions?: () => void;
  /** Invite a friend screen (fallback when the invite link can't be loaded). */
  onOpenInvite?: () => void;
  onOpenGoals: () => void;
  onOpenCash?: () => void;
  /** Opens voice entry, for the voice card. */
  onOpenVoice?: () => void;
  /** Has opened voice entry before; the voice card shows only until then. */
  usedVoice?: boolean;
  onOpenRegent: () => void;
  onSetupTracking: () => void;
  onOpenTransaction?: (tx: DashboardTx) => void;
  onSeeAllTransactions?: () => void;
  /** One next step for a new user ("Plan your month", "Add your first payment"), until it's done. */
  startHere?: { eyebrow: string; title: string; body: string; cta: string; onPress: () => void; onDismiss: () => void } | null;
}

/* ------------------------------------------------------------------ */
/* Brand tokens                                                        */
/* ------------------------------------------------------------------ */

const FOREST = '#0B3D2C';
const FOREST_RAISED = '#124B37';
const LIME = '#B8F36B';
const MIST = '#B5CEC1';
const CORAL = '#FF8A6B';
const AMBER = '#FFB020';
const GREEN = '#16A34A';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const toNumber = (v: number | string | undefined) => {
  const n = typeof v === 'string' ? parseFloat(v) : v ?? 0;
  return isNaN(n as number) ? 0 : Math.abs(n as number);
};

const formatINR = (value: number, decimals = 0) =>
  `₹${Math.abs(value).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;

const hexToRgba = (hex: string, alpha: number) => {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const greetingForNow = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const CATEGORY_ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  food: 'coffee',
  dining: 'coffee',
  restaurant: 'coffee',
  groceries: 'shopping-cart',
  grocery: 'shopping-cart',
  shopping: 'shopping-bag',
  rent: 'home',
  housing: 'home',
  travel: 'navigation',
  transport: 'navigation',
  fuel: 'droplet',
  bills: 'zap',
  utilities: 'zap',
  recharge: 'smartphone',
  entertainment: 'film',
  medical: 'heart',
  health: 'heart',
  education: 'book-open',
  investments: 'trending-up',
  self_transfer: 'repeat',
  miscellaneous: 'grid',
  misc: 'grid',
  other: 'grid',
  others: 'grid',
};

const iconForCategory = (key?: string): keyof typeof Feather.glyphMap =>
  CATEGORY_ICONS[(key || '').toLowerCase().trim()] || 'tag';

/** Smooth count-up for headline numbers. */
const useCountUp = (target: number, duration = 800) => {
  const [value, setValue] = useState(target);
  const currentRef = useRef(target);
  const firstRun = useRef(true);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      currentRef.current = target;
      setValue(target);
      return;
    }
    const from = currentRef.current;
    if (from === target) return;
    const start = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    let raf = 0;
    const tick = (nowTime?: number) => {
      const now = nowTime || (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = from + (target - from) * eased;
      currentRef.current = v;
      setValue(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
};

/* ------------------------------------------------------------------ */
/* Small animated building blocks                                      */
/* ------------------------------------------------------------------ */

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const PressableScale: React.FC<{
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  accessibilityLabel?: string;
  disabled?: boolean;
}> = ({ onPress, style, children, accessibilityLabel, disabled }) => {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={disabled || !onPress}
      onPressIn={() => {
        scale.value = withSpring(0.96, { damping: 15, stiffness: 320 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 15, stiffness: 320 });
      }}
      accessibilityRole={Platform.OS === 'web' ? undefined : (onPress ? 'button' : undefined)}
      accessibilityLabel={accessibilityLabel}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
};

/**
 * One bar of the daily-spending chart.
 *
 * The bar's real height is plain React layout, so the native view always ends at the right
 * size. The grow-in on mount and the resize when the total changes are Reanimated layout
 * animations, which only animate towards that layout: if one is cut short (app backgrounded,
 * screen locked, Home rendered off-screen by the tab pager) the bar still lands at its height.
 * Driving height from a shared value that started at 0 used to leave past days' bars stuck at 0
 * until their total changed.
 */
const BAR_GROW_MS = 520;
const BAR_EASING = Easing.out(Easing.cubic);

const barGrowIn = (delay: number) => (values: EntryAnimationsValues) => {
  'worklet';
  // Start as a flat line on the baseline and grow upwards to the laid-out height.
  return {
    initialValues: {
      height: 0,
      originY: values.targetOriginY + values.targetHeight,
    },
    animations: {
      height: withDelay(delay, withTiming(values.targetHeight, { duration: BAR_GROW_MS, easing: BAR_EASING })),
      originY: withDelay(delay, withTiming(values.targetOriginY, { duration: BAR_GROW_MS, easing: BAR_EASING })),
    },
  };
};

const barResize = LinearTransition.duration(BAR_GROW_MS).easing(BAR_EASING);

const GrowBar: React.FC<{ height: number; color: string; delay: number }> = React.memo(({ height, color, delay }) => {
  // Built once per bar: the entering animation is read only when the view mounts.
  const entering = useMemo(() => barGrowIn(delay), [delay]);

  return (
    <Animated.View
      entering={entering}
      layout={barResize}
      style={{
        width: '100%',
        height,
        backgroundColor: color,
        borderTopLeftRadius: 5,
        borderTopRightRadius: 5,
        borderBottomLeftRadius: 2,
        borderBottomRightRadius: 2,
      }}
    />
  );
});
GrowBar.displayName = 'GrowBar';

/** Smooth sparkline path through points. */
const buildSparkPath = (values: number[], width: number, height: number, pad = 8) => {
  if (values.length < 2 || width <= 0) return { d: '', lastX: 0, lastY: 0 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pts = values.map((v, i) => ({
    x: (i / (values.length - 1)) * (width - pad * 2) + pad,
    y: height - pad - ((v - min) / range) * (height - pad * 2),
  }));
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const midX = (prev.x + cur.x) / 2;
    d += ` C ${midX} ${prev.y}, ${midX} ${cur.y}, ${cur.x} ${cur.y}`;
  }
  const last = pts[pts.length - 1];
  return { d, lastX: last.x, lastY: last.y };
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

type ChartMode = 'week' | 'month';

interface DayPoint {
  date: Date;
  total: number;
  topMerchant?: string;
}

type CarouselBanner = {
  key: string;
  title: string;
  cta: string;
  art: ArtKey;
  theme: CardTheme;
  onPress?: () => void;
};

/**
 * Auto-advancing banner strip. Keeps its own index and timer, so a slide only redraws
 * this strip (not the whole Home screen), and it pauses while Home is off screen.
 */
const BannerCarousel = React.memo(function BannerCarousel({
  banners,
  styles,
  screenWidth,
}: {
  banners: CarouselBanner[];
  styles: any;
  screenWidth: number;
}) {
  const isFocused = useIsFocused();
  const [carouselWidth, setCarouselWidth] = useState(0);
  const bannerWidth = (carouselWidth || screenWidth) - 32 - 36;
  const bannerStep = bannerWidth + 12;
  const [bannerIndex, setBannerIndex] = useState(0);
  const bannerScrollRef = useRef<ScrollView>(null);
  const userDragging = useRef(false);

  useEffect(() => {
    if (!isFocused || banners.length < 2) return;
    const timer = setInterval(() => {
      if (userDragging.current) return;
      setBannerIndex((prev) => {
        const next = (prev + 1) % banners.length;
        bannerScrollRef.current?.scrollTo({ x: next * bannerStep, animated: true });
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, [isFocused, banners.length, bannerStep]);

  // Keep the index valid if the number of banners changes
  useEffect(() => {
    if (bannerIndex >= banners.length) setBannerIndex(0);
  }, [banners.length]);

  const onBannerScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / bannerStep);
    setBannerIndex(Math.min(Math.max(idx, 0), banners.length - 1));
    userDragging.current = false;
  };

  return (
    <View onLayout={(e: LayoutChangeEvent) => setCarouselWidth(e.nativeEvent.layout.width)}>
      <ScrollView
        ref={bannerScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={bannerStep}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingTop: 20 }}
        onScrollBeginDrag={() => {
          userDragging.current = true;
        }}
        onMomentumScrollEnd={onBannerScrollEnd}
      >
        {banners.map((b) => (
          <PressableScale
            key={b.key}
            onPress={b.onPress}
            style={[styles.banner, { width: bannerWidth }]}
            accessibilityLabel={`${b.title}. ${b.cta}`}
          >
            <HomeCardFace title={b.title} cta={b.cta} art={b.art} theme={b.theme} />
          </PressableScale>
        ))}
      </ScrollView>
      {banners.length > 1 && (
        <View style={styles.dots}>
          {banners.map((b, i) => (
            <View key={b.key} style={[styles.dot, i === bannerIndex && styles.dotActive]} />
          ))}
        </View>
      )}
    </View>
  );
});

export const HomeDashboard: React.FC<HomeDashboardProps> = (props) => {
  const {
    userName,
    unreadCount,
    netWorth,
    netWorthHistory,
    previousNetWorth,
    previousMonthLabel,
    income,
    spent,
    transactions,
    activity = [],
    banks = [],
    categories,
    hasBanks,
    smsTrackingOn,
    refreshing,
    bottomInset,
  } = props;

  const { colors, isDark } = useTheme();
  const syncStatus = useSyncStatusStore((s) => s.status);
  const lastSyncedAt = useSyncStatusStore((s) => s.lastSyncedAt);
  // Re-checked every minute so the "Couldn't refresh … from 5 min ago" wording stays true
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const freshness = freshnessNote({ status: syncStatus, lastSyncedAt, hasData: activity.length > 0, now: nowTick });
  const { width: screenWidth } = useWindowDimensions();

  const [fontsLoaded] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
  });

  const font = useMemo(
    () => ({
      display: fontsLoaded ? 'BricolageGrotesque_800ExtraBold' : undefined,
      displayBold: fontsLoaded ? 'BricolageGrotesque_700Bold' : undefined,
      body: fontsLoaded ? 'Figtree_500Medium' : undefined,
      bodySemi: fontsLoaded ? 'Figtree_600SemiBold' : undefined,
      bodyBold: fontsLoaded ? 'Figtree_700Bold' : undefined,
    }),
    [fontsLoaded]
  );

  const styles = useMemo(() => getStyles(colors, isDark, font), [colors, isDark, font]);

  const scrollRef = useRef<ScrollView>(null);
  // The welcome tour scrolls Home to bring a card it points at into view
  const homeScrollY = useRef(0);
  useEffect(() => {
    tourTargets.setScroller((dy) => {
      homeScrollY.current = Math.max(0, homeScrollY.current + dy);
      scrollRef.current?.scrollTo({ y: homeScrollY.current, animated: true });
    });
    return () => tourTargets.setScroller(null);
  }, []);
  const breakdownY = useRef(0);

  const [hidden, setHidden] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>('month');
  const [selectedBar, setSelectedBar] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(0);
  const [heroWidth, setHeroWidth] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  // A past cycle's petals only highlight; the Recent filter stays on this cycle
  const [pastPetal, setPastPetal] = useState<string | null>(null);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');

  useEffect(() => {
    if (Platform.OS === 'android') {
      NativeModules?.NativeStorage?.notifyAppReady?.();
    }
  }, []);

  /* ---------------- Headline numbers ---------------- */

  const animatedNetWorth = useCountUp(netWorth);
  const animatedIncome = useCountUp(income, 800);
  const animatedSpent = useCountUp(spent, 800);

  const abs = Math.abs(animatedNetWorth);
  const netWorthWhole = Math.floor(abs).toLocaleString('en-IN');
  const netWorthPaise = (abs % 1).toFixed(2).slice(1);

  const spark = useMemo(
    () => buildSparkPath(netWorthHistory, heroWidth, 64),
    [netWorthHistory, heroWidth]
  );

  /* ---------------- Daily spending series ---------------- */

  // A split bill changes how much of a payment counts (Borrow & Lend), so redraw on ledger changes
  const peerEntries = usePeerStore((s) => s.entries);
  const series: DayPoint[] = useMemo(() => {
    const now = new Date();
    const days: DayPoint[] = [];
    if (chartMode === 'month') {
      for (let d = 1; d <= now.getDate(); d++) {
        days.push({ date: new Date(now.getFullYear(), now.getMonth(), d), total: 0 });
      }
    } else {
      for (let i = 6; i >= 0; i--) {
        days.push({ date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - i), total: 0 });
      }
    }

    const index = new Map<string, { point: DayPoint; merchants: Record<string, number> }>();
    days.forEach((p) => index.set(p.date.toDateString(), { point: p, merchants: {} }));

    transactions.forEach((tx) => {
      if (tx.type === 'credit' || isExcludedFromBudget(tx as any)) return;
      const key = new Date(Number(tx.timestamp)).toDateString();
      const slot = index.get(key);
      if (!slot) return;
      const amt = spendAmount(tx);
      slot.point.total += amt;
      const m = counterpartyName(tx) || tx.merchant || 'Other';
      slot.merchants[m] = (slot.merchants[m] || 0) + amt;
    });

    index.forEach(({ point, merchants }) => {
      const top = Object.entries(merchants).sort((a, b) => b[1] - a[1])[0];
      point.topMerchant = top?.[0];
    });

    return days;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, chartMode, peerEntries]);

  const seriesMax = useMemo(() => Math.max(...series.map((p) => p.total), 0), [series]);
  const seriesTotal = useMemo(() => series.reduce((s, p) => s + p.total, 0), [series]);
  const seriesAvg = series.length > 0 ? seriesTotal / series.length : 0;
  const peakIndex = useMemo(() => {
    if (seriesMax <= 0) return -1;
    return series.findIndex((p) => p.total === seriesMax);
  }, [series, seriesMax]);

  useEffect(() => {
    setSelectedBar(null);
  }, [chartMode]);

  const activeBar = selectedBar ?? (peakIndex >= 0 ? peakIndex : series.length - 1);
  const activePoint = series[activeBar];

  const CHART_HEIGHT = 128;
  const barHeight = (v: number) => {
    if (seriesMax <= 0) return 3;
    if (v <= 0) return 3;
    return Math.max(6, (v / seriesMax) * (CHART_HEIGHT - 8));
  };

  const tooltipWidth = 150;
  const tooltipLeft = useMemo(() => {
    if (!chartWidth || series.length === 0) return 0;
    const center = ((activeBar + 0.5) / series.length) * chartWidth;
    return Math.min(Math.max(center - tooltipWidth / 2, 0), chartWidth - tooltipWidth);
  }, [chartWidth, activeBar, series.length]);

  /* ---------------- Categories ---------------- */


  /* ---------------- Recent ---------------- */

  const RECENT_LIMIT = 6;
  const bankById = useMemo(() => new Map(banks.map((b) => [b.id, b])), [banks]);
  // A bank chip already names the account, so rows skip the per-row bank badge.
  const isBankFilter = typeof activityFilter !== 'string';
  const recent = useMemo(() => {
    const topKeys = new Set(categories.filter((c) => c.key !== 'others').map((c) => c.key));
    return filterActivity(activity, activityFilter)
      .filter((tx) => {
        if (!categoryFilter) return true;
        if (tx.type === 'credit') return false;
        const key = (tx.category || 'other').toLowerCase().trim();
        if (categoryFilter === 'others') return !topKeys.has(key);
        return key === categoryFilter;
      })
      .slice(0, RECENT_LIMIT);
  }, [activity, activityFilter, categoryFilter, categories]);

  const filterLabel = categoryFilter ? categories.find((c) => c.key === categoryFilter)?.label : null;

  /* ---------------- Banners ---------------- */

  // Cards come from the published release (or the built-in six); who sees which is decided
  // here, on the phone, from data that never leaves it.
  const homeCards = useHomeCardsStore((st) => st.cards);
  const hasBudget = useBudgetStore((st) => st.budgets.length > 0);
  // Payments we weren't sure about: asked about first, until answered
  const reviewCount =
    useIncomeStore((st) => st.incomeRecords.reduce((n, r) => n + (isNeedsReview(r as any) ? 1 : 0), 0)) +
    useTransactionStore((st) => st.transactions.reduce((n, t: any) => n + (isNeedsReview(t) ? 1 : 0), 0));
  // Entries the re-check removed on its own, until the user has seen them (each has an Undo)
  const fixedCount = useAutoFixStore((st) => unseenCount(st.fixes, Date.now()));
  const [reviewOpen, setReviewOpen] = useState(false);
  const banners = useMemo((): CarouselBanner[] => {
    const scrollToBreakdown = () =>
      scrollRef.current?.scrollTo({ y: Math.max(breakdownY.current - 12, 0), animated: true });
    const actions: Record<ActionKey, (() => void) | undefined> = {
      add_bank: props.onAddBank,
      setup_tracking: props.onSetupTracking,
      open_cash: props.onOpenCash,
      open_voice: props.onOpenVoice,
      open_regent: props.onOpenRegent,
      breakdown: scrollToBreakdown,
      open_budgets: props.onOpenBudgets,
      open_goals: props.onOpenGoals,
      open_calendar: props.onOpenCalendar,
      // Share the user's own tracked invite link (same as the Invite a friend screen), so sign-ups are credited.
      // If it can't be loaded, open that screen instead: it shows the error and a retry.
      invite: async () => {
        try {
          const link = (await attributionService.getMyInvite())?.link;
          if (link) {
            Share.share({ message: buildInviteMessage(link, useAuthStore.getState().user?.name) }).catch(() => {});
            return;
          }
        } catch {
          // fall through to the invite screen
        }
        props.onOpenInvite?.();
      },
      url: undefined,
    };
    const now = new Date();
    const visible = selectCards(homeCards, {
      platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
      hasBanks,
      smsTrackingOn,
      hasCash: !!props.hasCash,
      hasBudget,
      usedVoice: props.usedVoice,
      // A bonus would make "you kept X%" look better than a normal cycle really is.
      income: props.regularIncome ?? income,
      // A yearly payment would make a normal cycle look overspent.
      spent: props.regularSpent ?? spent,
      firstName: userName,
      today: localDay(now),
      monthName: now.toLocaleDateString('en-IN', { month: 'long' }),
    });
    // A card whose screen this build can't open (e.g. no cash wallet handler) is skipped
    const canOpen = (a: ActionKey) => (a !== 'open_cash' || !!props.onOpenCash) && (a !== 'open_voice' || !!props.onOpenVoice);
    const reviewBanner: CarouselBanner[] =
      reviewCount > 0
        ? [
            {
              key: 'needs_review',
              title: `${reviewCount} payment${reviewCount === 1 ? '' : 's'} need${reviewCount === 1 ? 's' : ''} a quick look`,
              cta: 'Check now',
              art: 'sms',
              theme: PRESETS.forest,
              onPress: () => setReviewOpen(true),
            },
          ]
        : fixedCount > 0
          ? [
              {
                key: 'auto_fixed',
                title: `${fixedCount} entr${fixedCount === 1 ? 'y was' : 'ies were'} removed automatically`,
                cta: 'See them',
                art: 'sms',
                theme: PRESETS.forest,
                onPress: () => setReviewOpen(true),
              },
            ]
          : [];
    return reviewBanner.concat(visible
      .filter(({ card }) => canOpen(card.action))
      .map(({ card, title, shownAs }) => ({
        key: card.id,
        title:
          props.periodWord === 'cycle'
            ? title.replace(/\bthis month\b/gi, 'this cycle')
            : props.periodWord === 'rolling'
              ? title.replace(/\bthis month\b/gi, 'in the last 30 days')
              : title,
        cta: card.cta,
        art: card.art,
        theme: themeFor(card, shownAs ?? undefined),
        onPress:
          card.action === 'url'
            ? () => {
                if (card.url?.startsWith('https://')) Linking.openURL(card.url).catch(() => {});
              }
            : actions[card.action],
      })));
  }, [
    reviewCount,
    fixedCount,
    homeCards,
    hasBudget,
    hasBanks,
    income,
    spent,
    smsTrackingOn,
    userName,
    props.hasCash,
    props.onAddBank,
    props.onSetupTracking,
    props.onOpenCash,
    props.onOpenRegent,
    props.onOpenBudgets,
    props.onOpenGoals,
    props.onOpenCalendar,
    props.onOpenInvite,
    props.regularIncome,
    props.regularSpent,
    props.onOpenVoice,
    props.usedVoice,
    props.periodWord,
  ]);


  /* ---------------- Render ---------------- */

  const money = (v: number, decimals = 0) => (hidden ? '₹ •••••' : formatINR(v, decimals));
  const firstName = (userName || '').trim().split(' ')[0];


  return (
    <RupeeRefreshScrollView
      ref={scrollRef}
      onScroll={(e) => {
        homeScrollY.current = e.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={32}
      style={styles.container}
      contentContainerStyle={{ paddingBottom: bottomInset + 110 }}
      showsVerticalScrollIndicator={false}
      onLayout={() => {
        if (Platform.OS === 'android') {
          NativeModules?.NativeStorage?.notifyAppReady?.();
        }
      }}
      refreshing={refreshing}
        onRefresh={props.onRefresh}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          style={styles.headerLeft}
          onPress={props.onOpenMenu}
          accessibilityRole="button"
          accessibilityLabel="Open menu"
        >
          <View style={styles.logo}>
            <Image source={require('../../assets/insideicon.png')} style={styles.logoImage} resizeMode="cover" />
          </View>
          <View>
            <Text style={styles.greeting}>{greetingForNow()}</Text>
            <Text style={styles.name} numberOfLines={1}>
              {firstName || 'Welcome back'}
            </Text>
          </View>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 10 }}>
        {props.onOpenScanPay ? (
          <Pressable style={styles.bellBtn} onPress={props.onOpenScanPay} accessibilityRole="button" accessibilityLabel="Scan & pay">
            <MaterialCommunityIcons name="qrcode-scan" size={19} color={colors.text} />
          </Pressable>
        ) : null}
        <Pressable
          style={styles.bellBtn}
          onPress={props.onOpenNotifications}
          accessibilityRole="button"
          accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        >
          <Feather name="bell" size={20} color={colors.text} />
          {unreadCount > 0 && <View style={styles.bellDot} />}
        </Pressable>
        </View>
      </View>

      {/* How fresh the numbers are: a failed refresh says so instead of silently showing old data */}
      {freshness ? (
        <View style={[styles.freshness, styles.freshnessWarn]} accessibilityRole="alert">
          <Feather name="wifi-off" size={14} color={isDark ? '#FFC870' : '#8A5A00'} />
          <Text style={styles.freshnessText}>{freshness.text}</Text>
        </View>
      ) : null}

      {/* Hero net worth card */}
      <TourTarget id="home.networth" insetX={16} insetTop={4}>
      <Animated.View>
        <PressableScale onPress={props.onOpenNetWorth} style={styles.hero} accessibilityLabel="Open net worth details">
          <View onLayout={(e: LayoutChangeEvent) => setHeroWidth(e.nativeEvent.layout.width)}>
            <View style={[styles.heroRing, { width: 240, height: 240, borderRadius: 120, right: -90, top: -110 }]} />
            <View style={[styles.heroRing, { width: 150, height: 150, borderRadius: 75, right: -45, top: -65, borderColor: 'rgba(184, 243, 107, 0.22)' }]} />

            <View style={styles.heroTopRow}>
              <Text style={styles.heroLabel}>Net worth</Text>
              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  setHidden((h) => !h);
                }}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={hidden ? 'Show balances' : 'Hide balances'}
              >
                <Feather name={hidden ? 'eye-off' : 'eye'} size={18} color={MIST} />
              </Pressable>
            </View>

            <View style={styles.heroAmountRow}>
              {hidden ? (
                <Text style={styles.heroAmount}>₹ •••••</Text>
              ) : (
                <>
                  <Text style={styles.heroAmount}>₹{netWorthWhole}</Text>
                  <Text style={styles.heroPaise}>{netWorthPaise}</Text>
                </>
              )}
            </View>

            {spark.d ? (
              <Svg width="100%" height={64} style={{ marginTop: 10 }}>
                <Path d={spark.d} stroke={LIME} strokeWidth={2.5} fill="none" strokeLinecap="round" />
                <Circle cx={spark.lastX} cy={spark.lastY} r={10} stroke={LIME} strokeOpacity={0.35} strokeWidth={2} fill="none" />
                <Circle cx={spark.lastX} cy={spark.lastY} r={5} fill={LIME} />
              </Svg>
            ) : (
              <View style={{ height: 18 }} />
            )}

            {props.flowPeriod ? (
              <View style={styles.flowPeriodRow}>
                <View style={styles.flowPeriodLine} />
                <Text style={styles.flowPeriodText} numberOfLines={1}>
                  {props.flowPeriod}
                </Text>
                <View style={styles.flowPeriodLine} />
              </View>
            ) : null}

            <View style={styles.flowRow}>
              <View style={styles.flowTile}>
                <View style={styles.flowLabelRow}>
                  <View style={[styles.flowIcon, { backgroundColor: LIME }]}>
                    <Feather name="arrow-down-left" size={12} color={FOREST} />
                  </View>
                  <Text style={styles.flowLabel}>Money in</Text>
                </View>
                <Text style={styles.flowValue}>{money(animatedIncome)}</Text>
              </View>
              <View style={styles.flowTile}>
                <View style={styles.flowLabelRow}>
                  <View style={[styles.flowIcon, { backgroundColor: CORAL }]}>
                    <Feather name="arrow-up-right" size={12} color="#3A0D00" />
                  </View>
                  <Text style={styles.flowLabel}>Money out</Text>
                </View>
                <Text style={styles.flowValue}>{money(animatedSpent)}</Text>
              </View>
            </View>

            {props.cycleCaption ? (
              <Pressable
                onPress={props.onPressCycleCaption}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${props.cycleCaption} Change salary day`}
                style={styles.cycleRow}
              >
                <Feather name="calendar" size={12} color={MIST} />
                <Text style={styles.cycleText}>{props.cycleCaption}</Text>
                <Feather name="chevron-right" size={14} color={MIST} />
              </Pressable>
            ) : null}

            {props.salaryMark?.kind === 'mark' ? (
              <Pressable
                onPress={(e) => {
                  e?.stopPropagation?.();
                  props.salaryMark?.onPress();
                }}
                hitSlop={6}
                accessibilityRole="button"
                style={({ pressed }) => [styles.markBtn, pressed && { opacity: 0.8 }]}
              >
                <Feather name="plus" size={14} color={FOREST} />
                <Text style={styles.markText} numberOfLines={1}>{`${props.salaryMark.what ?? 'Salary'} received? Add it`}</Text>
                <Feather name="chevron-right" size={14} color={FOREST} />
              </Pressable>
            ) : props.salaryMark?.kind === 'undo' ? (
              <View style={styles.addedPill}>
                <Feather name="check" size={14} color={LIME} />
                <Text style={styles.addedText} numberOfLines={1}>{props.salaryMark.label ?? `${props.salaryMark.what ?? 'Salary'} marked received`}</Text>
                <Pressable
                  onPress={(e) => {
                    e?.stopPropagation?.();
                    props.salaryMark?.onPress();
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Undo: ${props.salaryMark.label ?? 'salary received'}`}
                  style={({ pressed }) => [styles.undoChip, pressed && { opacity: 0.8 }]}
                >
                  <Text style={styles.markText}>Undo</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </PressableScale>
      </Animated.View>
      </TourTarget>

      {/* A new user's one next step */}
      {props.startHere ? (
        <TourTarget id="home.starthere" insetX={16} insetTop={12}>
          <View style={styles.startHere}>
            <View style={styles.startHereTop}>
              <Text style={styles.startHereEyebrow}>{props.startHere.eyebrow}</Text>
              <Pressable onPress={props.startHere.onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Hide this card">
                <Feather name="x" size={16} color={FOREST} />
              </Pressable>
            </View>
            <Text style={styles.startHereTitle}>{props.startHere.title}</Text>
            <Text style={styles.startHereBody}>{props.startHere.body}</Text>
            <Pressable
              onPress={props.startHere.onPress}
              style={({ pressed }) => [styles.startHereCta, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
            >
              <Text style={styles.startHereCtaText}>{props.startHere.cta}</Text>
            </Pressable>
          </View>
        </TourTarget>
      ) : null}

      {/* "When does your salary come?" until answered */}
      {props.paydayQuestion ?? null}

      {/* Banner carousel: its own component, so its timer doesn't redraw the whole dashboard */}
      <Animated.View>
        <BannerCarousel banners={banners} styles={styles} screenWidth={screenWidth} />
      </Animated.View>
      <NeedsReviewSheet visible={reviewOpen} onClose={() => setReviewOpen(false)} />

      {/* Quick actions */}
      <TourTarget id="home.quick" insetX={8}>
      <Animated.View style={styles.quickRow}>
        {[
          // Most used first: add a spend, then money with friends, then bills by date, then subscriptions
          { label: 'Add expense', icon: 'plus' as const, onPress: props.onAddExpense, bg: FOREST, fg: LIME },
          { label: 'Borrow & Lend', icon: 'users' as const, onPress: props.onOpenBorrowLend, bg: isDark ? 'rgba(255, 138, 107, 0.18)' : '#FFE3D6', fg: isDark ? '#FFB29E' : '#A63A12' },
          { label: 'Calendar', icon: 'calendar' as const, onPress: props.onOpenCalendar, bg: isDark ? 'rgba(59, 130, 246, 0.18)' : '#DCEBFF', fg: isDark ? '#93C5FD' : '#1450A3' },
          { label: 'Subscriptions', icon: 'repeat' as const, onPress: props.onOpenSubscriptions, bg: isDark ? 'rgba(167, 139, 250, 0.18)' : '#ECE6FF', fg: isDark ? '#C4B5FD' : '#4B2DB8' },
        ].map((a) => (
          <PressableScale key={a.label} onPress={a.onPress} style={styles.quickItem} accessibilityLabel={a.label}>
            <View style={[styles.quickTile, { backgroundColor: a.bg }]}>
              <Feather name={a.icon} size={22} color={a.fg} />
            </View>
            <Text style={styles.quickLabel} numberOfLines={1}>
              {a.label}
            </Text>
          </PressableScale>
        ))}
      </Animated.View>
      </TourTarget>

      {/* Daily spending histogram */}
      <Animated.View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.cardTitle}>{chartMode === 'month' ? 'Daily spending' : 'This week'}</Text>
            <Text style={styles.cardSubtitle}>
              {hidden
                ? 'Amounts hidden'
                : `${chartMode === 'month' ? new Date().toLocaleDateString('en-IN', { month: 'long' }) : 'Last 7 days'}, ${formatINR(seriesAvg)} a day on average`}
            </Text>
          </View>
          <View style={styles.segment}>
            {(['week', 'month'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setChartMode(m)}
                style={[styles.segmentBtn, chartMode === m && styles.segmentBtnActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: chartMode === m }}
              >
                <Text style={[styles.segmentText, chartMode === m && styles.segmentTextActive]}>
                  {m === 'week' ? 'Week' : 'Month'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View
          style={{ height: CHART_HEIGHT + 34, marginTop: 14 }}
          onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
        >
          {activePoint && seriesMax > 0 && !hidden && (
            <View style={[styles.tooltip, { left: tooltipLeft, width: tooltipWidth }]}>
              <Text style={styles.tooltipText} numberOfLines={1}>
                {activePoint.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: {formatINR(activePoint.total)}
              </Text>
              {activePoint.topMerchant ? (
                <Text style={styles.tooltipSub} numberOfLines={1}>
                  Mostly {activePoint.topMerchant}
                </Text>
              ) : null}
            </View>
          )}

          {seriesMax > 0 && (
            <View
              style={[styles.avgLine, { bottom: barHeight(seriesAvg) }]}
              pointerEvents="none"
            >
              <Text style={styles.avgLabel}>avg</Text>
            </View>
          )}

          <View style={[styles.barsRow, { height: CHART_HEIGHT, gap: series.length > 14 ? 3 : 8 }]}>
            {series.map((p, i) => {
              const isToday = i === series.length - 1;
              const isActive = i === activeBar;
              const isPeak = i === peakIndex;
              const color = isActive
                ? isPeak
                  ? AMBER
                  : GREEN
                : isToday
                  ? GREEN
                  : isPeak
                    ? hexToRgba(AMBER, 0.55)
                    : isDark
                      ? 'rgba(45, 186, 78, 0.28)'
                      : '#CFE9D9';
              return (
                <Pressable
                  key={p.date.toDateString()}
                  style={styles.barHit}
                  onPress={() => setSelectedBar(i)}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}, ${formatINR(p.total)}`}
                >
                  <GrowBar height={barHeight(p.total)} color={color} delay={i * 18} />
                </Pressable>
              );
            })}
          </View>

          <View style={styles.axisRow}>
            {chartMode === 'month' ? (
              <>
                <Text style={styles.axisText}>1</Text>
                {series.length > 10 && <Text style={styles.axisText}>{Math.ceil(series.length / 2)}</Text>}
                <Text style={[styles.axisText, styles.axisToday]}>Today</Text>
              </>
            ) : (
              series.map((p, i) => (
                <Text
                  key={p.date.toDateString()}
                  style={[styles.axisText, { flex: 1, textAlign: 'center' }, i === series.length - 1 && styles.axisToday]}
                >
                  {p.date.toLocaleDateString('en-IN', { weekday: 'narrow' })}
                </Text>
              ))
            )}
          </View>
        </View>

        {seriesMax === 0 && (
          <Text style={styles.emptyText}>No spending recorded in this period yet.</Text>
        )}
      </Animated.View>

      {/* Where it went */}
      {(categories.length > 0 || !!props.petalView) && (
        <TourTarget id="home.petals" insetX={16} insetTop={18}>
        <Animated.View
          style={[styles.card, styles.petalCard]}
          onLayout={(e) => {
            breakdownY.current = e.nativeEvent.layout.y;
          }}
        >
          <SpendingPetalCard
            categories={props.petalView ? props.petalView.categories : categories}
            selectedKey={props.petalView ? pastPetal : categoryFilter}
            onSelect={props.petalView ? setPastPetal : setCategoryFilter}
            onOpenBudgets={props.onOpenBudgets}
            hidden={hidden}
            monthLabel={props.petalView?.periodLabel || props.periodLabel || new Date().toLocaleDateString('en-IN', { month: 'long' })}
            previousMonthShort={props.petalView?.previousLabel || props.previousPeriodLabel || new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString('en-IN', { month: 'short' })}
            previousTotal={props.petalView ? props.petalView.previousTotal : props.previousSpentSamePeriod}
            font={font}
            cycleNav={props.cycleNav}
          />
        </Animated.View>
        </TourTarget>
      )}

      {/* Recent */}
      <Animated.View style={[styles.card, { paddingBottom: 6 }]}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardTitle}>{filterLabel ? `Recent in ${filterLabel}` : 'Recent'}</Text>
          {filterLabel ? (
            <Pressable onPress={() => setCategoryFilter(null)} hitSlop={10} accessibilityRole="button">
              <Text style={styles.linkText}>Show all</Text>
            </Pressable>
          ) : props.onSeeAllTransactions && activity.length > 0 ? (
            <Pressable onPress={props.onSeeAllTransactions} hitSlop={10} accessibilityRole="button">
              <Text style={styles.linkText}>See all</Text>
            </Pressable>
          ) : null}
        </View>

        {activity.length > 0 && (
          <View style={{ marginHorizontal: -18 }}>
            <ActivityFilterChips
              value={activityFilter}
              onChange={setActivityFilter}
              banks={banks}
              font={font}
              inset={18}
              style={{ paddingTop: 12, paddingBottom: 4 }}
            />
          </View>
        )}

        {recent.length === 0 ? (
          <Text style={[styles.emptyText, { marginBottom: 14 }]}>
            {syncStatus === 'error' && activity.length === 0 ? 'Unable to connect to server. Pull down to retry.' : activity.length === 0 ? 'No transactions yet.' : 'No transactions match this filter.'}
          </Text>
        ) : (
          recent.map((tx, i) => (
            <ActivityRow
              key={tx.id}
              tx={tx}
              bank={!isBankFilter && tx.bankProfileId ? bankById.get(tx.bankProfileId) : undefined}
              hidden={hidden}
              divider={i < recent.length - 1}
              font={font}
              onPress={props.onOpenTransaction}
            />
          ))
        )}
      </Animated.View>
    </RupeeRefreshScrollView>
  );
};

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const getStyles = (
  colors: any,
  isDark: boolean,
  font: { display?: string; displayBold?: string; body?: string; bodySemi?: string; bodyBold?: string }
) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: isDark ? colors.background : '#F3F6F4',
    },

    // "Couldn't refresh" note above the hero
    freshness: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 16,
      marginBottom: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 16,
    },
    freshnessWarn: {
      backgroundColor: isDark ? 'rgba(255, 176, 32, 0.14)' : '#FFF4DB',
    },
    freshnessText: {
      flex: 1,
      fontSize: 12.5,
      lineHeight: 17,
      color: colors.text,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '600',
    },

    // Header
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 12,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      marginRight: 12,
    },
    logo: {
      width: 42,
      height: 42,
      borderRadius: 13,
      overflow: 'hidden',
      backgroundColor: FOREST,
    },
    logoImage: {
      width: '100%',
      height: '100%',
    },
    greeting: {
      fontSize: 13,
      color: colors.textSecondary,
      fontFamily: font.body,
    },
    name: {
      fontSize: 19,
      color: colors.text,
      fontFamily: font.displayBold,
      fontWeight: font.displayBold ? undefined : '700',
      letterSpacing: -0.3,
    },
    bellBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bellDot: {
      position: 'absolute',
      top: 10,
      right: 11,
      width: 9,
      height: 9,
      borderRadius: 5,
      backgroundColor: '#FF5A36',
      borderWidth: 2,
      borderColor: colors.card,
    },

    // Where it went (petal chart on the forest card)
    petalCard: {
      backgroundColor: FOREST,
      borderWidth: 0,
      borderRadius: 28,
      overflow: 'hidden',
    },

    // Hero
    hero: {
      marginHorizontal: 16,
      marginTop: 4,
      backgroundColor: FOREST,
      borderRadius: 28,
      padding: 22,
      paddingBottom: 18,
      overflow: 'hidden',
    },
    heroRing: {
      position: 'absolute',
      borderWidth: 1,
      borderColor: 'rgba(184, 243, 107, 0.16)',
    },
    heroTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    heroLabel: {
      fontSize: 14,
      color: MIST,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '500',
    },
    heroAmountRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      marginTop: 6,
    },
    heroAmount: {
      fontSize: 44,
      color: '#FFFFFF',
      fontFamily: font.display,
      fontWeight: font.display ? undefined : '800',
      letterSpacing: -1.5,
      fontVariant: ['tabular-nums'],
    },
    heroPaise: {
      fontSize: 24,
      color: MIST,
      fontFamily: font.displayBold,
      fontWeight: font.displayBold ? undefined : '700',
      marginLeft: 2,
    },
    flowRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 10,
    },
    flowPeriodRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 8,
    },
    flowPeriodLine: {
      flex: 1,
      height: 1,
      backgroundColor: 'rgba(181, 206, 193, 0.22)',
    },
    flowPeriodText: {
      fontSize: 12,
      color: MIST,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '500',
    },
    flowTile: {
      flex: 1,
      backgroundColor: FOREST_RAISED,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    flowLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    flowIcon: {
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    flowLabel: {
      fontSize: 12,
      color: MIST,
      fontFamily: font.body,
    },
    flowValue: {
      fontSize: 20,
      color: '#FFFFFF',
      marginTop: 6,
      fontFamily: font.displayBold,
      fontWeight: font.displayBold ? undefined : '700',
      fontVariant: ['tabular-nums'],
    },
    cycleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      marginTop: 10,
    },
    markBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: 12,
      height: 32,
      paddingLeft: 12,
      paddingRight: 10,
      borderRadius: 16,
      backgroundColor: LIME,
    },
    markText: {
      fontSize: 12,
      color: FOREST,
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
      flexShrink: 1,
    },
    addedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      maxWidth: '100%',
      marginTop: 12,
      height: 32,
      paddingLeft: 12,
      paddingRight: 3,
      borderRadius: 16,
      backgroundColor: 'rgba(184, 243, 107, 0.16)',
    },
    addedText: {
      fontSize: 12,
      color: LIME,
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
      flexShrink: 1,
    },
    undoChip: {
      height: 26,
      paddingHorizontal: 10,
      borderRadius: 13,
      backgroundColor: LIME,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cycleText: {
      flex: 1,
      fontSize: 12,
      lineHeight: 16,
      color: MIST,
      fontFamily: font.body,
    },

    // Banners
    banner: {
      height: 150,
      borderRadius: 24,
      overflow: 'hidden',
    },
    dots: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 6,
      paddingTop: 12,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : '#B9C7C0',
    },
    dotActive: {
      width: 18,
      backgroundColor: isDark ? LIME : FOREST,
    },

    // Quick actions
    startHere: {
      marginHorizontal: 16,
      marginTop: 12,
      borderRadius: 22,
      backgroundColor: LIME,
      padding: 16,
    },
    startHereTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    startHereEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, color: FOREST, fontFamily: font.bodyBold },
    startHereTitle: { fontSize: 19, letterSpacing: -0.3, color: FOREST, marginTop: 4, fontFamily: font.display, fontWeight: font.display ? undefined : '800' },
    startHereBody: { fontSize: 13, lineHeight: 18, color: '#173F2F', marginTop: 3, fontFamily: font.body },
    startHereCta: { alignSelf: 'flex-start', marginTop: 12, height: 38, paddingHorizontal: 16, borderRadius: 19, backgroundColor: FOREST, alignItems: 'center', justifyContent: 'center' },
    startHereCtaText: { fontSize: 13, fontWeight: '700', color: LIME, fontFamily: font.bodyBold },
    quickRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingTop: 18,
    },
    // Equal share of the row, so "Borrow & Lend" fits at the same text size as the others.
    quickItem: {
      flex: 1,
      alignItems: 'center',
      gap: 8,
    },
    quickTile: {
      width: 60,
      height: 60,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickLabel: {
      fontSize: 12,
      color: colors.text,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '600',
    },

    // Cards
    card: {
      marginHorizontal: 16,
      marginTop: 18,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: isDark ? colors.border : '#E1E9E4',
      borderRadius: 24,
      padding: 18,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    cardTitle: {
      fontSize: 18,
      color: colors.text,
      fontFamily: font.displayBold,
      fontWeight: font.displayBold ? undefined : '700',
    },
    cardSubtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 2,
      fontFamily: font.body,
    },
    linkText: {
      fontSize: 13,
      color: isDark ? LIME : '#0B6B3A',
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '600',
    },
    emptyText: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 8,
      fontFamily: font.body,
    },

    // Segmented control
    segment: {
      flexDirection: 'row',
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#EEF3F0',
      borderRadius: 999,
      padding: 3,
    },
    segmentBtn: {
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    segmentBtnActive: {
      backgroundColor: isDark ? LIME : FOREST,
    },
    segmentText: {
      fontSize: 12,
      color: colors.textSecondary,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '600',
    },
    segmentTextActive: {
      color: isDark ? FOREST : '#FFFFFF',
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
    },

    // Chart
    tooltip: {
      position: 'absolute',
      top: 0,
      backgroundColor: isDark ? '#EAF2EE' : '#0B1F17',
      borderRadius: 10,
      paddingHorizontal: 9,
      paddingVertical: 5,
      zIndex: 5,
    },
    tooltipText: {
      fontSize: 11,
      color: isDark ? '#0B1F17' : '#FFFFFF',
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
    },
    tooltipSub: {
      fontSize: 10,
      color: isDark ? '#3A4A42' : '#B5CEC1',
      marginTop: 1,
      fontFamily: font.body,
    },
    avgLine: {
      position: 'absolute',
      left: 0,
      right: 0,
      marginBottom: 22,
      borderTopWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: isDark ? 'rgba(255,255,255,0.28)' : '#9DB2A7',
      zIndex: 2,
    },
    avgLabel: {
      position: 'absolute',
      right: 0,
      top: -16,
      fontSize: 10,
      color: colors.textSecondary,
      backgroundColor: colors.card,
      paddingLeft: 4,
      fontFamily: font.body,
    },
    barsRow: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 22,
      flexDirection: 'row',
      alignItems: 'flex-end',
    },
    barHit: {
      flex: 1,
      height: '100%',
      justifyContent: 'flex-end',
    },
    axisRow: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    axisText: {
      fontSize: 11,
      color: colors.textSecondary,
      fontFamily: font.body,
    },
    axisToday: {
      color: isDark ? LIME : '#0B6B3A',
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
    },

    // Recent
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 14,
    },
    txDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    txAvatar: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    txInitial: {
      fontSize: 16,
      fontFamily: font.bodyBold,
      fontWeight: font.bodyBold ? undefined : '700',
    },
    txName: {
      fontSize: 15,
      color: colors.text,
      fontFamily: font.bodySemi,
      fontWeight: font.bodySemi ? undefined : '600',
    },
    txMeta: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 2,
      fontFamily: font.body,
    },
    txAmount: {
      fontSize: 16,
      color: colors.text,
      fontFamily: font.displayBold,
      fontWeight: font.displayBold ? undefined : '700',
      fontVariant: ['tabular-nums'],
    },
  });