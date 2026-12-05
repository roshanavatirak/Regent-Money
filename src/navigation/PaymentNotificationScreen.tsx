// src/navigation/PaymentNotificationScreen.tsx
//
// "Detect payments from UPI apps": the in-app disclosure Google Play requires before we send
// the user to Android's Notification access screen, then the controls once it's on.
//
// States: intro (not opted in) → needs_access (opted in, access not granted) → active.
// With live sync, detected payments are added to the account and matched with the bank SMS.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Switch,
  StatusBar,
  AppState,
  ActivityIndicator,
  Alert,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Font from 'expo-font';
import { useTheme, usePrivacyModalStore } from '../store';
import {
  paymentNotificationService,
  sortSources,
  parseRate,
  PaymentNotifStatus,
  PaymentNotifSource,
  ShadowSummary,
  PAYMENT_NOTIF_LIVE_SYNC,
} from '../services/paymentNotificationService';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

type FeatherName = keyof typeof Feather.glyphMap;

const fonts = () => ({
  display: Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined,
  body: Font.isLoaded('Figtree_500Medium') ? 'Figtree_500Medium' : undefined,
  semi: Font.isLoaded('Figtree_600SemiBold') ? 'Figtree_600SemiBold' : undefined,
  bold: Font.isLoaded('Figtree_700Bold') ? 'Figtree_700Bold' : undefined,
});
const ff = (family: string | undefined, weight: '500' | '600' | '700' | '800') =>
  family ? { fontFamily: family } : { fontWeight: weight };

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const timeAgo = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

type Palette = { soft: string; accent: string; onAccent: string; ink: string };
type Fonts = ReturnType<typeof fonts>;

const Point: React.FC<{ icon: FeatherName; p: Palette; font: Fonts; children: React.ReactNode }> = ({ icon, p, font, children }) => (
  <View style={s.point}>
    <View style={[s.pointIcon, { backgroundColor: p.soft }]}>
      <Feather name={icon} size={16} color={p.accent} />
    </View>
    <Text style={[s.pointText, { color: p.ink }, ff(font.body, '500')]}>{children}</Text>
  </View>
);

const Primary: React.FC<{ label: string; onPress: () => void; busy: boolean; p: Palette; font: Fonts }> = ({ label, onPress, busy, p, font }) => (
  <Pressable
    onPress={onPress}
    disabled={busy}
    style={({ pressed }) => [s.primary, { backgroundColor: p.accent }, pressed && { transform: [{ scale: 0.98 }] }]}
    accessibilityRole="button"
  >
    {busy ? <ActivityIndicator color={p.onAccent} /> : <Text style={[s.primaryText, { color: p.onAccent }, ff(font.bold, '700')]}>{label}</Text>}
  </Pressable>
);

interface Props {
  navigation: any;
}

