// Application Navigation & Screen Hierarchy (Clean Bundle)
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  TextInput,
  FlatList,
  ActivityIndicator,
  Dimensions,
  Platform,
  Keyboard,
  RefreshControl,
  Modal,
  Image,
  Alert,
  Pressable,
  useWindowDimensions,
  StyleProp,
  ViewStyle,
  AppState,
  AppStateStatus,
  PanResponder,
  Animated as RNAnimated,
  NativeModules,
} from 'react-native';

const runWhenIdle = (cb: () => void): { cancel: () => void } => {
  if (typeof (globalThis as any).requestIdleCallback === 'function') {
    const id = (globalThis as any).requestIdleCallback(cb);
    return { cancel: () => (globalThis as any).cancelIdleCallback(id) };
  }
  const timer = setTimeout(cb, 100);
  return { cancel: () => clearTimeout(timer) };
};
import { NavigationContainer, useFocusEffect, createNavigationContainerRef, useNavigation } from '@react-navigation/native';
import { createMaterialTopTabNavigator, MaterialTopTabBarProps } from '@react-navigation/material-top-tabs';

import { navigationRef } from './navigationRef';
import { initTransactionAlertLinks } from '../features/transactionAlert/openAlertLink';
import { isAlertLink } from '../features/transactionAlert/alertLink';
export { navigationRef };
import { createNativeStackNavigator, NativeStackNavigationOptions } from '@react-navigation/native-stack';
import * as Font from 'expo-font';
import { SafeAreaProvider, useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  withDelay,
  withSpring,
  cancelAnimation,
  FadeIn,
  Easing,
  interpolate,
  runOnJS,
} from 'react-native-reanimated';
import { KeyboardAvoidingView, useKeyboardHandler } from 'react-native-keyboard-controller';
import { Canvas, Group, Path, Skia } from '@shopify/react-native-skia';

import { mmkvStorage } from '../db/mmkv';
import { useSyncDb } from '../services/useSyncDb';
import { CategoryIcon } from '../components/CategoryIcon';
import { getCategory, getCategoryColor } from '../constants/categories';
import { GoalsScreen } from './GoalsScreen';
import { RegentChatScreen } from './RegentChatScreen';
import { UpdateModal } from './UpdateModal';
import { AppSplashScreen } from '../components/AppSplashScreen';
import { NotificationPermissionModal } from '../components/NotificationPermissionModal';
import { SmsPermissionModal } from '../components/SmsPermissionModal';
import { TermsAndConditionsModal } from '../components/TermsAndConditionsModal';
import { consentIsOutdated } from '../services/consentVersions';
import { useUpdateBeforeTerms } from '../hooks/useUpdateBeforeTerms';
import { PRIVACY_VERSION, TERMS_VERSION } from '../constants/legalContent';
import { PrivacyPolicyModal } from '../components/PrivacyPolicyModal';
import { smsPermissionService } from '../services/smsPermissionService';
import { updateService, UpdateInfo } from '../services/updateService';
import { getExecutiveGreeting, getSessionGreeting } from '../constants/aiGreetings';
import { isExcludedFromBudget, budgetService, recurringBillsFrom } from '../services/budgetService';
import { spendableBalance, salaryCreditsFrom } from '../services/moneyCycleService';
import { deleteTransaction } from '../services/addTransaction';
import { SalaryReceivedSheet } from '../features/salaryReceived/SalaryReceivedSheet';
import { useSalaryAddedStore, addedToday } from '../features/salaryReceived/salaryAddedStore';
import { attributedTime, billsDueBetween } from '../utils/recurringBills';
import { safeToSpend } from '../utils/billPacing';
import {
  EXECUTIVE_PROMPT_SETS,
  getWeeklySetIndex,
  getRandomCardIndex,
} from '../constants/executivePrompts';
import { QuickActionsRow } from '../components/QuickActionsRow';
import { FinancialCalendarScreen } from '../screens/FinancialCalendarScreen';
import { BorrowLendScreen } from '../screens/BorrowLendScreen';
import { SubscriptionsScreen } from '../features/subscriptions/SubscriptionsScreen';
import { SubscriptionDetailScreen } from '../features/subscriptions/SubscriptionDetailScreen';
import { SubscriptionEditScreen } from '../features/subscriptions/SubscriptionEditScreen';
import { startSubscriptionReminders } from '../features/subscriptions/subscriptionReminders';
import { PersonDetailScreen } from '../screens/PersonDetailScreen';
import { NetWorthScreen } from '../screens/NetWorthScreen';
import { useNetWorth } from '../hooks/useNetWorth';
import { fromMinor } from '../utils/money';
import { ReviewTransactionsModal } from './ReviewTransactionsModal';
import { AdminDashboardScreen } from '../features/admin/AdminDashboardScreen';
import { AdminTabNavigator } from '../features/admin/AdminTabNavigator';
import { useMonthStart } from '../hooks/useMonthStart';
import { monthSummary } from '../utils/monthSummary';
import { useMoneyCycle } from '../hooks/useMoneyCycle';
import { useMoneyCycleSync } from '../hooks/useMoneyCycleSync';
import { useSubscriptionSync } from '../hooks/useSubscriptionSync';
import { samePointLastCycle, usualWindows, upcomingSecondSalary, isTransitionCycle } from '../utils/moneyCycle';
import { useMoneyCycleStore } from '../store/moneyCycleStore';
import { PaydayQuestionCard, paydayQuestionSnoozed } from '../components/PaydayQuestionCard';
import { isPensioner } from '../constants/occupations';
import { yearlyMatcher, setAsidePerDay, setAsidePerMonth, yearlyDueSoon, monthLabel } from '../utils/yearlyCosts';
import { describeCycle, flowPeriodLabel } from '../utils/cycleLabels';

import {
  useTransactionStore,
  useBudgetStore,
  useGoalsStore,
  useAIStore,
  useAuthStore,
  useBankStore,
  usePeerStore,
  useThemeStore,
  useTheme,
  useNotificationStore,
  useAnalyticsStore,
  useIncomeStore,
  useConfirmStore,
  showGlobalConfirm,
  showGlobalAlert,
  rehydrateAllStores,
  useSecurityStore,
  AutoLockTimeout,
  useSidebarStore,
  useAppUpdateStore,
  useTermsModalStore,
  usePrivacyModalStore,
  useSyncStatusStore,
  useMaintenanceStore,
} from '../store';
import { biometricService } from '../services/biometricService';
import { BiometricLockOverlay } from '../components/BiometricLockOverlay';
import { AppSidebarDrawer } from '../components/AppSidebarDrawer';
import { AdminEmailConfigScreen } from '../features/admin/AdminEmailConfigScreen';
import { AdminHomeCardsScreen } from '../features/admin/AdminHomeCardsScreen';
import { AdminAiServicesScreen } from '../features/admin/AdminAiServicesScreen';
import { AdminMaintenanceScreen } from '../features/admin/AdminMaintenanceScreen';
import { AdminFeedbackScreen } from '../features/admin/feedback/AdminFeedbackScreen';
import { AdminFeedbackDetailScreen } from '../features/admin/feedback/AdminFeedbackDetailScreen';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { BrandWordmark } from '../components/BrandWordmark';
import { RegentTreeIcon } from '../components/RegentTreeIcon';
import { ProfileQuickSheetHost, useProfileQuickSheetStore } from '../components/ProfileQuickSheet';
import { StatusBar } from 'expo-status-bar';
import { authService } from '../services/authService';
import { notificationService } from '../services/notificationService';
import { getBackendUrl } from '../config/api';
const BACKEND_URL = getBackendUrl();
import { WelcomeScreen, LoginScreen, SignupScreen, AuthLandingScreen, GoogleSignupScreen } from './authScreens';
import { OnboardingScreen } from './OnboardingScreen';
import { AutoTrackingSetupScreen, TRACKING_SETUP_KEY } from './AutoTrackingSetupScreen';
import { syncService } from '../services/syncService';
import { MaintenanceScreen } from '../components/MaintenanceScreen';
import { installMaintenanceWatch, checkMaintenance, MAINTENANCE_POLL_MS } from '../services/maintenanceService';
import { BankDetailsModal } from './BankDetailsModal';
import { BanksScreen } from './BanksScreen';
import { MoneyScreen } from '../features/money/MoneyScreen';
import { AddBankModal } from './AddBankModal';
import { ProfileScreen } from './ProfileScreen';
import { EditProfileScreen } from './EditProfileScreen';
import { YearlyCostsScreen } from '../screens/YearlyCostsScreen';
import { EditBankScreen } from './EditBankScreen';
import { LinkDebitCardScreen } from './LinkDebitCardScreen';
import { ManualTransactionScreen } from './ManualTransactionScreen';
import { openVoiceEntry } from '../features/voice/openVoiceEntry';
import { AddTransactionHub } from '../features/globalScan/AddTransactionHub';
import { CycleListSheet } from '../components/CycleListSheet';
import { cyclesBack, cycleName, cycleRangeLabel, cycleShortName } from '../utils/cycleHistory';
import { useVoiceDiscovery } from '../features/voice/voiceDiscovery';
import { RegentVoiceBadge, VoiceTabOverlay } from '../features/voice/TabVoiceHints';
import { tourTargets } from '../features/tour/tourStore';
import { useHomeTour } from '../features/tour/useHomeTour';
import { TourOverlay } from '../features/tour/TourOverlay';
import { AdminTourScreen } from '../features/admin/AdminTourScreen';
import { TransactionDetailScreen } from './TransactionDetailScreen';
import { SettingsScreen } from './SettingsScreen';
import { WhatCountsScreen } from './WhatCountsScreen';
import { PasswordScreen } from './PasswordScreen';
import { PaymentNotificationScreen } from './PaymentNotificationScreen';
import { EmailReadingScreen } from './EmailReadingScreen';
import { ChooseAccountSheet } from '../features/emailAccounts/ChooseAccountSheet';
import { emailSyncService } from '../services/mail/emailSyncService';
import { PrivacyCenterScreen } from './PrivacyCenterScreen';
import { DataRightsScreen } from './DataRightsScreen';
import { SuggestFeatureScreen } from './SuggestFeatureScreen';
import { InviteFriendScreen } from './InviteFriendScreen';
import { AdminReferralsScreen } from '../features/admin/AdminReferralsScreen';
import { attributionService } from '../services/attributionService';
import { ReportBugScreen } from './ReportBugScreen';
import { BudgetScreen } from './BudgetScreen';
import { CreateBudgetScreen } from './CreateBudgetScreen';
import { HomeDashboard, DashboardCategory } from './HomeDashboard';
import { AllTransactionsScreen } from './AllTransactionsScreen';
import { CashWalletScreen } from './CashWalletScreen';
import { PfAccountScreen } from '../features/pf/PfAccountScreen';
import { CreditCardsScreen } from '../features/creditCards/CreditCardsScreen';
import { ToggleSquash } from '../components/ToggleSquash';
import { scanPayAvailable } from '../features/scanPay/scanPayService';
// Loaded only where its native code exists: importing it on an older build fails ("Cannot find native module 'ExpoCamera'").
const ScanPayScreen: React.ComponentType<any> | null = scanPayAvailable
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../features/scanPay/ScanPayScreen').ScanPayScreen
  : null;
import { epfoCatchup } from '../features/pf/epfoCatchup';
import { bankAccountsOnly, getCashProfile } from '../services/cashService';
import { useActivityFeed } from '../hooks/useActivityFeed';
import { smsCatchupService } from '../services/smsCatchupService';
import { recheckOldRows } from '../features/needsReview/recheckOldRows';
import * as Clipboard from 'expo-clipboard';
import { FormattedChatMessage } from '../components/FormattedChatMessage';
import {
  askChatbot,
  ChatMessage
} from '../services/aiService';
import { sanitizeTransactions } from '../services/sanitizer';
import { counterpartyName } from '../services/counterpartyService';

// Route React Native alerts to Regent Money's luxury GlobalConfirmModal across all platforms
Alert.alert = (title: string, message?: string, buttons?: any[]) => {
  if (!buttons || buttons.length <= 1) {
    showGlobalAlert(title, message || '', buttons?.[0]?.onPress);
  } else {
    const cancelBtn = buttons.find((b: any) => b.style === 'cancel') || buttons[0];
    const confirmBtn = buttons.find((b: any) => b !== cancelBtn) || buttons[1];
    showGlobalConfirm({
      title,
      message: message || '',
      cancelText: cancelBtn?.text || 'Cancel',
      confirmText: confirmBtn?.text || 'OK',
      isDestructive: confirmBtn?.style === 'destructive',
      icon: confirmBtn?.style === 'destructive' ? 'trash-2' : 'alert-triangle',
      onConfirm: confirmBtn?.onPress || (() => { }),
      onCancel: cancelBtn?.onPress,
    });
  }
};

// ----------------------------------------------------
// Bouncing Dots Component (Reanimated Typing Indicator)
// ----------------------------------------------------
const BouncingDot = ({ delay }: { delay: number }) => {
  const { colors } = useTheme();
  const styles = getStyles(colors);
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-10, { duration: 300 }),
          withTiming(0, { duration: 300 })
        ),
        -1,
        true
      )
    );
  }, [delay, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View style={[styles.typingDot, animatedStyle]} />
  );
};

const TypingIndicator = () => {
  const { colors } = useTheme();
  const styles = getStyles(colors);
  return (
    <View style={styles.typingContainer}>
      <BouncingDot delay={0} />
      <BouncingDot delay={150} />
      <BouncingDot delay={300} />
    </View>
  );
};

// ----------------------------------------------------
// 1. Dashboard Screen Component
// ----------------------------------------------------