export const PaymentNotificationScreen: React.FC<Props> = ({ navigation }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const font = fonts();

  const p = {
    page: isDark ? colors.background : '#F3F6F4',
    card: isDark ? colors.card : '#FFFFFF',
    border: isDark ? 'rgba(250, 251, 252, 0.08)' : '#E1E9E4',
    divider: isDark ? 'rgba(250, 251, 252, 0.08)' : '#EEF3F0',
    ink: isDark ? '#FFFFFF' : '#0B1F17',
    muted: isDark ? 'rgba(250, 251, 252, 0.66)' : '#5B6B63',
    accent: isDark ? LIME : FOREST,
    onAccent: isDark ? FOREST : LIME,
    soft: isDark ? 'rgba(184,243,107,0.12)' : '#E3F2E8',
    warnBg: isDark ? 'rgba(255, 194, 77, 0.14)' : '#FFF1D6',
    warnFg: isDark ? '#FFC24D' : '#9A5B00',
    danger: isDark ? '#FF8A6B' : '#B42E17',
    bubble: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F2',
    trackOff: isDark ? 'rgba(250, 251, 252, 0.18)' : '#D5DFD9',
  };

  const [status, setStatus] = useState<PaymentNotifStatus | null>(null);
  const [sources, setSources] = useState<PaymentNotifSource[]>([]);
  const [summary, setSummary] = useState<ShadowSummary>({ total: 0, stats: {}, recent: [] });
  const [busy, setBusy] = useState(false);
  const [showAllApps, setShowAllApps] = useState(false);

  const refresh = useCallback(async () => {
    // Newly approved apps come from the server; a slow network only delays them
    await Promise.race([paymentNotificationService.syncApprovedSources(), new Promise((r) => setTimeout(r, 2500))]);
    const [st, src, sum] = await Promise.all([
      paymentNotificationService.getStatus(),
      paymentNotificationService.getSources(),
      paymentNotificationService.getShadowSummary(8),
    ]);
    await paymentNotificationService.alignLiveSync(st);
    setStatus({ ...st, liveSync: st.enabled ? PAYMENT_NOTIF_LIVE_SYNC : st.liveSync });
    setSources(sortSources(src));
    setSummary(sum);
  }, []);

  // Re-check when the screen gains focus and when the user comes back from Android settings
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const optIn = async () => {
    setBusy(true);
    try {
      const opened = await paymentNotificationService.optIn();
      if (!opened) {
        Alert.alert(
          'Open settings manually',
          'Go to Settings › Notifications › Notification access (sometimes called Device & app notifications) and turn on Regent Money.'
        );
      }
    } catch (e) {
      console.warn('[PaymentNotif] opt-in failed:', e);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const turnOff = () => {
    Alert.alert(
      'Stop detecting payments?',
      'Regent will stop reading payment app notifications right away. You can also remove Notification access in Android settings.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: async () => {
            await paymentNotificationService.turnOff();
            refresh();
          },
        },
      ]
    );
  };

  const clearData = () => {
    Alert.alert(
      'Clear detection history?',
      status?.liveSync
        ? `This clears the list of ${summary.total === 1 ? '1 payment' : `${summary.total} payments`} detected on this phone. Transactions already added to Regent stay; delete those from your transactions.`
        : `This removes ${summary.total === 1 ? 'the 1 payment' : `all ${summary.total} payments`} detected from notifications on this phone. It can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await paymentNotificationService.clearData();
            refresh();
          },
        },
      ]
    );
  };

  const toggleSource = async (pkg: string, enabled: boolean) => {
    setSources((prev) => prev.map((s) => (s.pkg === pkg ? { ...s, enabled } : s)));
    try {
      await paymentNotificationService.setSourceEnabled(pkg, enabled);
    } catch {
      refresh();
    }
  };

  const Header = (
    <View style={[s.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
      <Pressable
        onPress={() => navigation.goBack()}
        style={({ pressed }) => [s.backBtn, { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.7 : 1 }]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Feather name="arrow-left" size={18} color={p.accent} />
      </Pressable>
    </View>
  );

  if (!paymentNotificationService.isSupported()) {
    return (
      <View style={[s.container, { backgroundColor: p.page }]}>
        {Header}
        <View style={s.center}>
          <Text style={[s.stateTitle, { color: p.ink }, ff(font.display, '800')]}>Android only</Text>
          <Text style={[s.stateSub, { color: p.muted }, ff(font.body, '500')]}>
            Reading payment app notifications isn’t possible on this device.
          </Text>
        </View>
      </View>
    );
  }

  if (!status) {
    return (
      <View style={[s.container, { backgroundColor: p.page }]}>
        {Header}
        <View style={s.center}>
          <ActivityIndicator color={p.accent} />
        </View>
      </View>
    );
  }

  const installed = sources.filter((x) => x.installed);
  const listed = showAllApps ? sources : installed.length > 0 ? installed : sources;

  /* ---------------------------------------------------------------- */
  /* Intro: the disclosure                                             */
  /* ---------------------------------------------------------------- */
  if (!status.enabled) {
    // Name only apps that will be read: found and newly approved apps start off
    const readable = installed.filter((x) => x.enabled);
    const names = (readable.length > 0 ? readable : sources.filter((x) => x.enabled)).slice(0, 4).map((x) => x.appName);
    return (
      <View style={[s.container, { backgroundColor: p.page, paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={p.page} />
        {Header}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
          <Animated.View entering={FadeInDown.duration(450)} style={[s.demo, { backgroundColor: p.card, borderColor: p.border }]}>
            <View style={s.senderRow}>
              <Feather name="bell" size={13} color={p.muted} />
              <Text style={[s.sender, { color: p.muted }, ff(font.semi, '600')]}>PhonePe · now</Text>
            </View>
            <View style={[s.bubble, { backgroundColor: p.bubble }]}>
              <Text style={[s.bubbleText, { color: p.ink }, ff(font.body, '500')]}>Paid ₹120 to Sharma Tea Stall</Text>
            </View>
            <Animated.View entering={FadeIn.delay(450).duration(300)} style={s.arrow}>
              <Feather name="arrow-down" size={18} color={isDark ? LIME : '#16A34A'} />
            </Animated.View>
            <Animated.View entering={FadeInUp.delay(650).duration(420)} style={[s.txRow, { backgroundColor: p.page }]}>
              <View style={[s.txIcon, { backgroundColor: p.soft }]}>
                <Feather name="coffee" size={18} color={p.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.txName, { color: p.ink }, ff(font.bold, '700')]}>Sharma Tea Stall</Text>
                <Text style={[s.txSub, { color: p.muted }, ff(font.body, '500')]}>Detected in a second</Text>
              </View>
              <Text style={[s.txAmt, { color: p.ink }, ff(font.bold, '700')]}>−₹120</Text>
            </Animated.View>
          </Animated.View>

          <Animated.Text
            entering={FadeInDown.delay(150).duration(450)}
            style={[s.title, { color: p.ink }, ff(font.display, '800')]}
            accessibilityRole="header"
          >
            Catch payments the moment you make them
          </Animated.Text>
          <Animated.Text entering={FadeInDown.delay(220).duration(450)} style={[s.sub, { color: p.muted }, ff(font.body, '500')]}>
            Regent reads payment notifications from{' '}
            {names.length > 0
              ? `${names.slice(0, 3).join(', ')}${sources.length > 3 ? ' and other payment apps' : ''}`
              : 'your payment apps'}
            , to add those payments to your transactions.
          </Animated.Text>

          <Animated.View entering={FadeInDown.delay(300).duration(450)} style={s.points}>
            {/* Google Play's prominent disclosure: what is read, what is sent, that it runs in the
                background, and how to stop. Keep in line with the Privacy policy ("Payment app notifications"). */}
            <Point p={p} font={font} icon="shield">
              Only payment and bank apps. Never chats, emails or OTPs.
            </Point>
            <Point p={p} font={font} icon="smartphone">
              Saved to your account: the amount, who it was with, the app, the time, the account’s last digits and the UPI
              reference. The notification text never leaves your phone.
            </Point>
            <Point p={p} font={font} icon="moon">
              Works in the background, even when Regent is closed or your phone is locked.
            </Point>
            <Point p={p} font={font} icon="toggle-right">Turn it off any time.</Point>
          </Animated.View>

          <Pressable onPress={() => usePrivacyModalStore.getState().openPrivacyModal()} style={s.link} accessibilityRole="link">
            <Text style={[s.linkText, { color: p.accent }, ff(font.semi, '600')]}>Read our Privacy policy</Text>
          </Pressable>
        </ScrollView>

        <Animated.View entering={FadeInDown.delay(380).duration(450)} style={s.footer}>
          <Primary p={p} font={font} busy={busy} label="Agree and continue" onPress={optIn} />
          <Pressable onPress={() => navigation.goBack()} style={s.secondary} accessibilityRole="button">
            <Text style={[s.secondaryText, { color: p.muted }, ff(font.semi, '600')]}>Not now</Text>
          </Pressable>
        </Animated.View>
      </View>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Opted in: needs access, or running                                */
  /* ---------------------------------------------------------------- */
  const { parsed, missed } = parseRate(summary.stats);

  return (
    <View style={[s.container, { backgroundColor: p.page }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={p.page} />
      <View style={[s.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [s.backBtn, { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.7 : 1 }]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={18} color={p.accent} />
        </Pressable>
        <Text style={[s.headerTitle, { color: p.ink }, ff(font.display, '800')]} numberOfLines={1}>
          Payment apps
        </Text>
      </View>

      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
        {/* Status */}
        {status.active ? (
          <Animated.View entering={FadeInDown.duration(350)} style={[s.statusCard, { backgroundColor: FOREST }]}>
            <View style={s.statusRow}>
              <View style={s.liveDot} />
              <Text style={[s.statusLabel, ff(font.semi, '600')]}>
                {status.liveSync ? 'Detecting payments' : 'Detecting payments · test mode'}
              </Text>
            </View>
            <Text style={[s.statusValue, ff(font.display, '800')]}>{summary.total}</Text>
            <Text style={[s.statusSub, ff(font.body, '500')]}>
              {status.liveSync
                ? summary.total === 1
                  ? 'payment detected and added to Regent'
                  : 'payments detected and added to Regent'
                : summary.total === 1
                  ? 'payment detected on this phone'
                  : 'payments detected on this phone'}
              {missed > 0 ? ` · ${missed} couldn’t be read` : ''}
            </Text>
          </Animated.View>
        ) : (
          <Animated.View entering={FadeInDown.duration(350)} style={[s.card, { backgroundColor: p.card, borderColor: p.border }]}>
            <View style={[s.cardIcon, { backgroundColor: p.warnBg }]}>
              <Feather name="bell-off" size={18} color={p.warnFg} />
            </View>
            <Text style={[s.cardTitle, { color: p.ink }, ff(font.bold, '700')]}>One more step</Text>
            <Text style={[s.cardSub, { color: p.muted }, ff(font.body, '500')]}>
              Turn on Notification access for Regent Money in Android settings, then come back here.
            </Text>
            <View style={{ marginTop: 14 }}>
              <Primary p={p} font={font} busy={busy} label="Open Notification access" onPress={() => paymentNotificationService.openAccessSettings()} />
            </View>
          </Animated.View>
        )}

        {/* Autostart help on brands that kill background apps */}
        {status.active && status.needsAutostartHelp && (
          <Animated.View entering={FadeInDown.delay(60).duration(350)} style={[s.card, { backgroundColor: p.card, borderColor: p.border }]}>
            <View style={s.inlineRow}>
              <View style={[s.cardIconSm, { backgroundColor: p.warnBg }]}>
                <Feather name="battery-charging" size={16} color={p.warnFg} />
              </View>
              <Text style={[s.cardTitle, { color: p.ink, marginTop: 0, flex: 1 }, ff(font.bold, '700')]}>Keep it running</Text>
            </View>
            <Text style={[s.cardSub, { color: p.muted }, ff(font.body, '500')]}>
              Your phone can stop Regent in the background and miss payments. Turn on Autostart for Regent Money, and set its battery use to No restrictions.
            </Text>
            <Pressable onPress={() => paymentNotificationService.openAutostartSettings()} style={[s.ghost, { borderColor: p.border }]} accessibilityRole="button">
              <Text style={[s.ghostText, { color: p.accent }, ff(font.bold, '700')]}>Open Autostart settings</Text>
            </Pressable>
          </Animated.View>
        )}

        {/* Recent detections */}
        {status.active && summary.recent.length > 0 && (
          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: p.muted }, ff(font.semi, '600')]}>Recently detected</Text>
            <View style={[s.group, { backgroundColor: p.card, borderColor: p.border }]}>
              {summary.recent.map((tx, i) => (
                <View key={tx.id} style={[s.row, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }]}>
                  <View style={[s.rowIcon, { backgroundColor: p.soft }]}>
                    <Feather name={tx.type === 'credit' ? 'arrow-down-left' : 'arrow-up-right'} size={16} color={p.accent} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={[s.rowTitle, { color: p.ink }, ff(font.bold, '700')]} numberOfLines={1}>
                      {tx.merchant}
                    </Text>
                    <Text style={[s.rowSub, { color: p.muted }, ff(font.body, '500')]} numberOfLines={1}>
                      {tx.app} · {timeAgo(tx.postTime)}
                    </Text>
                  </View>
                  <Text style={[s.amount, { color: tx.type === 'credit' ? (isDark ? LIME : '#15803D') : p.ink }, ff(font.bold, '700')]}>
                    {tx.type === 'credit' ? '+' : '−'}
                    {inr(tx.amount)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Apps */}
        <View style={s.section}>
          <Text style={[s.sectionTitle, { color: p.muted }, ff(font.semi, '600')]}>
            {installed.length > 0 && !showAllApps ? 'Apps on this phone' : 'Supported apps'}
          </Text>
          <View style={[s.group, { backgroundColor: p.card, borderColor: p.border }]}>
            {listed.map((src, i) => {
              const count = summary.stats[src.pkg]?.parsed ?? 0;
              return (
                <View key={src.pkg} style={[s.row, i > 0 && { borderTopWidth: 1, borderTopColor: p.divider }, !src.installed && { opacity: 0.55 }]}>
                  <View style={[s.rowIcon, { backgroundColor: p.soft }]}>
                    <Feather name={src.kind === 'bank' ? 'home' : 'smartphone'} size={16} color={p.accent} />
                  </View>
                  <View style={s.rowText}>
                    <Text style={[s.rowTitle, { color: p.ink }, ff(font.bold, '700')]} numberOfLines={1}>
                      {src.appName}
                    </Text>
                    <Text style={[s.rowSub, { color: p.muted }, ff(font.body, '500')]} numberOfLines={1}>
                      {!src.installed
                        ? 'Not installed'
                        : count > 0
                          ? `${count} detected`
                          : src.origin === 'found' && !src.enabled
                            ? 'Found on this phone · off'
                            : src.origin === 'found'
                              ? 'Found on this phone'
                              : src.kind === 'bank'
                                ? 'Bank app'
                                : 'UPI app'}
                    </Text>
                  </View>
                  <Switch
                    value={src.enabled}
                    onValueChange={(v) => toggleSource(src.pkg, v)}
                    trackColor={{ false: p.trackOff, true: p.accent }}
                    thumbColor={src.enabled ? p.onAccent : '#FFFFFF'}
                    accessibilityLabel={`Read ${src.appName} notifications`}
                  />
                </View>
              );
            })}
          </View>
          {installed.length > 0 && installed.length < sources.length && (
            <Pressable onPress={() => setShowAllApps((v) => !v)} style={s.link} accessibilityRole="button">
              <Text style={[s.linkText, { color: p.accent }, ff(font.semi, '600')]}>
                {showAllApps ? 'Show only apps on this phone' : `Show all ${sources.length} supported apps`}
              </Text>
            </Pressable>
          )}
        </View>

        {/* Data and off switch */}
        <View style={s.section}>
          <Text style={[s.sectionTitle, { color: p.muted }, ff(font.semi, '600')]}>Your data</Text>
          <View style={[s.group, { backgroundColor: p.card, borderColor: p.border }]}>
            <Pressable onPress={clearData} disabled={summary.total === 0} style={({ pressed }) => [s.row, (pressed || summary.total === 0) && { opacity: 0.55 }]} accessibilityRole="button">
              <View style={[s.rowIcon, { backgroundColor: p.soft }]}>
                <Feather name="trash-2" size={16} color={p.accent} />
              </View>
              <View style={s.rowText}>
                <Text style={[s.rowTitle, { color: p.ink }, ff(font.bold, '700')]}>Clear detection history</Text>
                <Text style={[s.rowSub, { color: p.muted }, ff(font.body, '500')]}>
                  {status.liveSync ? 'The on-phone list only; transactions stay in Regent' : 'Only on this phone'} · {parsed} so far
                </Text>
              </View>
            </Pressable>
            <Pressable onPress={turnOff} style={({ pressed }) => [s.row, { borderTopWidth: 1, borderTopColor: p.divider }, pressed && { opacity: 0.7 }]} accessibilityRole="button">
              <View style={[s.rowIcon, { backgroundColor: isDark ? 'rgba(255,138,107,0.18)' : '#FDE4DF' }]}>
                <Feather name="power" size={16} color={p.danger} />
              </View>
              <View style={s.rowText}>
                <Text style={[s.rowTitle, { color: p.danger }, ff(font.bold, '700')]}>Turn off payment detection</Text>
              </View>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 28, letterSpacing: -0.5, flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  stateTitle: { fontSize: 24, letterSpacing: -0.4, textAlign: 'center' },
  stateSub: { fontSize: 15, lineHeight: 22, marginTop: 8, textAlign: 'center' },

  // Intro
  body: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 12 },
  demo: { borderWidth: 1, borderRadius: 28, padding: 18 },
  senderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  sender: { fontSize: 12 },
  bubble: { borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 12 },
  bubbleText: { fontSize: 14, lineHeight: 20 },
  arrow: { alignItems: 'center', paddingVertical: 10 },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 12 },
  txIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  txName: { fontSize: 15 },
  txSub: { fontSize: 12, marginTop: 2 },
  txAmt: { fontSize: 15 },
  title: { fontSize: 30, letterSpacing: -0.8, lineHeight: 34, marginTop: 32 },
  sub: { fontSize: 15, lineHeight: 22, marginTop: 10 },
  points: { marginTop: 22, gap: 14 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pointIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1, fontSize: 14, lineHeight: 20 },
  link: { marginTop: 14, alignSelf: 'flex-start', paddingVertical: 6 },
  linkText: { fontSize: 14, textDecorationLine: 'underline' },
  footer: { paddingHorizontal: 24 },
  primary: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16 },
  secondary: { height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  secondaryText: { fontSize: 15 },

  // Running
  scroll: { paddingHorizontal: 20, paddingTop: 4 },
  statusCard: { borderRadius: 22, paddingHorizontal: 20, paddingVertical: 18 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: LIME },
  statusLabel: { fontSize: 13, color: '#A7C9B5' },
  statusValue: { fontSize: 44, letterSpacing: -1.4, lineHeight: 50, marginTop: 6, color: LIME, fontVariant: ['tabular-nums'] },
  statusSub: { fontSize: 13, color: '#A7C9B5', marginTop: 2 },
  card: { borderWidth: 1, borderRadius: 22, padding: 18, marginTop: 12 },
  cardIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardIconSm: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 17, marginTop: 12 },
  cardSub: { fontSize: 13.5, lineHeight: 19, marginTop: 6 },
  ghost: { height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  ghostText: { fontSize: 14.5 },
  section: { marginTop: 18 },
  sectionTitle: { fontSize: 13, marginBottom: 8, marginLeft: 4 },
  group: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, minHeight: 62 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15 },
  rowSub: { fontSize: 12.5, marginTop: 2 },
  amount: { fontSize: 15, fontVariant: ['tabular-nums'] },
});