// ----------------------------------------------------
// Web-Safe Chart Fallbacks (Skia is not bundled on Web)
// ----------------------------------------------------
const WebProjectionChart = ({ data }: { data: any[] }) => {
  if (!data || data.length === 0) return null;
  const sampled = data.length > 8
    ? data.filter((_, i) => i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 6) === 0)
    : data;
  const maxVal = Math.max(...data.map(d => Math.max(d.value || 0, d.invested || 0))) || 1;

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 120 }}>
        {sampled.map((item, idx) => {
          const valuePct = Math.max(12, Math.round(((item.value || 0) / maxVal) * 100));
          const investedPct = Math.max(10, Math.round(((item.invested || 0) / maxVal) * 100));
          return (
            <View key={idx} style={{ flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end', paddingHorizontal: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: '85%', gap: 3 }}>
                <View
                  style={{
                    width: 8,
                    height: `${investedPct}%`,
                    backgroundColor: 'rgba(250, 251, 252, 0.4)',
                    borderRadius: 3
                  }}
                />
                <View
                  style={{
                    width: 8,
                    height: `${valuePct}%`,
                    backgroundColor: '#2dba4e',
                    borderRadius: 3
                  }}
                />
              </View>
              <Text style={{ color: 'rgba(250, 251, 252, 0.5)', fontSize: 9, marginTop: 4 }}>
                Y{item.year}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

export const SPENDING_CHART_COLORS: Record<string, string> = {
  food: '#f59e0b',          // Warm Amber Orange
  dining: '#f59e0b',
  restaurant: '#f59e0b',
  groceries: '#10b981',     // Vibrant Emerald Green
  supermarket: '#10b981',
  shopping: '#ec4899',      // Magenta / Vivid Pink
  clothing: '#ec4899',
  entertainment: '#a855f7', // Electric Purple
  movies: '#a855f7',
  travel: '#0284c7',        // Sky Blue
  flight: '#0284c7',
  transport: '#06b6d4',     // Cyan
  cab: '#06b6d4',
  fuel: '#f43f5e',          // Coral / Rose
  bills: '#eab308',         // Gold / Yellow
  utilities: '#eab308',     // Gold / Yellow
  electricity: '#eab308',
  recharge: '#06b6d4',      // Cyan
  medical: '#ef4444',       // Crimson Red
  health: '#ef4444',
  education: '#14b8a6',     // Teal
  investments: '#16a34a',   // Bright Green
  self_transfer: '#6366f1', // Royal Indigo
  services: '#8b5cf6',      // Violet
  personal: '#d946ef',      // Fuchsia
  miscellaneous: '#64748b', // Slate Gray
  other: '#94a3b8',         // Neutral Slate
};

export const PALETTE_FALLBACK = [
  '#f59e0b', // Amber
  '#6366f1', // Indigo
  '#ec4899', // Pink
  '#10b981', // Emerald
  '#06b6d4', // Cyan
  '#f43f5e', // Rose
  '#a855f7', // Purple
  '#eab308', // Gold
  '#14b8a6', // Teal
  '#0284c7', // Sky Blue
  '#64748b', // Slate Gray
];

export const getSpendingCategoryColor = (categoryKey: string, _isDark?: boolean, index = 0): string => {
  return getCategoryColor(categoryKey);
};

interface SpendingDonutChartProps {
  data: { label: string; value: number; color: string }[];
  size?: number;
  strokeWidth?: number;
}

const SpendingDonutChart: React.FC<SpendingDonutChartProps> = ({
  data,
  size = 156,
  strokeWidth = 14,
}) => {
  const { colors, isDark } = useTheme();

  const total = useMemo(() => {
    return data.reduce((sum, item) => sum + (item.value || 0), 0);
  }, [data]);

  // Leave room for outer percentage badges around the ring
  const ringPadding = 48;
  const radius = (size - ringPadding) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const rect = useMemo(() => ({
    x: cx - radius,
    y: cy - radius,
    width: 2 * radius,
    height: 2 * radius,
  }), [cx, cy, radius]);

  // Generate Skia Arc Paths for Native
  const slicePaths = useMemo(() => {
    if (Platform.OS === 'web' || !Skia?.Path || total <= 0) return null;
    try {
      let currentAngle = -90; // Start at 12 o'clock
      const isSingleSlice = data.length === 1;
      const gap = isSingleSlice ? 0 : 3; // 3-degree clean separation between slices

      return data.map((item) => {
        const path = Skia.Path.Make();
        const sweepAngle = (item.value / total) * 360;

        if (isSingleSlice || sweepAngle >= 359.5) {
          path.addCircle(cx, cy, radius);
        } else {
          const effectiveSweep = Math.max(1, sweepAngle - gap);
          path.addArc(rect, currentAngle + gap / 2, effectiveSweep);
        }
        currentAngle += sweepAngle;
        return { path, color: item.color };
      });
    } catch (err) {
      console.warn('Error generating Skia donut paths:', err);
      return null;
    }
  }, [data, total, rect, cx, cy, radius]);

  const bgTrackPath = useMemo(() => {
    if (Platform.OS === 'web' || !Skia?.Path) return null;
    try {
      const p = Skia.Path.Make();
      p.addCircle(cx, cy, radius);
      return p;
    } catch {
      return null;
    }
  }, [cx, cy, radius]);

  // Calculate percentage badges positioned right outside each ring section
  const percentageLabels = useMemo(() => {
    if (total <= 0 || data.length === 0) return [];

    let currentAngle = -90;
    const rawBadges: Array<{
      pctText: string;
      color: string;
      angle: number;
      label: string;
    }> = [];

    // Provide percentage badges for all slices around the circle
    data.forEach((item) => {
      const sweepAngle = (item.value / total) * 360;
      const pct = (item.value / total) * 100;
      const midAngleDeg = currentAngle + sweepAngle / 2;

      if (item.value > 0) {
        // Exact percentage formatting: show 2 decimals if < 0.1% (e.g. 0.09%), 1 decimal otherwise (e.g. 12.6%)
        const pctText =
          pct <= 0
            ? '0%'
            : pct < 0.01
              ? '<0.01%'
              : pct < 0.1
                ? `${pct.toFixed(2)}%`
                : pct % 1 === 0
                  ? `${pct}%`
                  : `${pct.toFixed(1)}%`;

        rawBadges.push({
          pctText,
          color: item.color,
          angle: midAngleDeg,
          label: item.label,
        });
      }

      currentAngle += sweepAngle;
    });

    if (rawBadges.length === 0) return [];

    // Multi-pass angular relaxation to guarantee adjacent badges never overlap
    const minGapDeg = 38;
    const adjustedAngles = rawBadges.map((b) => b.angle);

    for (let pass = 0; pass < 30; pass++) {
      for (let i = 0; i < adjustedAngles.length; i++) {
        for (let j = i + 1; j < adjustedAngles.length; j++) {
          let diff = adjustedAngles[j] - adjustedAngles[i];
          while (diff > 180) diff -= 360;
          while (diff < -180) diff += 360;

          if (Math.abs(diff) < minGapDeg) {
            const overlap = minGapDeg - Math.abs(diff);
            const push = overlap / 2;
            if (diff >= 0) {
              adjustedAngles[i] -= push;
              adjustedAngles[j] += push;
            } else {
              adjustedAngles[i] += push;
              adjustedAngles[j] -= push;
            }
          }
        }
      }
    }

    const labelRadius = radius + strokeWidth / 2 + 7;
    return rawBadges.map((badge, idx) => {
      const rad = (adjustedAngles[idx] * Math.PI) / 180;
      return {
        pctText: badge.pctText,
        color: badge.color,
        x: cx + labelRadius * Math.cos(rad),
        y: cy + labelRadius * Math.sin(rad),
        label: badge.label,
      };
    });
  }, [data, total, radius, strokeWidth, cx, cy]);

  // Web or Fallback conic gradient
  const webGradient = useMemo(() => {
    if (total <= 0) return colors.border;
    let currentDeg = 0;
    const stops: string[] = [];
    data.forEach((d) => {
      const sweep = (d.value / total) * 360;
      const start = currentDeg;
      const end = currentDeg + sweep;
      stops.push(`${d.color} ${start.toFixed(1)}deg ${end.toFixed(1)}deg`);
      currentDeg = end;
    });
    return stops.length > 0 ? `conic-gradient(${stops.join(', ')})` : colors.accent;
  }, [data, total, colors.border, colors.accent]);

  if (total <= 0) {
    return null;
  }

  // Native rendering with Skia
  if (Platform.OS !== 'web' && slicePaths) {
    return (
      <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center', position: 'relative' }}>
        <Canvas style={{ width: size, height: size }}>
          {bgTrackPath && (
            <Path
              path={bgTrackPath}
              style="stroke"
              strokeWidth={strokeWidth}
              color={isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)'}
            />
          )}
          {slicePaths.map((slice, i) => (
            <Path
              key={i}
              path={slice.path}
              style="stroke"
              strokeWidth={strokeWidth}
              color={slice.color}
            />
          ))}
        </Canvas>

        {/* Center Spent Amount Label */}
        <View
          style={[
            StyleSheet.absoluteFill,
            { justifyContent: 'center', alignItems: 'center' },
          ]}
          pointerEvents="none"
        >
          <Text style={{ fontSize: 9, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
            Spent
          </Text>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 1 }}>
            ₹{total >= 100000 ? `${(total / 1000).toFixed(1)}k` : total.toLocaleString('en-IN')}
          </Text>
        </View>

        {/* Outer Percentage Badges */}
        {percentageLabels.map((lbl, i) => (
          <View
            key={`pct-${i}`}
            style={{
              position: 'absolute',
              left: lbl.x,
              top: lbl.y,
              transform: [{ translateX: -17 }, { translateY: -9 }],
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.95)' : '#ffffff',
              borderColor: lbl.color,
              borderWidth: 1.5,
              borderRadius: 8,
              paddingHorizontal: 4,
              paddingVertical: 1,
              minWidth: 32,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: isDark ? lbl.color : '#000',
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: isDark ? 0.35 : 0.12,
              shadowRadius: 3,
              elevation: 4,
              zIndex: 10,
            }}
            pointerEvents="none"
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 8.5,
                fontWeight: '800',
                color: lbl.color,
                letterSpacing: -0.2,
              }}
            >
              {lbl.pctText}
            </Text>
          </View>
        ))}
      </View>
    );
  }

  // Web & Resilient Fallback rendering (CSS conic-gradient donut)
  const ringDiameter = radius * 2 + strokeWidth;
  const innerCutout = radius * 2 - strokeWidth;
  return (
    <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center', position: 'relative' }}>
      <View
        style={{
          width: ringDiameter,
          height: ringDiameter,
          borderRadius: ringDiameter / 2,
          // @ts-ignore
          backgroundImage: webGradient,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <View
          style={{
            width: innerCutout,
            height: innerCutout,
            borderRadius: innerCutout / 2,
            backgroundColor: colors.card,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 9, fontWeight: '700', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
            Spent
          </Text>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 1 }}>
            ₹{total >= 100000 ? `${(total / 1000).toFixed(1)}k` : total.toLocaleString('en-IN')}
          </Text>
        </View>
      </View>

      {/* Outer Percentage Badges */}
      {percentageLabels.map((lbl, i) => (
        <View
          key={`pct-web-${i}`}
          style={{
            position: 'absolute',
            left: lbl.x,
            top: lbl.y,
            transform: [{ translateX: -17 }, { translateY: -9 }],
            backgroundColor: isDark ? 'rgba(15, 23, 42, 0.95)' : '#ffffff',
            borderColor: lbl.color,
            borderWidth: 1.5,
            borderRadius: 8,
            paddingHorizontal: 4,
            paddingVertical: 1,
            minWidth: 32,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: isDark ? lbl.color : '#000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: isDark ? 0.35 : 0.12,
            shadowRadius: 3,
            elevation: 4,
            zIndex: 10,
          }}
          pointerEvents="none"
        >
          <Text
            numberOfLines={1}
            style={{
              fontSize: 8.5,
              fontWeight: '800',
              color: lbl.color,
              letterSpacing: -0.2,
            }}
          >
            {lbl.pctText}
          </Text>
        </View>
      ))}
    </View>
  );
};

interface NotificationsModalProps {
  visible: boolean;
  onClose: () => void;
}

type NotifKind = 'insight' | 'tip' | 'alert' | 'budget' | 'review';
type NotifFilter = 'all' | 'insights' | 'alerts' | 'review';

// Strips leading emoji from backend titles; the icon tile carries the meaning instead
const LEADING_EMOJI = /^(?:[\u2190-\u2BFF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDC00-\uDFFF]|[\uFE0F\u200D]|\s)+/;

const cleanTitle = (title?: string) => {
  const t = (title || '').replace(LEADING_EMOJI, '').trim();
  if (!t) return 'Update from Regent';
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const getNotifKind = (n: any): NotifKind => {
  const payload = typeof n.payload === 'string'
    ? (() => { try { return JSON.parse(n.payload); } catch { return null; } })()
    : n.payload;
  if (
    payload?.action === 'category_correction' ||
    payload?.action === 'duplicate_transaction_review' ||
    n.type === 'review'
  ) {
    return 'review';
  }
  if (n.type === 'anomaly') return 'alert';
  if (n.type === 'budget_alert') return 'budget';
  const text = `${n.type || ''} ${n.title || ''}`.toLowerCase();
  if (text.includes('tip') || text.includes('hack') || text.includes('rule')) return 'tip';
  return 'insight';
};

const NOTIF_KIND_STYLE: Record<
  NotifKind,
  { icon: keyof typeof Ionicons.glyphMap; light: [string, string]; dark: [string, string] }
> = {
  insight: { icon: 'sparkles-outline', light: ['#E3F7EE', '#0B6B44'], dark: ['rgba(52, 211, 153, 0.16)', '#6EE7B7'] },
  tip: { icon: 'bulb-outline', light: ['#ECE6FF', '#4B2DB8'], dark: ['rgba(139, 124, 246, 0.2)', '#C4B8FF'] },
  alert: { icon: 'warning-outline', light: ['#FFE3D6', '#A63A12'], dark: ['rgba(255, 138, 107, 0.18)', '#FFB29E'] },
  budget: { icon: 'pie-chart-outline', light: ['#FFF1D6', '#8A5A00'], dark: ['rgba(255, 176, 32, 0.18)', '#FFD27A'] },
  review: { icon: 'pricetag-outline', light: ['#DCEBFF', '#1450A3'], dark: ['rgba(59, 130, 246, 0.18)', '#93C5FD'] },
};

const matchesNotifFilter = (kind: NotifKind, filter: NotifFilter) => {
  if (filter === 'all') return true;
  if (filter === 'insights') return kind === 'insight' || kind === 'tip';
  if (filter === 'alerts') return kind === 'alert' || kind === 'budget';
  return kind === 'review';
};

const dayGroupLabel = (ts: number) => {
  const d = new Date(ts);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((startOfToday.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  return 'Earlier';
};

const formatNotifTime = (timestamp: number | string) => {
  if (!timestamp) return '';
  const d = new Date(Number(timestamp));
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const NotificationsModal = ({ visible, onClose }: NotificationsModalProps) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  const notifications = useNotificationStore((state) => state.notifications);
  const bankProfiles = useBankStore((state) => state.bankProfiles);
  const isLoading = useNotificationStore((state) => state.isLoading);
  const unreadCount = useNotificationStore((state) => state.unreadCount);

  const [filter, setFilter] = useState<NotifFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  /** "Which account?" sheet open for this notification (bank emails). */
  const [chooseFor, setChooseFor] = useState<{ notification: any; rows: any[] } | null>(null);
  const transactionsForAsk = useTransactionStore((state) => state.transactions);
  const incomeForAsk = useIncomeStore((state) => state.incomeRecords);
  // Remember which items were unread when the sheet opened, so they stay
  // highlighted while the user reads, even after they're marked read.
  const [newIds, setNewIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (visible) {
      setNewIds(new Set(notifications.filter((n: any) => !n.readStatus).map((n: any) => n.id)));
      setFilter('all');
      setExpandedId(null);
    }
  }, [visible]);

  useEffect(() => {
    if (visible && unreadCount > 0) {
      notificationService.markAllAsRead();
    }
  }, [visible, unreadCount]);

  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;
  const ink = colors.text;
  const muted = colors.textSecondary;
  const sheetBg = isDark ? colors.background : '#F3F6F4';
  const cardBg = colors.card;
  const line = isDark ? colors.border : '#E1E9E4';
  const FOREST = '#0B3D2C';
  const LIME = '#B8F36B';

  const items = useMemo(
    () =>
      notifications.map((n: any) => ({
        raw: n,
        id: n.id,
        kind: getNotifKind(n),
        title: cleanTitle(n.title),
        body: (n.body || '').trim(),
        ts: Number(n.createdAt) || 0,
        isNew: newIds.has(n.id),
      })),
    [notifications, newIds]
  );

  const reviewCount = items.filter((i) => {
    if (i.kind !== 'review') return false;
    const p = typeof i.raw.payload === 'string'
      ? (() => { try { return JSON.parse(i.raw.payload); } catch { return null; } })()
      : i.raw.payload;
    return !p?.resolved && !resolvedIds.has(i.id);
  }).length;

  // Hero card: the newest unread insight or tip (only on the "All" tab)
  const featured = useMemo(() => {
    if (filter !== 'all') return null;
    return items.find((i) => i.isNew && (i.kind === 'insight' || i.kind === 'tip')) || null;
  }, [items, filter]);

  const sections = useMemo(() => {
    const order = ['Today', 'Yesterday', 'This week', 'Earlier'];
    const map: Record<string, typeof items> = {};
    items
      .filter((i) => matchesNotifFilter(i.kind, filter) && i.id !== featured?.id)
      .forEach((i) => {
        const label = dayGroupLabel(i.ts);
        (map[label] = map[label] || []).push(i);
      });
    return order.filter((k) => map[k]?.length).map((k) => ({ title: k, data: map[k] }));
  }, [items, filter, featured]);

  const handleAction = async (notification: any, actionName: 'approve' | 'keep_old', adjustBalance?: boolean) => {
    let payload = notification.payload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch { }
    }
    if (!payload) return;
    setBusyId(notification.id);
    try {
      const accessToken = authService.getAccessToken();
      if (!accessToken) return;

      if (payload.action === 'category_correction') {
        const categoryToUse = actionName === 'approve' ? payload.suggestedCategory : payload.oldCategory;
        const response = await fetch(`${BACKEND_URL}/sync/transaction/${payload.transactionId}/category`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ category: categoryToUse }),
        });
        if (!response.ok) throw new Error('Could not update the category. Try again.');
        await syncService.sync();
      } else if (payload.action === 'duplicate_transaction_review') {
        const decision = actionName === 'approve' ? 'add' : 'ignore';
        const response = await fetch(`${BACKEND_URL}/sync/confirm-duplicate`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            notificationId: notification.id,
            decision,
            adjustBalance,
            transactionData: payload.transactionData,
          }),
        });
        if (!response.ok) throw new Error('Could not process this duplicate review. Try again.');
        await syncService.sync();
      }

      await notificationService.markAsRead(notification.id);
      useNotificationStore.getState().resolveNotificationState?.(
        notification.id,
        payload.action === 'duplicate_transaction_review'
          ? actionName === 'approve' ? 'add' : 'ignore'
          : actionName
      );
      setResolvedIds((prev) => new Set(prev).add(notification.id));
    } catch (e: any) {
      Alert.alert('Not updated', e.message || 'Could not complete this action. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const promptAddDuplicate = (notification: any, payload: any) => {
    const tx = payload?.transactionData || {};
    const amount = tx.amount != null ? tx.amount : '';
    const isDebit = tx.type !== 'credit';

    showGlobalConfirm({
      title: 'Update Balance?',
      message: `Do you want to ${isDebit ? 'deduct' : 'add'} ₹${amount} ${isDebit ? 'from' : 'to'} your current balance?`,
      confirmText: isDebit ? `Yes, Deduct ₹${amount}` : `Yes, Add ₹${amount}`,
      cancelText: 'No, Keep Balance',
      showCloseButton: true,
      icon: 'help-circle',
      onConfirm: async () => {
        await handleAction(notification, 'approve', true);
      },
      onCancel: async () => {
        await handleAction(notification, 'approve', false);
      },
      onDismiss: () => { },
    });
  };

  const openLinkDebitCard = (notification: any, payload: any) => {
    const bankIds = (payload?.bankProfileIds || []).filter((id: string) => bankProfiles.some((b) => b.id === id));
    if (!bankIds.length) {
      Alert.alert('Account not found', 'Add the bank account first, then link this card from its options.');
      return;
    }
    onClose();
    if (navigationRef?.isReady?.()) {
      (navigationRef.navigate as any)('LinkDebitCard', {
        bankId: bankIds[0],
        bankIds,
        suggestedSuffix: payload.cardSuffix,
        notificationId: notification.id,
      });
    }
  };

  const dismissDebitCard = async (notification: any) => {
    await notificationService.markAsRead(notification.id).catch(() => {});
    useNotificationStore.getState().resolveNotificationState?.(notification.id, 'not_mine');
    setResolvedIds((prev) => new Set(prev).add(notification.id));
  };

  const openRegent = () => {
    onClose();
    if (navigationRef?.isReady?.()) {
      (navigationRef.navigate as any)('Main', { screen: 'Regent' });
    }
  };

  const FILTERS: { key: NotifFilter; label: string; count?: number }[] = [
    { key: 'all', label: 'All' },
    { key: 'insights', label: 'Insights' },
    { key: 'alerts', label: 'Alerts' },
    { key: 'review', label: 'To review', count: reviewCount },
  ];

  const renderRow = (item: (typeof items)[number], isLast: boolean) => {
    const style = NOTIF_KIND_STYLE[item.kind];
    const [tileBg, tileFg] = isDark ? style.dark : style.light;
    const expanded = expandedId === item.id;
    const payload = typeof item.raw.payload === 'string'
      ? (() => { try { return JSON.parse(item.raw.payload); } catch { return null; } })()
      : item.raw.payload;
    const cardLinked =
      payload?.action === 'link_debit_card' &&
      bankProfiles.some((b) => (b.debitCardSuffixes || []).includes(payload?.cardSuffix));
    // "Which account?" is done once every row has an account (chosen, or filled in by an SMS)
    const accountsChosen =
      payload?.action === 'choose_account' &&
      Array.isArray(payload?.rows) &&
      payload.rows.every((r: any) => {
        const list: any[] = r.ledger === 'income' ? incomeForAsk : transactionsForAsk;
        const row = list.find((x: any) => x.id === r.id);
        return !!row && (!!row.bankProfileId || !!row.isDeleted);
      });
    const resolved = resolvedIds.has(item.id) || !!payload?.resolved || cardLinked || accountsChosen;
    const showActions =
      item.kind === 'review' && !resolved && !!payload;

    return (
      <Pressable
        key={item.id}
        onPress={() => setExpandedId(expanded ? null : item.id)}
        style={{
          padding: 14,
          borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: line,
        }}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.body}`}
        accessibilityState={{ expanded }}
      >
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 14,
              backgroundColor: tileBg,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Regent's own insights carry the Regent tree, like the Regent tab. */}
            {item.kind === 'insight' ? <RegentTreeIcon size={20} color={tileFg} filled /> : <Ionicons name={style.icon} size={19} color={tileFg} />}
          </View>

          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontWeight: item.isNew ? '700' : '600',
                  color: item.isNew ? ink : isDark ? 'rgba(234, 242, 238, 0.85)' : '#3A4A42',
                }}
              >
                {item.title}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 12, color: muted }}>{formatNotifTime(item.ts)}</Text>
                {item.isNew && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#16A34A' }} />}
              </View>
            </View>

            {!!item.body && (
              <Text
                numberOfLines={expanded ? undefined : 2}
                style={{ fontSize: 13, lineHeight: 19, color: muted, marginTop: 3 }}
              >
                {item.body}
              </Text>
            )}

            {resolved && item.kind === 'review' && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 }}>
                <Feather name="check" size={13} color={colors.accent} />
                <Text style={{ fontSize: 12, color: colors.accent, fontWeight: '600' }}>
                  {payload?.action === 'duplicate_transaction_review'
                    ? payload?.decision === 'ignore'
                      ? 'Duplicate dismissed'
                      : 'Transaction added'
                    : payload?.action === 'choose_account'
                      ? 'Account chosen'
                      : payload?.action === 'link_debit_card'
                      ? cardLinked
                        ? `Card ••${payload?.cardSuffix} linked`
                        : 'Dismissed'
                      : 'Resolved'}
                </Text>
              </View>
            )}
          </View>
        </View>

        {showActions && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            {busyId === item.id ? (
              <ActivityIndicator size="small" color={colors.accent} style={{ paddingVertical: 8 }} />
            ) : payload?.action === 'choose_account' ? (
              <TouchableOpacity
                onPress={() => setChooseFor({ notification: item.raw, rows: Array.isArray(payload?.rows) ? payload.rows : [] })}
                activeOpacity={0.8}
                style={{
                  flex: 1,
                  backgroundColor: isDark ? LIME : FOREST,
                  borderRadius: 999,
                  height: 38,
                  paddingHorizontal: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text numberOfLines={1} style={{ color: isDark ? FOREST : LIME, fontSize: 13, fontWeight: '700' }}>
                  Choose account
                </Text>
              </TouchableOpacity>
            ) : payload?.action === 'link_debit_card' ? (
              <>
                <TouchableOpacity
                  onPress={() => openLinkDebitCard(item.raw, payload)}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    backgroundColor: isDark ? LIME : FOREST,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text numberOfLines={1} style={{ color: isDark ? FOREST : LIME, fontSize: 13, fontWeight: '700' }}>
                    Link card
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => dismissDebitCard(item.raw)}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: line,
                    backgroundColor: cardBg,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text numberOfLines={1} style={{ color: ink, fontSize: 13, fontWeight: '600' }}>
                    Not mine
                  </Text>
                </TouchableOpacity>
              </>
            ) : payload?.action === 'duplicate_transaction_review' ? (
              <>
                <TouchableOpacity
                  onPress={() => promptAddDuplicate(item.raw, payload)}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    backgroundColor: isDark ? LIME : FOREST,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: isDark ? FOREST : '#FFFFFF', fontSize: 13, fontWeight: '700' }}
                  >
                    Yes, Add Payment
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleAction(item.raw, 'keep_old')}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: line,
                    backgroundColor: cardBg,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: ink, fontSize: 13, fontWeight: '600' }}
                  >
                    No, It's Duplicate
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  onPress={() => handleAction(item.raw, 'approve')}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    backgroundColor: isDark ? LIME : FOREST,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: isDark ? FOREST : '#FFFFFF', fontSize: 13, fontWeight: '700' }}
                  >
                    Yes, {payload?.suggestedCategory || 'Update'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleAction(item.raw, 'keep_old')}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: line,
                    backgroundColor: cardBg,
                    borderRadius: 999,
                    height: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: ink, fontSize: 13, fontWeight: '600' }}
                  >
                    Keep {payload?.oldCategory || 'Current'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(7, 17, 13, 0.55)', justifyContent: 'flex-end' }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close notifications" />

        <View
          style={{
            height: '90%',
            width: '100%',
            maxWidth: 640,
            alignSelf: 'center',
            backgroundColor: sheetBg,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            overflow: 'hidden',
          }}
        >
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : '#C9D4CE', alignSelf: 'center', marginTop: 10 }} />

          {/* Header */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ fontSize: 26, color: ink, fontFamily: display, fontWeight: display ? undefined : '800', letterSpacing: -0.6 }}>
                Notifications
              </Text>
              {newIds.size > 0 && (
                <View style={{ backgroundColor: LIME, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Text style={{ color: FOREST, fontSize: 12, fontWeight: '700' }}>{newIds.size} new</Text>
                </View>
              )}
            </View>
            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.7}
              accessibilityLabel="Close"
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                borderWidth: 1,
                borderColor: line,
                backgroundColor: cardBg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Feather name="x" size={18} color={ink} />
            </TouchableOpacity>
          </View>

          {/* Filter chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, gap: 8 }}
          >
            {FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  activeOpacity={0.8}
                  accessibilityState={{ selected: active }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    height: 36,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    backgroundColor: active ? (isDark ? LIME : FOREST) : cardBg,
                    borderWidth: active ? 0 : 1,
                    borderColor: line,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: active ? '700' : '600', color: active ? (isDark ? FOREST : '#FFFFFF') : ink }}>
                    {f.label}
                  </Text>
                  {!!f.count && (
                    <View style={{ backgroundColor: '#FF5A36', borderRadius: 999, minWidth: 18, height: 18, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>{f.count}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {isLoading && notifications.length === 0 ? (
            <ActivityIndicator size="large" color={colors.accent} style={{ marginTop: 48 }} />
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
            >
              {/* Featured card */}
              {featured && (
                <Animated.View
                  entering={FadeIn.duration(350)}
                  style={{
                    marginHorizontal: 16,
                    marginTop: 18,
                    backgroundColor: FOREST,
                    borderRadius: 26,
                    padding: 18,
                    overflow: 'hidden',
                  }}
                >
                  <View style={{ position: 'absolute', width: 180, height: 180, borderRadius: 90, borderWidth: 1, borderColor: 'rgba(184, 243, 107, 0.2)', right: -60, top: -70 }} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}>
                        <RegentTreeIcon size={16} color={FOREST} filled />
                      </View>
                      <Text style={{ color: LIME, fontSize: 12, fontWeight: '700' }}>Latest from Regent</Text>
                    </View>
                    <Text style={{ color: '#B5CEC1', fontSize: 12 }}>{formatNotifTime(featured.ts)}</Text>
                  </View>
                  <Text style={{ color: '#FFFFFF', fontSize: 22, marginTop: 12, letterSpacing: -0.4, fontFamily: display, fontWeight: display ? undefined : '800' }}>
                    {featured.title}
                  </Text>
                  {!!featured.body && (
                    <Text style={{ color: '#D9E7DF', fontSize: 14, lineHeight: 20, marginTop: 6 }}>{featured.body}</Text>
                  )}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                    <TouchableOpacity
                      onPress={openRegent}
                      activeOpacity={0.85}
                      style={{ backgroundColor: LIME, borderRadius: 999, height: 40, paddingHorizontal: 16, justifyContent: 'center' }}
                    >
                      <Text style={{ color: FOREST, fontSize: 13, fontWeight: '700' }}>Ask Regent about this</Text>
                    </TouchableOpacity>
                  </View>
                </Animated.View>
              )}

              {/* Grouped list */}
              {sections.map((section, sIndex) => (
                <Animated.View key={section.title} entering={FadeIn.delay(80 + sIndex * 60).duration(300)}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: muted, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 8 }}>
                    {section.title}
                  </Text>
                  <View style={{ marginHorizontal: 16, backgroundColor: cardBg, borderWidth: 1, borderColor: line, borderRadius: 22, overflow: 'hidden' }}>
                    {section.data.map((item, i) => renderRow(item, i === section.data.length - 1))}
                  </View>
                </Animated.View>
              ))}

              {/* Empty state */}
              {!featured && sections.length === 0 && (
                <View style={{ alignItems: 'center', paddingHorizontal: 32, paddingTop: 64 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: isDark ? 'rgba(184, 243, 107, 0.12)' : '#E3F7EE', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="notifications-outline" size={28} color={isDark ? LIME : '#0B6B44'} />
                  </View>
                  <Text style={{ color: ink, fontSize: 17, fontWeight: '700', marginTop: 16, textAlign: 'center' }}>
                    {filter === 'all' ? "You're all caught up" : 'Nothing here yet'}
                  </Text>
                  <Text style={{ color: muted, fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: 'center' }}>
                    {filter === 'review'
                      ? 'When Regent is unsure about a category, it will ask you here.'
                      : 'Spending alerts and money tips from Regent will show up here.'}
                  </Text>
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </View>
      {chooseFor && (
        <ChooseAccountSheet
          visible
          rows={chooseFor.rows}
          notificationId={chooseFor.notification.id}
          onClose={() => setChooseFor(null)}
          onSaved={() => {
            syncService.sync().catch(() => {});
          }}
          onAllDone={() => {
            const id = chooseFor.notification.id;
            notificationService.markAsRead(id).catch(() => {});
            useNotificationStore.getState().resolveNotificationState?.(id, 'assigned');
            setResolvedIds((prev) => new Set(prev).add(id));
          }}
        />
      )}
    </Modal>
  );
};

// ----------------------------------------------------
const ProfileModal = ({ visible, onClose }: { visible: boolean; onClose: () => void }) => {
  const { colors } = useTheme();
  const navStyles = getNavStyles(colors);
  const user = useAuthStore((state) => state.user);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={navStyles.modalOverlay}>
        <View style={navStyles.modalCard}>
          <View style={navStyles.modalHeader}>
            <Text style={navStyles.modalTitle}>User Profile</Text>
            <TouchableOpacity onPress={onClose} style={navStyles.closeBtn}>
              <Feather name="x" size={20} color="#8E8E9F" />
            </TouchableOpacity>
          </View>

          <View style={navStyles.profileInfoRow}>
            <View style={navStyles.largeAvatar}>
              <Text style={navStyles.largeAvatarText}>
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </Text>
            </View>
            <View style={{ flex: 1, marginLeft: 16 }}>
              <Text style={navStyles.profileName}>{user?.name || 'Guest User'}</Text>
              <Text style={navStyles.profileEmail}>{user?.email || user?.phone || 'Offline session'}</Text>
              <View style={{ flexDirection: 'row', marginTop: 8 }}>
                <View style={navStyles.providerBadge}>
                  <Text style={navStyles.providerBadgeText}>
                    Provider: {user?.authProvider ? (user.authProvider === 'local' || user.authProvider === 'email' ? 'Email/Password' : user.authProvider.charAt(0).toUpperCase() + user.authProvider.slice(1)) : 'Supabase'}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View style={navStyles.metaInfoBlock}>
            <Text style={navStyles.metaLabel}>Session Type: <Text style={navStyles.metaValue}>NestJS Cloud Sync</Text></Text>
            {user?.createdAt && (
              <Text style={navStyles.metaLabel}>Member Since: <Text style={navStyles.metaValue}>{new Date(user.createdAt).toLocaleDateString('en-IN')}</Text></Text>
            )}
          </View>

          <TouchableOpacity
            style={navStyles.logoutBtn}
            onPress={() => {
              onClose();
              showGlobalConfirm({
                title: 'Log Out Session',
                message: 'Are you sure you want to log out of your Regent Money account?',
                confirmText: 'Yes, Log Out',
                cancelText: 'Cancel',
                isDestructive: true,
                icon: 'log-out',
                onConfirm: async () => {
                  await authService.logOut();
                },
              });
            }}
          >
            <Feather name="log-out" size={16} color="#fafbfc" style={{ marginRight: 8 }} />
            <Text style={navStyles.logoutBtnText}>Log Out Session</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// ----------------------------------------------------
// Unified Premium TopBar (Header shown across every screen)
// ----------------------------------------------------
interface AppTopBarProps {
  onOpenAddBank?: () => void;
}

const AppTopBar = ({ onOpenAddBank }: AppTopBarProps) => {
  const { colors } = useTheme();
  const styles = getStyles(colors);
  const insets = useSafeAreaInsets();
  const { sync } = useSyncDb();

  const user = useAuthStore((state) => state.user);
  const bankProfiles = useBankStore((state) => state.bankProfiles);
  const unreadCount = useNotificationStore((state) => state.unreadCount);

  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [internalAddBankVisible, setInternalAddBankVisible] = useState(false);

  // Pulse animation for the saving badge and alert dot
  const pulseOpacity = useSharedValue(0.4);
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    pulseOpacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1100 }),
        withTiming(0.35, { duration: 1100 })
      ),
      -1,
      true
    );
    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.2, { duration: 1100 }),
        withTiming(0.9, { duration: 1100 })
      ),
      -1,
      true
    );
  }, []);

  const animatedPulseDot = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
    transform: [{ scale: pulseScale.value }],
  }));

  const handleAlertPress = () => {
    if (onOpenAddBank) {
      onOpenAddBank();
    } else {
      setInternalAddBankVisible(true);
    }
  };

  return (
    <View style={[styles.topBarContainer, { paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 8 : 4) }]}>
      <View style={styles.topBarContent}>
        {/* Left Brand Identity - Tap to open Sidebar Drawer */}
        <TouchableOpacity
          style={styles.topBarLeft}
          onPress={() => useSidebarStore.getState().openSidebar()}
          activeOpacity={0.7}
        >
          <View style={styles.topBarLogoBadge}>
            <Image
              source={require('../../assets/insideicon.png')}
              style={styles.topBarLogoImage}
              resizeMode="contain"
            />
          </View>
          <View style={styles.topBarBrandCol}>
            <BrandWordmark size={19} />
          </View>
        </TouchableOpacity>

        {/* Right Actions */}
        <View style={styles.topBarRight}>
          {bankProfiles.length === 0 && (
            <TouchableOpacity
              style={styles.topBarAlertBtn}
              onPress={handleAlertPress}
              activeOpacity={0.7}
            >
              <Feather name="alert-circle" size={16} color="#FF5252" />
              <Animated.View style={[styles.badgePulseDot, animatedPulseDot]} />
            </TouchableOpacity>
          )}

          {/* Notifications Bell */}
          <TouchableOpacity
            style={styles.topBarIconBtn}
            onPress={() => setNotificationsVisible(true)}
            activeOpacity={0.7}
          >
            <Feather name="bell" size={17} color={colors.text} />
            {unreadCount > 0 && (
              <View style={styles.topBarBadge}>
                <Text style={styles.topBarBadgeText}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Global Modals accessible from every page */}
      <ProfileModal
        visible={profileModalVisible}
        onClose={() => setProfileModalVisible(false)}
      />

      <NotificationsModal
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
      />

      <AddBankModal
        visible={internalAddBankVisible}
        onClose={() => setInternalAddBankVisible(false)}
        onSuccess={async () => {
          setInternalAddBankVisible(false);
          await sync();
        }}
      />
    </View>
  );
};

const TransactionRowItem = React.memo(({ tx, styles }: { tx: any; styles: any }) => {
  const isCredit = tx.type === 'credit';
  const amountVal = Math.abs(parseFloat(tx.amount || 0));
  const formattedAmount = `${isCredit ? '+' : '-'}₹${amountVal.toLocaleString('en-IN')}`;
  const catKey = tx.category ? getCategory(tx.category).id : (isCredit ? 'money_received' : 'miscellaneous');

  return (
    <View style={styles.txItem}>
      <View style={styles.txLeft}>
        <CategoryIcon
          category={catKey}
          variant="soft"
          size={36}
          style={{ marginRight: 10 }}
        />
        <View style={styles.txMeta}>
          <Text style={styles.merchantName} numberOfLines={1} ellipsizeMode="tail">
            {counterpartyName(tx) || tx.merchant || 'Unknown Merchant'}
          </Text>
          <Text style={styles.txDate} numberOfLines={1}>
            {new Date(tx.timestamp).toLocaleDateString('en-IN')}
          </Text>
        </View>
      </View>
      <View style={styles.txRight}>
        <Text
          style={[styles.txAmount, isCredit && { color: '#2dba4e' }]}
          numberOfLines={1}
        >
          {formattedAmount}
        </Text>
        {tx.isAnomaly && (
          <View style={styles.anomalyBadge}>
            <Text style={styles.anomalyText} numberOfLines={1}>Anomaly</Text>
          </View>
        )}
      </View>
    </View>
  );
});

const DashboardScreen = () => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { sync } = useSyncDb();

  const user = useAuthStore((state) => state.user);
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const bankProfiles = useBankStore((state) => state.bankProfiles);
  const transactions = useTransactionStore((state) => state.transactions);
  const incomeRecords = useIncomeStore((state) => state.incomeRecords);
  const peerEntries = usePeerStore((state) => state.entries);
  const snapshots = useAnalyticsStore((state) => state.snapshots);
  const incomeFromAnalytics = useAnalyticsStore((state) => state.incomeCurrentMonth);
  const { items: activity, banks: activityBanks } = useActivityFeed();
  const lastSyncedAt = useSyncStatusStore((state) => state.lastSyncedAt);

  const [refreshing, setRefreshing] = useState(false);
  const [addBankModalVisible, setAddBankModalVisible] = useState(false);
  const [addSheetVisible, setAddSheetVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [isSmsPermissionActive, setIsSmsPermissionActive] = useState(true);
  const [initialWaitTimedOut, setInitialWaitTimedOut] = useState(false);

  // While the account's data is still on its way (just logged in, fresh install), show a
  // skeleton of Home instead of ₹0. It stays until the first sync has finished, or 60 s at most
  // (a server that is starting after a deploy can take that long).
  const syncState = useSyncStatusStore((state) => state.status);
  const hasAnyData = transactions.length > 0 || bankProfiles.length > 0 || incomeRecords.length > 0;
  const isAwaitingFirstSync =
    !hasAnyData && (lastSyncedAt === null || syncState === 'loading') && !initialWaitTimedOut;

  useEffect(() => {
    if (isAwaitingFirstSync) {
      const timer = setTimeout(() => {
        setInitialWaitTimedOut(true);
      }, 60000);
      return () => clearTimeout(timer);
    }
  }, [isAwaitingFirstSync]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      smsPermissionService.isPermissionGranted().then(setIsSmsPermissionActive);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const task = runWhenIdle(() => {
        sync();
        syncService.fetchAnalytics();
      });
      return () => task.cancel();
    }, [sync])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await syncService.sync(true);
      await sync();
    } catch (e: any) {
      console.log('[Dashboard] Pull-to-refresh sync failed:', e.message);
    } finally {
      setRefreshing(false);
    }
  }, [sync]);

  // Calendar month start: the net worth "since last month" pill stays on calendar months.
  const monthStart = useMonthStart();
  // Spending is measured per Money Cycle: salary to salary when a salary day is set.
  const { cycle, salaryDay, suggestedPayday, credits } = useMoneyCycle();
  // Yearly costs and "Salary received" marks follow the user to a new phone.
  useMoneyCycleSync();
  useSubscriptionSync();
  const activeBankIds = useMemo(() => new Set(bankProfiles.map((b) => b.id)), [bankProfiles]);
  // Rent, EMI, SIP and other fixed monthly bills seen in past spending.
  const bills = useMemo(() => recurringBillsFrom(transactions), [transactions]);

  // Salary mode compares with the median of the last 3 normal cycles at the same point ("your usual").
  const prevWindows = useMemo(
    () => (cycle.mode !== 'calendar' ? usualWindows(cycle, Date.now(), credits) : []),
    [cycle, credits]
  );

  // Yearly costs (school fees, insurance): set aside monthly, kept out of comparisons.
  const yearlyCosts = useMoneyCycleStore((s) => s.yearlyCosts);
  // Tags switched off in Settings › What counts change Money in / out
  const notCountedTags = useMoneyCycleStore((s) => s.notCountedTags);
  const salaryMarks = useMoneyCycleStore((s) => s.salaryMarks);
  const isYearly = useMemo(() => yearlyMatcher(yearlyCosts), [yearlyCosts]);

  const summary = useMemo(() => {
    if (cycle.mode === 'calendar') {
      return monthSummary(transactions, incomeRecords, cycle.start, activeBankIds, isDark, getSpendingCategoryColor, isYearly ? { isYearly } : undefined);
    }
    return monthSummary(transactions, incomeRecords, cycle.start, activeBankIds, isDark, getSpendingCategoryColor, {
      prevWindows: prevWindows.length > 0 ? prevWindows : [samePointLastCycle(cycle, Date.now())],
      hideComparison: cycle.dayOfCycle <= 1,
      // A bill paid a few days early counts in the cycle it's for.
      timeOf: (tx) => attributedTime(tx, bills),
      isYearly,
    });
    // peerEntries: a split bill changes how much of a payment counts as spending
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, incomeRecords, cycle, activeBankIds, isDark, prevWindows, bills, isYearly, peerEntries, notCountedTags]);

  // Safe to spend per day until next pay, after bills due before it and the yearly set-aside.
  const safe = useMemo(() => {
    if (cycle.mode === 'calendar' || cycle.mode === 'rolling' || cycle.daysLeft <= 0) return null;
    const today = new Date(new Date().setHours(0, 0, 0, 0)).getTime();
    const dues = billsDueBetween(bills, transactions, today, cycle.nextPayday - 1);
    const s = safeToSpend(spendableBalance(bankProfiles), dues, cycle.daysLeft);
    const aside = setAsidePerDay(yearlyCosts);
    return { ...s, perDay: s.perDay === null ? null : Math.max(0, Math.floor(s.perDay - aside)) };
  }, [cycle, bills, transactions, bankProfiles, yearlyCosts]);

  // "Where it went" can step back to earlier cycles; the rest of Home stays on this cycle
  const [cycleOffset, setCycleOffset] = useState(0);
  const [cycleCount, setCycleCount] = useState(6);
  const [cycleListOpen, setCycleListOpen] = useState(false);
  // No stepping back past the cycle that holds the oldest transaction on the phone
  const oldestSpendTs = useMemo(() => {
    let min = Infinity;
    for (const t of transactions) {
      const ts = Number(t?.timestamp);
      if (ts > 0 && ts < min) min = ts;
    }
    return min;
  }, [transactions]);
  const cycleList = useMemo(
    () =>
      cyclesBack(cycle, Math.max(cycleCount, cycleOffset + 2), credits).filter(
        (r) => r.offset === 0 || r.end >= oldestSpendTs
      ),
    [cycle, cycleCount, cycleOffset, credits, oldestSpendTs]
  );
  const viewedCycle = cycleList[Math.min(cycleOffset, cycleList.length - 1)];
  const pastSummary = useMemo(() => {
    if (!viewedCycle || viewedCycle.offset === 0) return null;
    const before = cycleList[viewedCycle.offset + 1];
    return monthSummary(transactions, incomeRecords, viewedCycle.start, activeBankIds, isDark, getSpendingCategoryColor, {
      end: viewedCycle.end,
      // A finished cycle is compared with the whole cycle before it
      prev: before ? { start: before.start, end: before.end } : undefined,
      hideComparison: !before,
      isYearly,
    });
    // peerEntries: split bills change how much of a payment counts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedCycle, cycleList, transactions, incomeRecords, activeBankIds, isDark, isYearly, peerEntries]);
  // Totals for the list, worked out only while it is open
  const cycleTotals = useMemo(() => {
    if (!cycleListOpen) return [];
    return cycleList.map((r) =>
      r.offset === 0
        ? summary.out
        : monthSummary(transactions, incomeRecords, r.start, activeBankIds, isDark, getSpendingCategoryColor, {
            end: r.end,
            hideComparison: true,
            isYearly,
          }).out
    );
  }, [cycleListOpen, cycleList, summary.out, transactions, incomeRecords, activeBankIds, isDark, isYearly]);

  const cyclePeriod = useMemo(() => {
    const now = Date.now();
    // Last cycle much longer or shorter than usual: left out of "your usual".
    const lastLength = Math.round((cycle.start - cycle.prevStart) / 86_400_000);
    return describeCycle(cycle, salaryDay, suggestedPayday, new Date(now), {
      safePerDay: safe?.perDay ?? null,
      billsBeforeSalary: safe?.billsBeforeSalary ?? 0,
      yearlySetAsideMonthly: setAsidePerMonth(yearlyCosts),
      regularIn: summary.in - summary.windfallIn,
      out: summary.out,
      comparedCycles: prevWindows.length,
      alsoComing: upcomingSecondSalary(cycle, credits, now),
      yearlyDue: yearlyDueSoon(yearlyCosts, transactions, now).map((d) => ({
        name: d.cost.name,
        amount: d.cost.amount,
        monthName: monthLabel(d.cost.month),
        daysAway: d.daysAway,
      })),
      yearlyPaidOut: summary.yearlyOut,
      lastCycleOdd: cycle.mode === 'salary' && isTransitionCycle('salary', lastLength),
    });
  }, [cycle, salaryDay, suggestedPayday, safe, summary, prevWindows, credits, yearlyCosts, transactions]);

  // Ask how they're paid until they answer (or snooze), so salary mode isn't hidden in settings.
  const [paydayQuestionHidden, setPaydayQuestionHidden] = useState(() => paydayQuestionSnoozed());
  const askPayday =
    !paydayQuestionHidden &&
    (salaryDay === null || salaryDay === undefined) &&
    !user?.paySchedule &&
    // Only once they've told us what they do and how much comes in.
    !!user?.occupation &&
    Number(user?.currentIncome) > 0;

  // "Salary received": for salary paid in cash or into an account the app can't see.
  const todayKey = new Date().toDateString();
  const salaryMarkToday = salaryMarks.find((m) => new Date(m).toDateString() === todayKey) ?? null;
  const paidPeriodically = cycle.mode === 'salary' || cycle.mode === 'weekly' || cycle.mode === 'fortnightly';
  // Only from payday onward (daysLeft 0 = due today or overdue), never the day before.
  const offerSalaryMark = paidPeriodically && !salaryMarkToday && cycle.daysLeft === 0;
  const payWord = cycle.mode === 'salary' ? 'Salary' : 'Payout';
  const [salarySheetOpen, setSalarySheetOpen] = useState(false);
  // Salary added from the sheet today: "Salary ₹57,000 added to Cash · Undo" until midnight,
  // unless the entry was deleted elsewhere.
  const salaryAdded = useSalaryAddedStore((s) => s.added);
  const salaryAddedToday = (() => {
    const a = addedToday(salaryAdded);
    return a && incomeRecords.some((r: any) => r.id === a.id && !r.isDeleted) ? a : null;
  })();
  // Usual pay (median of the last 3 salary credits) and where it usually lands, for the sheet.
  const salaryPrefill = useMemo(() => {
    // Like the cycle: credits under half the typical salary are partial or one-off, not pay
    const credits = salaryCreditsFrom(incomeRecords);
    const sorted = credits.map((c) => c.amount).sort((a, b) => a - b);
    const typical = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    const salaryIds = new Set(credits.filter((c) => c.amount >= typical * 0.5).map((c) => c.timestamp));
    const recent = (incomeRecords as any[])
      .filter((r) => !r.isDeleted && salaryIds.has(Number(r.timestamp)) && Number(r.amount) > 0)
      .sort((a, b) => Number(b.timestamp) - Number(a.timestamp));
    const amounts = recent.slice(0, 3).map((r) => Math.abs(Number(r.amount))).sort((a, b) => a - b);
    const fromCredits = amounts.length ? amounts[Math.floor(amounts.length / 2)] : 0;
    // Monthly salary: the income the user set in their profile comes first. Weekly or
    // fortnightly pay: the profile figure is monthly, so past payouts come first.
    const fromProfile = Number(user?.currentIncome) || 0;
    const monthly = cycle.mode === 'salary';
    const amount = monthly && fromProfile > 0 ? fromProfile : fromCredits > 0 ? fromCredits : null;
    return {
      amount,
      source: (amount === null ? null : amount === fromProfile && monthly ? 'profile' : 'history') as 'profile' | 'history' | null,
      accountId: (recent[0]?.bankProfileId as string | undefined) ?? null,
    };
  }, [incomeRecords, user?.currentIncome, cycle.mode]);
  const undoSalaryAdded = async (a: NonNullable<typeof salaryAddedToday>) => {
    try {
      await deleteTransaction({ id: a.id, type: 'credit', bankProfileId: a.bankProfileId, amount: a.amount });
      useSalaryAddedStore.getState().clear();
    } catch (e: any) {
      Alert.alert('Not undone', e?.message || 'Could not remove this salary. Try again.');
    }
  };

  // A new salary cycle carries the budget forward (no-op in calendar mode).
  useEffect(() => {
    budgetService.renewSalaryCycleBudgets(cycle).catch(() => {});
  }, [cycle]);

  // Money out shows everything that went out, yearly costs included.
  const currentMonthExpenses = summary.out + summary.yearlyOut;
  const incomeCurrentMonth = summary.in;
  const categories = summary.categories;
  const previousSpentSamePeriod = summary.previousSpentSamePeriod;

  // Same numbers the Net Worth screen shows: accounts + money lent − money borrowed.
  const { model: netWorthModel } = useNetWorth();
  const liveNetWorth = fromMinor(netWorthModel.liveMinor);
  const usedVoice = useVoiceDiscovery((st) => st.usedVoice);

  // Month-end snapshot from before this month, for the "since last month" pill
  const previousSnapshot = useMemo(() => {
    const past = snapshots.filter((s: any) => s.timestamp < monthStart);
    return past.length > 0 ? past[past.length - 1] : null;
  }, [snapshots, monthStart]);

  const netWorthHistory = useMemo(
    () => [...snapshots.map((s: any) => Number(s.netWorth) || 0), liveNetWorth],
    [snapshots, liveNetWorth]
  );

  // "Add expense" opens the Add transaction sheet: type it, say it, or scan from any bank
  const handleAddExpense = () => {
    if (bankProfiles.length === 0) {
      setAddBankModalVisible(true);
      return;
    }
    setAddSheetVisible(true);
  };

  const openManualEntry = () => {
    // Prefer a real bank account; fall back to the cash wallet if that's all there is.
    const account = bankAccountsOnly(bankProfiles)[0] ?? getCashProfile(bankProfiles);
    if (account) {
      navigation.navigate('ManualTransaction', { bank: account, initialType: 'debit' });
    } else {
      setAddBankModalVisible(true);
    }
  };

  // Onboarding on Home: the welcome tour and the one "Start here" card
  const homeTour = useHomeTour({
    userId: user?.id,
    createdAt: user?.createdAt,
    firstName: user?.name?.split(' ')[0],
    // Not while the Terms screen is up (new account, or terms changed): the tour would draw over it
    ready:
      !isAwaitingFirstSync &&
      !refreshing &&
      !!user?.termsAccepted &&
      !consentIsOutdated(user, { terms: TERMS_VERSION, privacy: PRIVACY_VERSION }),
    bankCount: bankAccountsOnly(bankProfiles).length,
    smsOn: isSmsPermissionActive,
    hasSpending: transactions.some((t: any) => !t?.isDeleted && t?.type !== 'credit'),
    netWorth: liveNetWorth,
    spent: currentMonthExpenses,
    onAddPayment: handleAddExpense,
    onPlanBudget: () => navigation.navigate('CreateBudget', { initialType: 'monthly', initialScope: 'overall' }),
    onTurnOnSms: () => navigation.navigate('AutoTrackingSetup'),
  });

  // Subscription reminders: schedule each one's next, and again whenever the list changes
  useEffect(() => {
    startSubscriptionReminders();
  }, []);

  if (isAwaitingFirstSync) {
    return <DashboardSkeleton userName={user?.name} topInset={insets.top} bottomInset={insets.bottom} />;
  }

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <HomeDashboard
        userName={user?.name}
        unreadCount={unreadCount}
        netWorth={liveNetWorth}
        netWorthHistory={netWorthHistory}
        previousNetWorth={previousSnapshot ? Number(previousSnapshot.netWorth) : null}
        previousMonthLabel={
          previousSnapshot
            ? new Date(previousSnapshot.timestamp).toLocaleDateString('en-IN', { month: 'long' })
            : undefined
        }
        income={incomeCurrentMonth}
        spent={currentMonthExpenses}
        transactions={transactions}
        activity={activity}
        banks={activityBanks}
        categories={categories}
        previousSpentSamePeriod={previousSpentSamePeriod}
        periodLabel={cyclePeriod.label}
        previousPeriodLabel={cyclePeriod.previousLabel}
        petalView={
          pastSummary && viewedCycle
            ? {
                categories: pastSummary.categories,
                previousTotal: pastSummary.previousSpentSamePeriod,
                periodLabel: cycleName(viewedCycle),
                previousLabel: cycleList[viewedCycle.offset + 1] ? cycleShortName(cycleList[viewedCycle.offset + 1]) : 'last cycle',
              }
            : undefined
        }
        cycleNav={
          viewedCycle
            ? {
                name: cycleName(viewedCycle),
                range:
                  viewedCycle.offset === 0 && cycle.mode !== 'calendar'
                    ? `${cycleRangeLabel({ start: cycle.start, end: cycle.nextPayday - 1 })} · day ${cycle.dayOfCycle} of ${cycle.totalDays}`
                    : cycleRangeLabel(viewedCycle),
                canPrev: cycleList.length > viewedCycle.offset + 1,
                canNext: viewedCycle.offset > 0,
                onPrev: () => setCycleOffset((o) => o + 1),
                onNext: () => setCycleOffset((o) => Math.max(0, o - 1)),
                onOpenList: () => setCycleListOpen(true),
              }
            : undefined
        }
        regularIncome={summary.in - summary.windfallIn}
        regularSpent={summary.out}
        paydayQuestion={
          askPayday ? (
            <PaydayQuestionCard
              suggestedPayday={suggestedPayday}
              pension={isPensioner(user?.occupation)}
              onMore={() => navigation.navigate('EditProfile', { focus: 'salaryDay' })}
              onDone={() => setPaydayQuestionHidden(true)}
            />
          ) : null
        }
        salaryMark={
          salaryAddedToday
            ? {
                kind: 'undo',
                what: payWord,
                label: `${payWord} ₹${Math.round(salaryAddedToday.amount).toLocaleString('en-IN')} added to ${salaryAddedToday.accountName}`,
                onPress: () => undoSalaryAdded(salaryAddedToday),
              }
            : salaryMarkToday
              ? { kind: 'undo', what: payWord, label: `${payWord} marked received`, onPress: () => useMoneyCycleStore.getState().undoSalaryMark(salaryMarkToday) }
              : offerSalaryMark
                ? { kind: 'mark', what: payWord, onPress: () => setSalarySheetOpen(true) }
                : null
        }
        periodWord={cycle.mode === 'calendar' ? 'month' : cycle.mode === 'rolling' ? 'rolling' : 'cycle'}
        flowPeriod={flowPeriodLabel(cycle)}
        hasBanks={bankAccountsOnly(bankProfiles).length > 0}
        hasCash={!!getCashProfile(bankProfiles)}
        smsTrackingOn={isSmsPermissionActive}
        refreshing={refreshing}
        bottomInset={insets.bottom}
        onRefresh={onRefresh}
        onOpenMenu={() => useSidebarStore.getState().openSidebar()}
        onOpenNotifications={() => setNotificationsVisible(true)}
        onOpenScanPay={scanPayAvailable ? () => navigation.navigate('ScanPay') : undefined}
        onOpenNetWorth={() => navigation.navigate('NetWorth')}
        onAddBank={() => setAddBankModalVisible(true)}
        onAddExpense={handleAddExpense}
        onOpenCalendar={() => navigation.navigate('FinancialCalendar', { userCreatedAt: user?.createdAt })}
        onOpenBudgets={() => navigation.navigate('Budgets')}
        onOpenBorrowLend={() => navigation.navigate('BorrowLend')}
        onOpenSubscriptions={() => navigation.navigate('Subscriptions')}
        onOpenInvite={() => navigation.navigate('InviteFriend')}
        onOpenGoals={() => navigation.navigate('Goals')}
        onOpenCash={() => navigation.navigate('CashWallet')}
        onOpenVoice={() => openVoiceEntry(navigation)}
        usedVoice={usedVoice}
        onOpenRegent={() => navigation.navigate('Regent')}
        onSetupTracking={() => navigation.navigate('AutoTrackingSetup')}
        onOpenTransaction={(tx) => navigation.navigate('TransactionDetail', { transaction: tx })}
        onSeeAllTransactions={() => navigation.navigate('AllTransactions')}
        startHere={homeTour.startHere}
      />

      <TourOverlay values={homeTour.values} />

      <NotificationsModal
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
      />

      <AddBankModal
        visible={addBankModalVisible}
        onClose={() => setAddBankModalVisible(false)}
        onSuccess={async () => {
          setAddBankModalVisible(false);
          await sync();
        }}
      />

      <SalaryReceivedSheet
        visible={salarySheetOpen}
        what={payWord}
        usualAmount={salaryPrefill.amount}
        usualFrom={salaryPrefill.source}
        accounts={bankProfiles}
        defaultAccountId={salaryPrefill.accountId}
        onClose={() => setSalarySheetOpen(false)}
        onMarkOnly={() => useMoneyCycleStore.getState().markSalaryReceived()}
        onAddAccount={() => {
          setSalarySheetOpen(false);
          setAddBankModalVisible(true);
        }}
      />

      <CycleListSheet
        visible={cycleListOpen}
        title={cycle.mode === 'calendar' ? 'Months' : cycle.mode === 'salary' ? 'Salary cycles' : 'Cycles'}
        selectedOffset={viewedCycle?.offset ?? 0}
        items={cycleList.map((r, i) => ({
          offset: r.offset,
          name: cycleName(r),
          range: r.offset === 0 && cycle.mode !== 'calendar' ? cycleRangeLabel({ start: cycle.start, end: cycle.nextPayday - 1 }) : cycleRangeLabel(r),
          total: cycleTotals[i] ?? 0,
          note: r.offset === 0 && cycle.mode !== 'calendar' ? `Day ${cycle.dayOfCycle} of ${cycle.totalDays}` : undefined,
        }))}
        onPick={(offset) => {
          setCycleOffset(offset);
          setCycleListOpen(false);
        }}
        onMore={
          cycleList.length >= cycleCount && cycleList[cycleList.length - 1].start > oldestSpendTs
            ? () => setCycleCount((n) => n + 6)
            : undefined
        }
        onClose={() => setCycleListOpen(false)}
      />

      <AddTransactionHub
        visible={addSheetVisible}
        onClose={() => setAddSheetVisible(false)}
        onTypeIt={openManualEntry}
        onSayIt={() => openVoiceEntry(navigation)}
        onLinkAccount={() => setAddBankModalVisible(true)}
      />
    </View>
  );
};

// ----------------------------------------------------
// 3. Goals Screen Component
// ----------------------------------------------------
const GoalsTabScreen = () => <GoalsScreen AppTopBarComponent={AppTopBar} />;

// ----------------------------------------------------
// 3b. Budgets Screen Component
// ----------------------------------------------------
const BudgetTabScreen = () => <BudgetScreen AppTopBarComponent={AppTopBar} />;

const BudgetStackScreen = ({ navigation }: any) => {
  useEffect(() => {
    navigation.replace('Main', { screen: 'Budgets' });
  }, [navigation]);
  return <BudgetScreen AppTopBarComponent={AppTopBar} />;
};

const CreateBudgetStackScreen = () => <CreateBudgetScreen AppTopBarComponent={AppTopBar} />;


// ----------------------------------------------------
// 4. Settings Screen Component
// ----------------------------------------------------
const TabProfileScreen = () => <ProfileScreen AppTopBarComponent={AppTopBar} />;



// ----------------------------------------------------
// Navigators & Navigation Container
// ----------------------------------------------------
const Tab = createMaterialTopTabNavigator();
const Stack = createNativeStackNavigator();

/**
 * Screens opened from the sidebar get `fromSidebar: true` in their params.
 * They open in the same moment the drawer closes. Going back (back button or Android
 * back key) puts the drawer back on screen fully open first, then removes the screen
 * underneath it without a slide-out, so you land straight on the drawer.
 */
const sidebarAwareOptions =
  (animation: NativeStackNavigationOptions['animation']) =>
  ({ route }: { route: { params?: object } }): NativeStackNavigationOptions => ({
    presentation: 'card',
    headerShown: false,
    animation,
    // A swipe-back gesture can't be redirected to the sidebar, so it is off for these screens.
    gestureEnabled: !(route.params as { fromSidebar?: boolean } | undefined)?.fromSidebar,
  });

// Route keys whose back action we already redirected, so the re-dispatched action goes through.
const sidebarReturning = new Set<string>();

const sidebarReturnListeners = ({ navigation, route }: { navigation: any; route: { key: string; params?: object } }) => ({
  beforeRemove: (e: { preventDefault: () => void; data: { action: any } }) => {
    const fromSidebar = (route.params as { fromSidebar?: boolean } | undefined)?.fromSidebar;
    const type = e.data.action?.type;
    // Only a real "back" reopens the sidebar; logout resets and other navigation don't.
    if (!fromSidebar || (type !== 'GO_BACK' && type !== 'POP')) return;
    if (sidebarReturning.has(route.key)) {
      sidebarReturning.delete(route.key);
      return;
    }
    e.preventDefault();
    sidebarReturning.add(route.key);
    navigation.setOptions({ animation: 'none' });
    // Put the drawer on screen first (already open, no slide), then remove this screen
    // underneath it, so the dashboard never shows in between.
    let done = false;
    const leave = () => {
      if (done) return;
      done = true;
      navigation.dispatch(e.data.action);
    };
    useSidebarStore.getState().openSidebar({ instant: true, onShown: leave });
    setTimeout(leave, 250); // fallback if the drawer's onShow never fires
  },
});

interface TabItemConfig {
  label: string;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  size?: number;
}

const TAB_CONFIG: { [key: string]: TabItemConfig } = {
  Home: {
    label: 'Home',
    activeIcon: 'home',
    inactiveIcon: 'home-outline',
    size: 20,
  },
  Budgets: {
    label: 'Budgets',
    activeIcon: 'pie-chart',
    inactiveIcon: 'pie-chart-outline',
    size: 19,
  },
  Goals: {
    label: 'Goals',
    activeIcon: 'trophy',
    inactiveIcon: 'trophy-outline',
    size: 19,
  },
  Money: {
    label: 'Money',
    activeIcon: 'wallet',
    inactiveIcon: 'wallet-outline',
    size: 20,
  },
  'Regent': {
    label: 'Regent',
    activeIcon: 'sparkles',
    inactiveIcon: 'sparkles-outline',
    size: 20,
  },
  Settings: {
    label: 'Profile',
    activeIcon: 'person',
    inactiveIcon: 'person-outline',
    size: 20,
  },
};

const NAV_FOREST = '#0B3D2C';
const NAV_LIME = '#B8F36B';

/**
 * Main tab bar.
 *
 * The pager reports `position`, the fractional tab index while a page is being dragged
 * (1.4 = 40% of the way from Budgets to Regent). Everything that moves in the bar (ONE pill,
 * each icon, each label) is a transform/opacity interpolation of that value, so:
 *  - the bar follows the finger frame by frame during a swipe (on the native driver),
 *  - a tap jumps the pager without animation and the pill simply appears on the new tab,
 *  - there is only one pill element, so two tabs can never look active at the same time.
 * Mid-swipe the pill's leading edge runs ahead of the finger and its trailing edge catches
 * up later, so it stretches across both tabs and then settles on the new one.
 */
type TabBarGeometry = {
  tabCount: number;
  activeWidth: number;
  inactiveWidth: number;
  pillHeight: number;
  iconBox: number;
  labelGap: number;
};

type TabBarFrame = {
  weights: number[];
  widths: number[];
  lefts: number[];
  pillLeft: number;
  pillRight: number;
};

const PILL_LEAD = 1.5; // leading edge reaches the next tab at 2/3 of the swipe
const PILL_TRAIL_START = 0.33; // trailing edge starts moving after 1/3 of the swipe
const PILL_MID_BASE = 100; // width of the pill's middle piece before it is scaled

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where everything in the bar sits when the pager is at fractional index `x`. */
function tabBarFrame(x: number, g: TabBarGeometry): TabBarFrame {
  const last = Math.max(g.tabCount - 1, 0);
  const clamped = Math.min(Math.max(x, 0), last);
  const from = Math.min(Math.floor(clamped), Math.max(last - 1, 0));
  const to = Math.min(from + 1, last);
  const p = to === from ? 0 : clamped - from;
  const weights = Array.from({ length: g.tabCount }, (_, j) =>
    to === from ? (j === from ? 1 : 0) : (j === from ? 1 - p : 0) + (j === to ? p : 0)
  );
  const widths = weights.map((w) => g.inactiveWidth + (g.activeWidth - g.inactiveWidth) * w);
  const lefts: number[] = [];
  let acc = 0;
  widths.forEach((w) => {
    lefts.push(acc);
    acc += w;
  });
  const lead = clamp01(p * PILL_LEAD);
  const trail = clamp01((p - PILL_TRAIL_START) / (1 - PILL_TRAIL_START));
  return {
    weights,
    widths,
    lefts,
    pillLeft: lerp(lefts[from], lefts[to], trail),
    pillRight: lerp(lefts[from] + widths[from], lefts[to] + widths[to], lead),
  };
}

/** Sample points for the interpolations: every pill kink is included, so the pill is exact. */
function tabBarSamplePoints(tabCount: number): number[] {
  const steps = [0, 0.1, 0.2, 0.3, PILL_TRAIL_START, 0.4, 0.5, 0.6, 2 / 3, 0.7, 0.8, 0.9];
  const xs: number[] = [];
  for (let i = 0; i < tabCount - 1; i++) steps.forEach((s) => xs.push(i + s));
  xs.push(Math.max(tabCount - 1, 0));
  if (xs.length < 2) xs.push(xs[0] + 1);
  return xs;
}

/** Icon and label placement of tab `j`: icon + label are centred together in the slot. */
function tabSlotContent(f: TabBarFrame, j: number, g: TabBarGeometry, labelWidth: number) {
  const w = f.weights[j];
  const groupWidth = g.iconBox + w * (g.labelGap + labelWidth);
  const iconX = f.lefts[j] + (f.widths[j] - groupWidth) / 2;
  const covered = Math.min(f.pillRight, iconX + g.iconBox) - Math.max(f.pillLeft, iconX);
  return {
    iconX,
    labelX: iconX + g.iconBox + g.labelGap,
    labelOpacity: clamp01((w - 0.35) / 0.65),
    // How much of the icon sits on the pill: 1 = drawn in the pill's foreground colour.
    iconOnPill: clamp01(covered / g.iconBox),
  };
}

const TabIcon = ({
  routeName,
  color,
  active,
  size,
  avatarUrl,
  ringColor,
}: {
  routeName: string;
  color: string;
  active: boolean;
  size: number;
  avatarUrl?: string | null;
  ringColor: string;
}) => {
  const config = TAB_CONFIG[routeName];
  if (routeName === 'Settings' && avatarUrl) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        style={{ width: size + 4, height: size + 4, borderRadius: (size + 4) / 2, borderWidth: 1.5, borderColor: ringColor }}
        resizeMode="cover"
      />
    );
  }
  if (routeName === 'Regent') return <RegentTreeIcon size={size} color={color} filled={active} />;
  return (
    <Ionicons
      name={config ? (active ? config.activeIcon : config.inactiveIcon) : active ? 'apps' : 'apps-outline'}
      size={size}
      color={color}
    />
  );
};

const CustomBottomTabBar = ({ state, navigation, position }: MaterialTopTabBarProps) => {
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const user = useAuthStore((s) => s.user);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [labelWidths, setLabelWidths] = useState<Record<string, number>>({});
  // Holding the Profile tab opens a quick sheet: profile row + one-tap log out

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setIsKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const isSmall = windowWidth < 380;
  const barMarginHorizontal = isSmall ? 10 : 14;
  const maxBarWidth = 460;
  const availableWidth = measuredWidth > 0 ? measuredWidth : windowWidth;
  const barWidth = Math.min(availableWidth - barMarginHorizontal * 2, maxBarWidth);
  const barHeight = isSmall ? 58 : 64;

  const BAR_PADDING = 6;
  const BORDER = 1;
  const innerWidth = barWidth - BAR_PADDING * 2 - BORDER * 2;
  const tabCount = state.routes.length;
  const activeWidth = Math.min(isSmall ? 98 : 110, innerWidth * 0.34);
  const inactiveWidth = (innerWidth - activeWidth) / Math.max(tabCount - 1, 1);
  const iconSize = isSmall ? 18 : 20;
  const geometry: TabBarGeometry = {
    tabCount,
    activeWidth,
    inactiveWidth,
    pillHeight: barHeight - BAR_PADDING * 2 - BORDER * 2,
    iconBox: iconSize + 4,
    labelGap: 4,
  };
  const labelMaxWidth = Math.max(0, activeWidth - geometry.iconBox - geometry.labelGap - 16);
  const H = geometry.pillHeight;

  const activeBg = isDark ? NAV_LIME : NAV_FOREST;
  const activeFg = isDark ? NAV_FOREST : NAV_LIME;
  const inactiveFg = isDark ? 'rgba(234, 242, 238, 0.62)' : '#4F6159';

  const routeNames = state.routes.map((r) => r.name).join('|');
  const anim = useMemo(() => {
    const xs = tabBarSamplePoints(tabCount);
    const frames = xs.map((x) => tabBarFrame(x, geometry));
    const interp = (values: number[]) =>
      position.interpolate({ inputRange: xs, outputRange: values, extrapolate: 'clamp' });
    const midWidth = (f: TabBarFrame) => Math.max(0, f.pillRight - f.pillLeft - H);
    return {
      leftCap: interp(frames.map((f) => f.pillLeft)),
      rightCap: interp(frames.map((f) => f.pillRight - H)),
      midX: interp(frames.map((f) => f.pillLeft + H / 2 + (midWidth(f) - PILL_MID_BASE) / 2)),
      midScale: interp(frames.map((f) => Math.max(0.001, midWidth(f) / PILL_MID_BASE))),
      slots: state.routes.map((route, j) => {
        const label = TAB_CONFIG[route.name]?.label ?? route.name;
        const lw = Math.min(labelWidths[route.name] ?? label.length * 7.5, labelMaxWidth);
        const content = frames.map((f) => tabSlotContent(f, j, geometry, lw));
        return {
          iconX: interp(content.map((c) => c.iconX)),
          labelX: interp(content.map((c) => c.labelX)),
          labelOpacity: interp(content.map((c) => c.labelOpacity)),
          iconOnPill: interp(content.map((c) => c.iconOnPill)),
          iconOffPill: interp(content.map((c) => 1 - c.iconOnPill)),
        };
      }),
    };
    // geometry is rebuilt each render from the numbers listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, tabCount, activeWidth, inactiveWidth, H, iconSize, labelMaxWidth, labelWidths, routeNames]);

  // Tap targets follow the settled layout of the current tab.
  const restFrame = tabBarFrame(state.index, geometry);

  // Where the Regent tab sits across the full width, for the voice tip's pointer.
  const regentIndex = state.routes.findIndex((r) => r.name === 'Regent');
  const regentX =
    regentIndex >= 0 ? (availableWidth - barWidth) / 2 + BORDER + BAR_PADDING + restFrame.lefts[regentIndex] + restFrame.widths[regentIndex] / 2 : -1;

  const bottomOffset = Platform.OS === 'web'
    ? 18
    : Math.max(insets.bottom + (Platform.OS === 'ios' ? 4 : 8), 16);

  // The Regent tab, for the welcome tour's last stop
  const regentRect = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  regentRect.current =
    regentX >= 0
      ? {
          x: regentX - restFrame.widths[regentIndex] / 2,
          y: windowHeight - bottomOffset - barHeight + BORDER,
          width: restFrame.widths[regentIndex],
          height: barHeight - BORDER * 2,
        }
      : null;
  useEffect(() => tourTargets.register('tab.regent', async () => regentRect.current), []);

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - measuredWidth) > 4) {
          setMeasuredWidth(w);
        }
      }}
      style={{
        pointerEvents: isKeyboardVisible ? 'none' : (Platform.OS === 'web' ? 'auto' : 'box-none'),
        position: 'absolute',
        bottom: bottomOffset,
        left: 0,
        right: 0,
        alignItems: 'center',
        zIndex: 1000,
        opacity: isKeyboardVisible ? 0 : 1,
        transform: [{ translateY: isKeyboardVisible ? 120 : 0 }],
      }}
    >
      {regentX >= 0 ? (
        <VoiceTabOverlay
          x={regentX}
          width={availableWidth}
          bottom={barHeight + 12}
          onHome={state.routes[state.index]?.name === 'Home'}
          onTry={() => openVoiceEntry(navigation as never)}
        />
      ) : null}
      <View
        style={{
          width: barWidth,
          height: barHeight,
          borderRadius: 32,
          backgroundColor: isDark ? '#2b3137' : '#FFFFFF',
          borderWidth: BORDER,
          borderColor: isDark ? 'rgba(250, 251, 252, 0.14)' : '#DCE5E0',
          padding: BAR_PADDING,
          shadowColor: '#0B1F17',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: isDark ? 0.4 : 0.1,
          shadowRadius: 20,
          elevation: 8,
        }}
      >
        <View style={{ width: innerWidth, height: H, overflow: 'hidden', borderRadius: H / 2 }}>
          {/* The one active pill: two round caps and a middle piece, all moved by transforms */}
          <RNAnimated.View
            pointerEvents="none"
            style={{ position: 'absolute', left: 0, top: 0, width: H, height: H, borderRadius: H / 2, backgroundColor: activeBg, transform: [{ translateX: anim.leftCap }] }}
          />
          <RNAnimated.View
            pointerEvents="none"
            style={{ position: 'absolute', left: 0, top: 0, width: H, height: H, borderRadius: H / 2, backgroundColor: activeBg, transform: [{ translateX: anim.rightCap }] }}
          />
          <RNAnimated.View
            pointerEvents="none"
            style={{ position: 'absolute', left: 0, top: 0, width: PILL_MID_BASE, height: H, backgroundColor: activeBg, transform: [{ translateX: anim.midX }, { scaleX: anim.midScale }] }}
          />

          {state.routes.map((route, j) => {
            const slot = anim.slots[j];
            const label = TAB_CONFIG[route.name]?.label ?? route.name;
            const iconProps = { routeName: route.name, size: iconSize, avatarUrl: user?.avatarUrl };
            return (
              <React.Fragment key={route.key}>
                <RNAnimated.View
                  pointerEvents="none"
                  style={{ position: 'absolute', left: 0, top: (H - geometry.iconBox) / 2, width: geometry.iconBox, height: geometry.iconBox, transform: [{ translateX: slot.iconX }] }}
                >
                  <RNAnimated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', opacity: slot.iconOffPill }}>
                    <TabIcon {...iconProps} color={inactiveFg} active={false} ringColor="transparent" />
                  </RNAnimated.View>
                  <RNAnimated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', opacity: slot.iconOnPill }}>
                    <TabIcon {...iconProps} color={activeFg} active ringColor={activeFg} />
                  </RNAnimated.View>
                  {/* Fades out as the selected pill covers the icon: the arcs are for when another tab is selected. */}
                  {route.name === 'Regent' ? (
                    <RNAnimated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, opacity: slot.iconOffPill }}>
                      <RegentVoiceBadge color={isDark ? NAV_LIME : '#4FA37A'} />
                    </RNAnimated.View>
                  ) : null}
                </RNAnimated.View>
                <RNAnimated.View
                  pointerEvents="none"
                  style={{ position: 'absolute', left: 0, top: 0, height: H, justifyContent: 'center', opacity: slot.labelOpacity, transform: [{ translateX: slot.labelX }] }}
                >
                  <Text
                    numberOfLines={1}
                    onLayout={(e) => {
                      const w = Math.ceil(e.nativeEvent.layout.width);
                      if (w > 0 && Math.abs((labelWidths[route.name] ?? 0) - w) > 1) {
                        setLabelWidths((prev) => ({ ...prev, [route.name]: w }));
                      }
                    }}
                    style={{ color: activeFg, fontSize: isSmall ? 12 : 13, fontWeight: '700', maxWidth: labelMaxWidth }}
                  >
                    {label}
                  </Text>
                </RNAnimated.View>
              </React.Fragment>
            );
          })}

          {state.routes.map((route, j) => {
            const isFocused = state.index === j;
            const label = TAB_CONFIG[route.name]?.label ?? route.name;

            const onPress = () => {
              if (Platform.OS === 'web' && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
                try {
                  document.activeElement.blur();
                } catch { }
              }

              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });

              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params);
              }
            };

            const onLongPress = () => {
              navigation.emit({ type: 'tabLongPress', target: route.key });
              if (route.name === 'Settings') {
                useProfileQuickSheetStore.getState().setOpen(true);
                return;
              }
              // Holding Regent opens voice entry: say a transaction instead of typing it
              if (route.name === 'Regent') openVoiceEntry(navigation as never);
            };

            return (
              <Pressable
                key={`${route.key}-hit`}
                onPress={onPress}
                onLongPress={onLongPress}
                delayLongPress={route.name === 'Regent' ? 350 : 500}
                accessibilityHint={route.name === 'Regent' ? 'Hold to add a transaction by voice' : undefined}
                accessibilityRole="tab"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={`${label}, tab ${j + 1} of ${tabCount}`}
                style={[
                  { position: 'absolute', top: 0, bottom: 0, left: restFrame.lefts[j], width: restFrame.widths[j] },
                  Platform.OS === 'web' && ({ cursor: 'pointer', outlineStyle: 'none' } as any),
                ]}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
};

function TabNavigator() {
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      backBehavior="history"
      tabBar={(props) => <CustomBottomTabBar {...props} />}
      screenOptions={{
        // Swipe moves one tab at a time with a page slide; tapping a tab jumps
        // straight there without sliding (animationEnabled: false).
        swipeEnabled: true,
        lazy: true,
        lazyPreloadDistance: 1,
        animationEnabled: false,
      }}
    >
      <Tab.Screen name="Home" component={DashboardScreen} />
      <Tab.Screen name="Budgets" component={BudgetTabScreen} />
      {/* Regent sits third so the thumb reaches it: tap for chat, hold to add by voice */}
      <Tab.Screen name="Regent" component={RegentChatScreen} />
      {/* Money: every place money is kept, as cards; the Banks card opens the Banks screen */}
      <Tab.Screen name="Money" component={MoneyScreen} />
      <Tab.Screen name="Goals" component={GoalsTabScreen} />
      <Tab.Screen name="Settings" component={TabProfileScreen} />
    </Tab.Navigator>
  );
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: any }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Uncaught error caught by ErrorBoundary:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, backgroundColor: '#0d1117', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <Feather name="alert-triangle" size={48} color="#f85149" style={{ marginBottom: 16 }} />
          <Text style={{ color: '#fafbfc', fontSize: 18, fontWeight: '700', marginBottom: 8, textAlign: 'center' }}>
            Something went wrong
          </Text>
          <Text style={{ color: 'rgba(250, 251, 252, 0.6)', fontSize: 12, textAlign: 'center', marginBottom: 20 }}>
            {this.state.error?.message || 'An unexpected error occurred.'}
          </Text>
          <TouchableOpacity
            style={{ backgroundColor: '#2dba4e', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12 }}
            onPress={() => this.setState({ hasError: false, error: null })}
          >
            <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 14 }}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

// ----------------------------------------------------
// Global Custom Yes/No Confirmation Dialog Component
// ----------------------------------------------------
const CONFIRM_FOREST = '#0B3D2C';
const CONFIRM_LIME = '#B8F36B';
const CONFIRM_RED = '#E03131';

// Picks a sensible icon when the caller didn't pass one
const inferConfirmIcon = (options: any): keyof typeof Feather.glyphMap => {
  if (options?.icon && options.icon !== 'info') return options.icon;
  const text = `${options?.confirmText || ''} ${options?.title || ''}`.toLowerCase();
  if (text.includes('complete') || text.includes('success') || text.includes('imported') || text.includes('added') || text.includes('saved') || text.includes('up to date')) return 'check-circle';
  if (text.includes('fail') || text.includes('error') || text.includes('invalid') || text.includes('missing')) return 'alert-circle';
  if (text.includes('log out') || text.includes('logout') || text.includes('sign out')) return 'log-out';
  if (text.includes('delete') || text.includes('remove') || text.includes('clear')) return 'trash-2';
  if (options?.icon) return options.icon;
  return options?.isDestructive ? 'alert-triangle' : 'info';
};

const GlobalConfirmModal = () => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const visible = useConfirmStore((state) => state.visible);
  const options = useConfirmStore((state) => state.options);
  const loading = useConfirmStore((state) => state.loading);
  const hideConfirm = useConfirmStore((state) => state.hideConfirm);
  const setLoading = useConfirmStore((state) => state.setLoading);

  const [mounted, setMounted] = useState(false);
  const [toggleOn, setToggleOn] = useState(true);
  const progress = useSharedValue(0);
  const afterCloseRef = useRef<(() => void) | null>(null);
  const closingRef = useRef(false);

  const isWide = width >= 600;

  useEffect(() => {
    if (visible && options) {
      closingRef.current = false;
      setToggleOn(options.toggle?.value ?? true);
      setMounted(true);
      progress.value = 0;
      progress.value = withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) });
    } else if (!visible && mounted && !closingRef.current) {
      setMounted(false);
    }
  }, [visible, options]);

  const finishClose = () => {
    setMounted(false);
    hideConfirm();
    const after = afterCloseRef.current;
    afterCloseRef.current = null;
    after?.();
  };

  const animateClose = (after?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    afterCloseRef.current = after || null;
    progress.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(finishClose)();
    });
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() =>
    isWide
      ? { opacity: progress.value, transform: [{ scale: 0.96 + progress.value * 0.04 }] }
      : { transform: [{ translateY: (1 - progress.value) * 420 }] }
  );

  if (!mounted || !options) return null;

  const isDestructive = !!options.isDestructive;
  const hasCancel = !!options.cancelText;
  const icon = inferConfirmIcon(options);
  const display = Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined;

  const tileBg = isDestructive
    ? isDark ? 'rgba(224, 49, 49, 0.2)' : '#FFE3E3'
    : isDark ? 'rgba(184, 243, 107, 0.14)' : '#E3F2E8';
  const tileFg = isDestructive ? (isDark ? '#FFA8A8' : '#C92A2A') : isDark ? CONFIRM_LIME : CONFIRM_FOREST;

  const primaryBg = isDestructive ? CONFIRM_RED : isDark ? CONFIRM_LIME : CONFIRM_FOREST;
  const primaryFg = isDestructive ? '#FFFFFF' : isDark ? CONFIRM_FOREST : CONFIRM_LIME;

  const handleDismiss = () => {
    if (loading) return;
    animateClose(options.onDismiss || options.onCancel);
  };

  const handleCancel = () => {
    if (loading) return;
    animateClose(options.onCancel);
  };

  const handleConfirm = async () => {
    if (loading) return;
    if (!options.onConfirm) {
      animateClose();
      return;
    }
    setLoading(true);
    try {
      await options.onConfirm(options.toggle ? toggleOn : undefined);
    } catch (e: any) {
      console.warn('[Confirm] Error executing action:', e?.message || e);
    } finally {
      animateClose();
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleDismiss}
    >
      <View style={{ flex: 1, justifyContent: isWide ? 'center' : 'flex-end', alignItems: 'center' }}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(7, 17, 13, 0.55)' }, backdropStyle]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleDismiss}
            accessibilityLabel={options.cancelText || 'Close'}
          />
        </Animated.View>

        <Animated.View
          accessibilityViewIsModal
          style={[
            {
              width: isWide ? '90%' : '100%',
              maxWidth: isWide ? 420 : 640,
              backgroundColor: colors.card,
              paddingHorizontal: 24,
              paddingTop: isWide ? 24 : 10,
              paddingBottom: isWide ? 24 : Math.max(insets.bottom, 16) + 14,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              borderBottomLeftRadius: isWide ? 28 : 0,
              borderBottomRightRadius: isWide ? 28 : 0,
            },
            sheetStyle,
          ]}
        >
          {options.showCloseButton && (
            <TouchableOpacity
              onPress={handleDismiss}
              activeOpacity={0.7}
              style={{
                position: 'absolute',
                top: 18,
                right: 18,
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E8EFEA',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10,
              }}
              accessibilityLabel="Close"
            >
              <Feather name="x" size={18} color={colors.text} />
            </TouchableOpacity>
          )}

          {!isWide && (
            <View
              style={{
                width: 40,
                height: 5,
                borderRadius: 3,
                alignSelf: 'center',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.18)' : '#D5DED9',
                marginBottom: 22,
              }}
            />
          )}

          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 17,
              backgroundColor: tileBg,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Feather name={icon} size={23} color={tileFg} />
          </View>

          {!!options.title && (
            <Text
              accessibilityRole="header"
              style={{
                fontSize: 24,
                color: colors.text,
                marginTop: 18,
                letterSpacing: -0.5,
                fontFamily: display,
                fontWeight: display ? undefined : '800',
              }}
            >
              {options.title}
            </Text>
          )}

          {!!options.message && (
            <Text style={{ fontSize: 15, lineHeight: 22, color: colors.textSecondary, marginTop: 8 }}>
              {options.toggle && !toggleOn && options.toggle.messageWhenOff ? options.toggle.messageWhenOff : options.message}
            </Text>
          )}

          {options.toggle ? (
            <Pressable
              onPress={() => setToggleOn((v) => !v)}
              disabled={loading}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                marginTop: 18,
                paddingVertical: 12,
                paddingHorizontal: 16,
                borderRadius: 18,
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F3F6F4',
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: toggleOn }}
            >
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: colors.text }}>{options.toggle.label}</Text>
              <ToggleSquash value={toggleOn} onValueChange={setToggleOn} disabled={loading} accessibilityLabel={options.toggle.label} />
            </Pressable>
          ) : null}

          <View style={{ gap: 10, marginTop: 26 }}>
            <TouchableOpacity
              onPress={handleConfirm}
              activeOpacity={0.85}
              disabled={loading}
              accessibilityRole="button"
              style={{
                height: 54,
                borderRadius: 27,
                backgroundColor: primaryBg,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: loading ? 0.85 : 1,
              }}
            >
              {loading ? (
                <ActivityIndicator size="small" color={primaryFg} />
              ) : (
                <Text style={{ color: primaryFg, fontSize: 15, fontWeight: '700' }}>
                  {options.confirmText || 'OK'}
                </Text>
              )}
            </TouchableOpacity>

            {hasCancel && (
              <TouchableOpacity
                onPress={handleCancel}
                activeOpacity={0.75}
                disabled={loading}
                accessibilityRole="button"
                style={{
                  height: 54,
                  borderRadius: 27,
                  borderWidth: 1,
                  borderColor: isDark ? colors.border : '#DCE5E0',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: loading ? 0.5 : 1,
                }}
              >
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>{options.cancelText}</Text>
              </TouchableOpacity>
            )}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

export default function AppNavigator() {
  const user = useAuthStore((state) => state.user);
  const isLoading = useAuthStore((state) => state.isLoading);
  const { colors, isDark } = useTheme();

  const [splashFinished, setSplashFinished] = useState(Platform.OS === 'android');
  const hasSeenOnboarding = mmkvStorage.getBoolean('has_seen_onboarding_v1') ?? false;
  const hasSetupTracking = mmkvStorage.getBoolean(TRACKING_SETUP_KEY) ?? false;
  const bankProfiles = useBankStore((state) => state.bankProfiles) || [];
  const hasBankProfiles = bankProfiles.length > 0;

  // Signed in on Android with no local accounts and setup not done: the accounts may still be on
  // their way from the server (fresh sign-in, reinstall). Hold the first screen until the first
  // sync answers (max 3.5s) so an existing user isn't sent to setup. Worked out during render,
  // so the setup screen never mounts for a frame before the spinner.
  const [initialSyncDoneFor, setInitialSyncDoneFor] = useState<string | null>(null);
  // Login already loaded the account's data (authService.loadAccountData); don't show a second spinner
  const lastSyncedAt = useSyncStatusStore((s) => s.lastSyncedAt);
  const justSynced = !!lastSyncedAt && Date.now() - lastSyncedAt < 60_000;
  const initialSyncPending =
    Platform.OS === 'android' &&
    !!user?.id &&
    !hasSetupTracking &&
    !hasBankProfiles &&
    !justSynced &&
    initialSyncDoneFor !== user.id;

  useEffect(() => {
    if (!initialSyncPending || !user?.id) return;
    const uid = user.id;
    let active = true;
    const done = () => {
      if (active) setInitialSyncDoneFor(uid);
    };
    const timer = setTimeout(done, 3500);
    syncService
      .sync()
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        done();
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [initialSyncPending, user?.id]);

  useEffect(() => {
    if (hasBankProfiles && !hasSetupTracking) {
      mmkvStorage.setBoolean(TRACKING_SETUP_KEY, true);
    }
  }, [hasBankProfiles, hasSetupTracking]);

  const updateInfo = useAppUpdateStore((state) => state.updateInfo);
  const updateModalVisible = useAppUpdateStore((state) => state.updateModalVisible);
  const setUpdateInfo = useAppUpdateStore((state) => state.setUpdateInfo);
  const setUpdateModalVisible = useAppUpdateStore((state) => state.setUpdateModalVisible);
  const [notificationModalVisible, setNotificationModalVisible] = useState(false);
  const [smsModalVisible, setSmsModalVisible] = useState(false);

  const termsModalState = useTermsModalStore();
  const privacyModalState = usePrivacyModalStore();
  const isTermsAccepted = Boolean(user?.termsAccepted);
  // Agreed before, but to older versions or without the 18+ confirmation: ask again
  const needsFreshConsent = Boolean(user && isTermsAccepted && consentIsOutdated(user, { terms: TERMS_VERSION, privacy: PRIVACY_VERSION }));
  const termsNeeded = Boolean(user && (!isTermsAccepted || needsFreshConsent) && splashFinished && !isLoading);
  // Install a waiting app update first, so nobody agrees to terms that are about to be replaced
  const checkingForUpdate = useUpdateBeforeTerms(termsNeeded);
  const showMandatoryTerms = termsNeeded && !checkingForUpdate;
  const showTermsModal = showMandatoryTerms || termsModalState.isOpen;
  const isReadOnlyTerms = !showMandatoryTerms;

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const cleanup = notificationService.initNotificationResponseHandler();
    // "₹X credited to Kotak" alerts are posted natively; their tap comes in as a deep link
    const stopAlertLinks = initTransactionAlertLinks();
    // A push arriving while the app is open refreshes the in-app list straight away
    // (regular syncs only refresh notifications once a minute).
    const removeListeners = notificationService.setupListeners(
      () => {
        notificationService.fetchNotifications().catch(() => {});
      },
      () => {},
    );
    return () => {
      cleanup?.();
      stopAlertLinks();
      removeListeners?.();
    };
  }, []);

  useEffect(() => {
    if (!splashFinished || isLoading || !user || !user.termsAccepted || Platform.OS === 'web' || user.role === 'admin' || user.role === 'superadmin') return;

    // App open: register the token if already allowed, otherwise ask if due (never asked,
    // or refused 7+ days ago). Back to the front: only the "ask if due" part, so the token
    // isn't fetched and uploaded again every time the user switches apps.
    const syncGrantedPermissions = async (onResume: boolean) => {
      try {
        if (await notificationService.isPermissionGranted()) {
          if (!onResume) await notificationService.registerForPushNotifications();
          return;
        }
        if (!(await notificationService.isAskDue())) return;
        if (await notificationService.requestPermission()) {
          await notificationService.registerForPushNotifications();
        }
      } catch (e) {
        // Silent fail
      }
    };

    syncGrantedPermissions(false);
    // Phones keep the app in memory for days, so check again each time it comes to the front
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncGrantedPermissions(true);
    });
    return () => sub.remove();
  }, [splashFinished, isLoading, user]);

  // Record once, in the background, how this install arrived (invite link, campaign or organic).
  // No screen is shown; see services/attributionService.ts and the Privacy center.
  useEffect(() => {
    if (!splashFinished || isLoading || !user?.id || !user.termsAccepted || Platform.OS !== 'android') return;
    attributionService.claimIfNeeded(user.id);
  }, [splashFinished, isLoading, user?.id, user?.termsAccepted]);

  // Maintenance mode: watch every response, ask on launch and on return to the app, and every
  // 30 s while it's on (services/maintenanceService.ts). When it ends, sync straight away.
  const maintenanceOn = useMaintenanceStore((st) => !!st.info?.on);
  const maintenanceJustBack = useMaintenanceStore((st) => st.justBack);
  useEffect(() => {
    installMaintenanceWatch();
    checkMaintenance();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkMaintenance();
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!maintenanceOn) return;
    const t = setInterval(checkMaintenance, MAINTENANCE_POLL_MS);
    return () => clearInterval(t);
  }, [maintenanceOn]);
  useEffect(() => {
    if (!maintenanceJustBack || !user || user.role === 'admin' || user.role === 'superadmin') return;
    syncService.runSync(true).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maintenanceJustBack]);

  useEffect(() => {
    let isMounted = true;
    const checkUpdates = async () => {
      try {
        const info = await updateService.checkForUpdates();
        if (isMounted && info && info.isUpdateAvailable) {
          setUpdateInfo(info);
          setUpdateModalVisible(true);
        }
      } catch (e) {
        // Silent fail
      }
    };
    const timer = setTimeout(checkUpdates, 2000);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const initAndCheck = async () => {
      try {
        await mmkvStorage.initialize();
        await rehydrateAllStores();
        // Restore persisted theme after MMKV async fallback loads
        await useThemeStore.getState().rehydrateTheme();
        await authService.checkSession();
      } catch (err) {
        console.warn('[AppNavigator] Startup hydration error:', err);
        useAuthStore.getState().setLoading(false);
      }
      // Sync notifications with backend
      notificationService.fetchNotifications().catch(() => { });
      // Auto-scan recent SMS on Android once session and stores are completely hydrated (only for consumer users)
      if (Platform.OS === 'android') {
        setTimeout(() => {
          runWhenIdle(() => {
            const currentUser = useAuthStore.getState().user;
            if (currentUser?.role === 'admin' || currentUser?.role === 'superadmin') return;
            const dynamicHours = smsCatchupService.getDynamicStartupLookback();
            smsCatchupService
              .reconcile(false, dynamicHours)
              .catch((err) => {
                console.warn('[AppRoot] Initial SMS catchup notice:', err);
              })
              // Then, once per parser update, ask about older SMS income the parser now doubts
              .then(() => recheckOldRows())
              .catch(() => {});
            // Bank alert emails from a mailbox connected on this phone
            emailSyncService.checkOnOpen();
            // EPFO credit SMS, only when an EPFO account exists
            epfoCatchup.run().catch(() => {});
          });
        }, 1500);
      }
    };
    initAndCheck();
  }, []);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const {
        biometricsEnabled,
        autoLockTimeout,
        lastBackgroundTimestamp,
        setLastBackgroundTimestamp,
        setLocked,
        isLocked,
      } = useSecurityStore.getState();

      if (nextAppState === 'active') {
        const currentUser = useAuthStore.getState().user;
        if (currentUser?.role !== 'admin' && currentUser?.role !== 'superadmin') {
          // Automatic catch-up scan dynamically calculated from last active time
          const dynamicHours = smsCatchupService.getDynamicStartupLookback();
          smsCatchupService.reconcile(false, dynamicHours).catch(() => { });
          emailSyncService.checkOnOpen();
          epfoCatchup.run().catch(() => {});
        }
      }

      if (!biometricsEnabled) return;

      if (nextAppState === 'background' || nextAppState === 'inactive') {
        if (!lastBackgroundTimestamp) {
          setLastBackgroundTimestamp(Date.now());
        }
      } else if (nextAppState === 'active') {
        const storedLastBg = lastBackgroundTimestamp || mmkvStorage.getNumber('security_last_bg_time');
        if (storedLastBg && !isLocked) {
          const elapsedMs = Date.now() - storedLastBg;
          const timeoutMs = autoLockTimeout * 60 * 1000;
          if (elapsedMs >= timeoutMs) {
            setLocked(true);
          }
        }
        setLastBackgroundTimestamp(null);
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, []);

  // Signed in and still loading the first data: show Home's skeleton rather than a blank spinner
  if (initialSyncPending && !isLoading && splashFinished) {
    return (
      <>
        <StatusBar style={colors.statusBar} />
        {/* This screen sits outside the SafeAreaProvider, so use the device's initial insets */}
        <DashboardSkeleton
          userName={user?.name}
          topInset={initialWindowMetrics?.insets.top ?? 0}
          bottomInset={initialWindowMetrics?.insets.bottom ?? 0}
        />
      </>
    );
  }

  if ((isLoading || initialSyncPending) && splashFinished) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }}>
        <StatusBar style={colors.statusBar} />
        <ActivityIndicator size="small" color={colors.accent} />
      </View>
    );
  }

  const navTheme = {
    dark: isDark,
    colors: {
      primary: colors.accent,
      background: colors.background,
      card: colors.card,
      text: colors.text,
      border: colors.border,
      notification: colors.accent,
    },
    fonts: {
      regular: { fontFamily: 'System', fontWeight: '400' as const },
      medium: { fontFamily: 'System', fontWeight: '500' as const },
      bold: { fontFamily: 'System', fontWeight: '700' as const },
      heavy: { fontFamily: 'System', fontWeight: '800' as const },
    },
  };

  const linking = {
    prefixes: ['regentmoney://', 'https://api.regentmoney.com'],
    // Transaction alert taps are opened by initTransactionAlertLinks, after sign-in and sync
    filter: (url: string) => !isAlertLink(url),
    config: {
      screens: {
        Login: 'login',
        Signup: 'signup',
      },
    },
  };

  return (
    <SafeAreaProvider>
      <StatusBar style={colors.statusBar} />
      <ErrorBoundary>
        {!isLoading && (
          <NavigationContainer
            ref={navigationRef}
            theme={navTheme}
            linking={linking}
            onReady={() => {
              if (Platform.OS === 'android' && user === null) {
                NativeModules?.NativeStorage?.notifyAppReady?.();
              }
            }}
          >
            <Stack.Navigator screenOptions={{ headerShown: false }} screenListeners={sidebarReturnListeners}>
              {user === null ? (
                <>
                  {!hasSeenOnboarding ? (
                    <>
                      <Stack.Screen name="Onboarding" component={OnboardingScreen} />
                      <Stack.Screen name="Welcome" component={WelcomeScreen} />
                      <Stack.Screen name="AuthLanding" component={AuthLandingScreen} />
                    </>
                  ) : (
                    <>
                      <Stack.Screen name="AuthLanding" component={AuthLandingScreen} />
                      <Stack.Screen name="Welcome" component={WelcomeScreen} />
                      <Stack.Screen name="Onboarding" component={OnboardingScreen} />
                    </>
                  )}
                  <Stack.Screen name="Login" component={LoginScreen} />
                  <Stack.Screen name="Signup" component={SignupScreen} />
                  <Stack.Screen name="GoogleSignup" component={GoogleSignupScreen} options={{ gestureEnabled: false }} />
                </>
              ) : user?.role === 'admin' || user?.role === 'superadmin' ? (
                <>
                  <Stack.Screen name="Main" component={AdminTabNavigator} />
                  <Stack.Screen name="AdminMain" component={AdminTabNavigator} />
                  <Stack.Screen
                    name="AdminDashboard"
                    component={AdminDashboardScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminEmailConfig"
                    component={AdminEmailConfigScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminHomeCards"
                    component={AdminHomeCardsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminTour"
                    component={AdminTourScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminAiServices"
                    component={AdminAiServicesScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminMaintenance"
                    component={AdminMaintenanceScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminFeedback"
                    component={AdminFeedbackScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminFeedbackDetail"
                    component={AdminFeedbackDetailScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminReferrals"
                    component={AdminReferralsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="InviteFriend"
                    component={InviteFriendScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="EditProfile"
                    component={EditProfileScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen name="YearlyCosts" component={YearlyCostsScreen} options={sidebarAwareOptions('slide_from_right')} />
                  <Stack.Screen
                    name="AppSettings"
                    component={SettingsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="WhatCounts"
                    component={WhatCountsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="Password"
                    component={PasswordScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="PrivacyCenter"
                    component={PrivacyCenterScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="DataRights"
                    component={DataRightsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="PaymentNotifications"
                    component={PaymentNotificationScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="EmailReading"
                    component={EmailReadingScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                </>
              ) : (
                <>
                  {!hasSetupTracking && !hasBankProfiles && Platform.OS === 'android' ? (
                    <>
                      <Stack.Screen name="AutoTrackingSetup" component={AutoTrackingSetupScreen} />
                      <Stack.Screen name="Main" component={TabNavigator} options={{ animation: 'fade' }} />
                    </>
                  ) : (
                    <>
                      <Stack.Screen name="Main" component={TabNavigator} options={{ animation: 'fade' }} />
                      <Stack.Screen name="AutoTrackingSetup" component={AutoTrackingSetupScreen} />
                    </>
                  )}
                  <Stack.Screen
                    name="EditProfile"
                    component={EditProfileScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen name="YearlyCosts" component={YearlyCostsScreen} options={sidebarAwareOptions('slide_from_right')} />
                  <Stack.Screen
                    name="EditBank"
                    component={EditBankScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="LinkDebitCard"
                    component={LinkDebitCardScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="ManualTransaction"
                    component={ManualTransactionScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="VoiceEntry"
                    // Loaded only when opened, so an older install without the recorder still starts
                    getComponent={() => require('./VoiceEntryScreen').VoiceEntryScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                      gestureEnabled: false,
                    }}
                  />
                  <Stack.Screen
                    name="Banks"
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  >
                    {() => <BanksScreen AppTopBarComponent={AppTopBar} showBack />}
                  </Stack.Screen>
                  <Stack.Screen
                    name="CashWallet"
                    component={CashWalletScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="PfAccount"
                    component={PfAccountScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="CreditCards"
                    component={CreditCardsScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  {ScanPayScreen ? (
                    <Stack.Screen
                      name="ScanPay"
                      component={ScanPayScreen}
                      options={{
                        presentation: 'card',
                        animation: 'slide_from_bottom',
                        headerShown: false,
                      }}
                    />
                  ) : null}
                  <Stack.Screen
                    name="NetWorth"
                    component={NetWorthScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="AllTransactions"
                    component={AllTransactionsScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="TransactionDetail"
                    component={TransactionDetailScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="AppSettings"
                    component={SettingsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="WhatCounts"
                    component={WhatCountsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="Password"
                    component={PasswordScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="PaymentNotifications"
                    component={PaymentNotificationScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="EmailReading"
                    component={EmailReadingScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminDashboard"
                    component={AdminDashboardScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="PrivacyCenter"
                    component={PrivacyCenterScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="DataRights"
                    component={DataRightsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="InviteFriend"
                    component={InviteFriendScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="AdminReferrals"
                    component={AdminReferralsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="SuggestFeature"
                    component={SuggestFeatureScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="ReportBug"
                    component={ReportBugScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="BudgetScreen"
                    component={BudgetStackScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="CreateBudget"
                    component={CreateBudgetStackScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_bottom',
                      headerShown: false,
                    }}
                  />
                  <Stack.Screen
                    name="FinancialCalendar"
                    component={FinancialCalendarScreen}
                    options={sidebarAwareOptions('slide_from_bottom')}
                  />
                  <Stack.Screen
                    name="BorrowLend"
                    component={BorrowLendScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="Subscriptions"
                    component={SubscriptionsScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="SubscriptionDetail"
                    component={SubscriptionDetailScreen}
                    options={sidebarAwareOptions('slide_from_right')}
                  />
                  <Stack.Screen
                    name="SubscriptionEdit"
                    component={SubscriptionEditScreen}
                    options={sidebarAwareOptions('slide_from_bottom')}
                  />
                  <Stack.Screen
                    name="PersonDetail"
                    component={PersonDetailScreen}
                    options={{
                      presentation: 'card',
                      animation: 'slide_from_right',
                      headerShown: false,
                    }}
                  />
                </>
              )}
            </Stack.Navigator>
          </NavigationContainer>
        )}
        <GlobalConfirmModal />
        <BiometricLockOverlay />
        <AppSidebarDrawer />
        <ProfileQuickSheetHost />
        <UpdateModal
          updateInfo={updateInfo}
          visible={updateModalVisible}
          onDismiss={() => setUpdateModalVisible(false)}
        />
        {checkingForUpdate && (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', zIndex: 1000, elevation: 1000 },
            ]}
          >
            <ActivityIndicator size="small" color={colors.accent} />
          </View>
        )}
        <TermsAndConditionsModal
          visible={showTermsModal}
          readOnly={isReadOnlyTerms}
          updated={needsFreshConsent}
          onDismiss={() => termsModalState.closeTermsModal()}
        />
        <PrivacyPolicyModal
          visible={privacyModalState.isOpen}
          onDismiss={() => privacyModalState.closePrivacyModal()}
        />
        <NotificationPermissionModal
          visible={notificationModalVisible}
          onDismiss={() => setNotificationModalVisible(false)}
        />
        <SmsPermissionModal
          visible={smsModalVisible}
          onDismiss={() => setSmsModalVisible(false)}
          onGranted={() => setSmsModalVisible(false)}
        />
        <MaintenanceScreen />
        {Platform.OS !== 'android' && !splashFinished && (
          <AppSplashScreen onFinish={() => setSplashFinished(true)} />
        )}
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

// ----------------------------------------------------
// Stylesheet Definitions
// ----------------------------------------------------
const getStyles = (colors: any) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentContainer: {
    paddingHorizontal: 20,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  topBarContainer: {
    backgroundColor: colors.isDark ? colors.card : '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.isDark ? colors.border : '#E1E9E4',
    zIndex: 10,
  },
  topBarContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 7,
    minHeight: 50,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  topBarLogoBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0B3D2C',
  },
  topBarLogoImage: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
  },
  topBarBrandCol: {
    marginLeft: 10,
    justifyContent: 'center',
  },
  savingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accentMuted,
    borderWidth: 1,
    borderColor: colors.isDark ? 'rgba(45, 186, 78, 0.25)' : 'rgba(22, 163, 74, 0.25)',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    marginTop: 1,
    alignSelf: 'flex-start',
  },
  savingPulseDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
    marginRight: 4,
  },
  savingPillText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: colors.accent,
    letterSpacing: 0.8,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topBarAlertBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.isDark ? 'rgba(255, 82, 82, 0.12)' : 'rgba(255, 82, 82, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  topBarIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.isDark ? colors.border : '#DCE5E0',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  topBarBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#FF5252',
    borderRadius: 7,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarBadgeText: {
    color: '#ffffff',
    fontSize: 8.5,
    fontWeight: '800',
  },
  topBarProfileBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.isDark ? 'rgba(45, 186, 78, 0.12)' : 'rgba(45, 186, 78, 0.08)',
    borderWidth: 1.5,
    borderColor: '#2dba4e',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarProfileInitial: {
    color: '#2dba4e',
    fontWeight: '800',
    fontSize: 13,
  },
  dashboardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  headerLogoBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  headerLogoImage: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: colors.text,
    letterSpacing: 1,
  },
  headerTitleSmall: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.accent,
    letterSpacing: 2,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#FF5252',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bellBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  profileBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
    marginBottom: 16,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  neonCard: {
    borderColor: colors.accent,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  cardHalf: {
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 16,
    width: '48%',
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chartTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  cardBigNumber: {
    fontSize: 34,
    fontWeight: '900',
    color: colors.text,
    marginTop: 8,
  },
  cardBigNumberSmall: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
    marginTop: 6,
  },
  cardFooter: {
    fontSize: 11,
    color: colors.accent,
    marginTop: 8,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  progressBarBg: {
    height: 6,
    backgroundColor: colors.border,
    borderRadius: 3,
    width: '100%',
    marginTop: 8,
  },
  progressBarFill: {
    height: 6,
    borderRadius: 3,
  },
  goalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  goalPercentage: {
    color: colors.accent,
    fontWeight: '800',
  },
  goalTargetText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '400',
  },
  settingDesc: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 18,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 16,
    alignItems: 'center',
    justifyContent: 'center',
    height: 46,
  },
  buttonText: {
    color: colors.buttonSecondaryText,
    fontWeight: '800',
    fontSize: 14,
  },
  disabledBtn: {
    opacity: 0.6,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  settingLabel: {
    color: colors.text,
    fontSize: 14,
  },
  filterWrapper: {
    marginBottom: 16,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
  },
  filterScroll: {
    flexDirection: 'row',
  },
  filterTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
  },
  filterTabActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  filterTabText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  filterTabTextActive: {
    color: colors.buttonSecondaryText,
  },
  donutCardContainer: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  donutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  donutLegend: {
    flex: 1,
    marginLeft: 24,
    justifyContent: 'center',
    minWidth: 0,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    minWidth: 0,
  },
  legendIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
    flexShrink: 0,
  },
  legendTextWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  legendCategoryText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
    minWidth: 0,
  },
  legendAmountText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 0,
    marginLeft: 4,
  },
  txItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: 14,
  },
  txIconBg: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    flexShrink: 0,
  },
  txMeta: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  merchantName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  txDate: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  txRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    flexShrink: 0,
  },
  txAmount: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  anomalyBadge: {
    backgroundColor: colors.buttonSecondaryBackground,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginTop: 4,
  },
  anomalyText: {
    color: colors.text,
    fontSize: 9,
    fontWeight: '800',
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 10,
  },
  chatHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  chatResetBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  welcomeScroll: {
    flexGrow: 1,
    paddingHorizontal: 20,
    justifyContent: 'center',
    paddingBottom: 24,
  },
  welcomeHero: {
    alignItems: 'center',
    marginBottom: 24,
  },
  welcomeAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'transparent',
    borderWidth: 1.2,
    borderColor: colors.isDark ? 'rgba(45, 186, 78, 0.35)' : 'rgba(45, 186, 78, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    overflow: 'hidden',
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: colors.isDark ? 0.3 : 0.1,
    shadowRadius: 10,
    elevation: 3,
  },
  welcomeAvatarImage: {
    width: 48,
    height: 48,
    transform: [{ scale: 1.25 }],
  },
  execGreetingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.isDark ? '#e2e8f0' : '#475569',
    letterSpacing: -0.2,
    marginBottom: 6,
    textAlign: 'center',
    paddingHorizontal: 16,
    lineHeight: 24,
  },
  execGreetingSub: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    maxWidth: 340,
    textAlign: 'center',
  },
  deckContainer: {
    width: '100%',
    height: 122,
    alignItems: 'center',
    justifyContent: 'flex-start',
    position: 'relative',
    marginTop: 6,
  },
  deckCardBehind: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 104,
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  deckCardFront: {
    width: '100%',
    height: 104,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: colors.isDark ? 'rgba(45, 186, 78, 0.4)' : 'rgba(22, 163, 74, 0.3)',
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: colors.isDark ? 0.35 : 0.08,
    shadowRadius: 10,
    elevation: 4,
  },
  cardInnerTouchable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  suggestIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.isDark ? 'rgba(45, 186, 78, 0.12)' : 'rgba(45, 186, 78, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  suggestCategory: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 3,
  },
  suggestPrompt: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  deckControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: 18,
  },
  deckArrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deckPaginationBadge: {
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.04)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  deckPaginationText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  deckSwipeHint: {
    fontSize: 11,
    color: colors.textTertiary || '#8E8E9F',
    textAlign: 'center',
    marginTop: 8,
    fontWeight: '500',
  },
  endDeckCard: {
    width: '100%',
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  endIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.isDark ? 'rgba(45, 186, 78, 0.12)' : 'rgba(45, 186, 78, 0.08)',
    borderWidth: 1,
    borderColor: colors.accent,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  endTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
    textAlign: 'center',
  },
  endSub: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 17,
    marginBottom: 16,
    maxWidth: 280,
  },
  endActionRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  endBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    paddingVertical: 10,
    borderRadius: 12,
  },
  endBtnPrimaryText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  endBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    borderRadius: 12,
  },
  endBtnSecondaryText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  chatList: {
    padding: 16,
    paddingBottom: 20,
  },
  chatAvatarBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'transparent',
    borderWidth: 1.2,
    borderColor: colors.isDark ? 'rgba(16, 185, 129, 0.45)' : 'rgba(16, 185, 129, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    marginTop: 4,
    overflow: 'hidden',
  },
  chatAvatarImg: {
    width: 28,
    height: 28,
    transform: [{ scale: 1.15 }],
  },
  chatBubble: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxWidth: '86%',
  },
  copyRow: {
    flexDirection: 'row',
    marginTop: 6,
    paddingTop: 2,
  },
  copyRowUser: {
    justifyContent: 'flex-end',
  },
  copyRowBot: {
    justifyContent: 'flex-start',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  copyBtnUser: {
    backgroundColor: colors.isDark ? 'rgba(0, 0, 0, 0.25)' : 'rgba(16, 185, 129, 0.15)',
  },
  copyBtnBot: {
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)',
  },
  copyBtnSuccess: {
    backgroundColor: colors.isDark ? 'rgba(16, 185, 129, 0.2)' : 'rgba(16, 185, 129, 0.15)',
  },
  copyBtnText: {
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 4,
  },
  userBubble: {
    backgroundColor: colors.isDark ? '#1b3b27' : '#dcfce7',
    alignSelf: 'flex-end',
    borderWidth: 1,
    borderColor: colors.accent,
    borderBottomRightRadius: 4,
  },
  botBubble: {
    backgroundColor: colors.card,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  chatText: {
    fontSize: 14,
    lineHeight: 21,
  },
  userChatText: {
    color: colors.text,
    fontWeight: '500',
  },
  botChatText: {
    color: colors.text,
  },
  inputArea: {
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inputAreaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  aiDisclaimerText: {
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 2,
    letterSpacing: 0.1,
  },
  chatTextInput: {
    flex: 1,
    backgroundColor: colors.inputBackground,
    color: colors.text,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 44,
    maxHeight: 90,
    fontSize: 14,
    borderWidth: 1,
    borderColor: colors.inputBorder,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  sendBtnDisabled: {
    backgroundColor: colors.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
  },
  typingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 8,
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
    marginRight: 4,
  },
  sliderControl: {
    marginBottom: 14,
  },
  sliderLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
  },
  sliderRow: {
    flexDirection: 'row',
  },
  sliderBtn: {
    backgroundColor: colors.inputBackground,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  sliderBtnText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
  },
  simResults: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
  },
  simResultBox: {
    alignItems: 'center',
    width: '32%',
  },
  simResultLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  simResultVal: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 4,
  },
  keyInputSection: {
    marginTop: 12,
  },
  keyLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    marginTop: 6,
  },
  settingsInput: {
    flex: 1,
    backgroundColor: colors.inputBackground,
    color: colors.text,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 38,
    borderWidth: 1,
    borderColor: colors.inputBorder,
  },
  saveBtn: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: colors.accent,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  bankAlertBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.isDark ? 'rgba(255, 82, 82, 0.1)' : 'rgba(255, 82, 82, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  badgePulseDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF5252',
  },
  bankNotificationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 215, 0, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 215, 0, 0.2)',
    borderRadius: 16,
    padding: 12,
    marginTop: 8,
    marginBottom: 16,
  },
  bannerText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
  },
  bannerActionBtn: {
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginLeft: 8,
  },
  bannerActionText: {
    color: colors.buttonSecondaryText,
    fontSize: 11,
    fontWeight: '700',
  },
  autoTrackingSoftBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(45, 186, 78, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(45, 186, 78, 0.25)',
    borderRadius: 16,
    padding: 12,
    marginTop: 8,
    marginBottom: 16,
  },
  autoTrackingIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(45, 186, 78, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  autoTrackingBannerTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  autoTrackingBannerDesc: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  autoTrackingActionBtn: {
    backgroundColor: '#2dba4e',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginLeft: 8,
  },
  autoTrackingActionText: {
    color: '#0B0E14',
    fontSize: 12,
    fontWeight: '800',
  },
  modalOverlayFull: {
    flex: 1,
    backgroundColor: 'rgba(36, 41, 46, 0.8)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    ...(Platform.OS === 'web' ? { height: '100dvh' as any, width: '100vw' as any, position: 'fixed' as any, top: 0, left: 0, right: 0, bottom: 0 } : {}),
  },
  modalCardFull: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    width: '100%',
    maxWidth: 640,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBackground,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 12,
    height: 46,
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    height: '100%',
  },
  popularSection: {
    paddingVertical: 10,
    marginBottom: 10,
  },
  sectionSubHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 14,
    letterSpacing: 0.5,
  },
  popularGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: -4,
  },
  popularItem: {
    width: '23%',
    alignItems: 'center',
    marginVertical: 10,
  },
  popularBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  popularBadgeText: {
    color: '#fafbfc',
    fontSize: 16,
    fontWeight: '800',
  },
  popularLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    fontWeight: '600',
    lineHeight: 14,
  },
  bankListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBackground,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 64,
    marginVertical: 5,
  },
  bankIconContainer: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginRight: 14,
  },
  bankLogoBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    flexShrink: 0,
  },
  bankLogoText: {
    color: colors.text,
    fontWeight: '800',
    fontSize: 14,
  },
  bankMeta: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    marginRight: 10,
  },
  bankNameText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  bankCodeText: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
    letterSpacing: 0.5,
  },
  bankChevron: {
    flexShrink: 0,
    marginLeft: 'auto',
  },
  formBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  formBackText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
    marginLeft: 6,
  },
  formFieldContainer: {
    marginBottom: 16,
  },
  formFieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  formInputGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBackground,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 12,
    height: 48,
    paddingHorizontal: 12,
  },
  formInputIcon: {
    marginRight: 10,
  },
  formInputField: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
  },
  formInputFieldDisabled: {
    flex: 1,
    color: colors.textTertiary,
    fontSize: 14,
  },
  submitBankBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    marginTop: 24,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  submitBankBtnText: {
    color: colors.buttonSecondaryText,
    fontSize: 15,
    fontWeight: '800',
  },
  bankFormHeader: {
    alignItems: 'center',
    marginVertical: 10,
  },
  bankFormTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 8,
  },
  bankFormSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 82, 82, 0.1)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.2)',
    padding: 12,
    marginBottom: 20,
    width: '100%',
  },
  errorTextInline: {
    color: '#FF5252',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  verificationContainer: {
    padding: 20,
    alignItems: 'center',
  },
  verificationTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
    textAlign: 'center',
  },
  verificationSubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: 24,
    textAlign: 'center',
  },
  verifyStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  verifyStepText: {
    fontSize: 14,
    color: colors.text,
    marginLeft: 12,
    flex: 1,
  },
  verifyStepTextPending: {
    color: colors.textSecondary,
  },
  verifyStepTextSuccess: {
    color: colors.accent,
  },
  verifyStepTextFailed: {
    color: '#FF5252',
  },
  verificationFailureCheckbox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    padding: 12,
    backgroundColor: 'rgba(255, 82, 82, 0.05)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 82, 82, 0.1)',
    width: '100%',
  },
  verificationFailureText: {
    color: '#FF5252',
    fontSize: 13,
    marginLeft: 8,
  },
  discoveredCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 16,
    width: '100%',
    marginTop: 16,
  },
  discoveredHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  discoveredTitleBlock: {
    marginLeft: 12,
    flex: 1,
  },
  discoveredBankName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  discoveredAccountType: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  discoveredDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  discoveredDetailLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  discoveredDetailValue: {
    fontSize: 13,
    color: colors.text,
    fontWeight: '600',
  },
  discoveredSuccessText: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 8,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 10,
    marginTop: 20,
  },
  retryButtonText: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 14,
  },
});

const getNavStyles = (colors: any) => StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(36, 41, 46, 0.8)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  modalSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 16,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.buttonSecondaryBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  largeAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  largeAvatarText: {
    color: colors.accent,
    fontWeight: '800',
    fontSize: 24,
  },
  profileMeta: {
    flex: 1,
  },
  profileName: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  profileEmail: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  providerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  providerBadge: {
    backgroundColor: colors.accentMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  providerBadgeText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  metaInfoBlock: {
    backgroundColor: colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 24,
  },
  metaLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginVertical: 3,
  },
  metaValue: {
    color: colors.text,
    fontWeight: '700',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.buttonSecondaryBackground,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    borderRadius: 14,
  },
  logoutBtnText: {
    color: colors.buttonSecondaryText,
    fontSize: 14,
    fontWeight: '700',
  },
});
