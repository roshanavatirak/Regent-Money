// Settings → Password: set a password (Google sign-ups) or change it, after an email code.
// Steps: send code → enter code (checked by itself on the 6th digit) → new password → done.
// Design: https://claude.ai/artifact/JjoQ8mpw9G9HLP7vpwWbjB. Keep the copy lean.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Font from 'expo-font';
import * as Haptics from 'expo-haptics';
import { useNavigation } from '@react-navigation/native';
import { useAuthStore, useTheme } from '../store';
import { KeyboardScreen } from '../components/KeyboardScreen';
import { authService, PasswordStepError } from '../services/authService';
import {
  canSavePassword,
  cleanCode,
  CODE_LENGTH,
  formatCountdown,
  formatWait,
  maskEmail,
  passwordProblem,
  PASSWORD_MIN,
} from '../features/password/passwordForm';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';

type Step = 'send' | 'code' | 'password' | 'done';
const STEP_INDEX: Record<Step, number> = { send: 0, code: 1, password: 2, done: 3 };

const palette = (colors: any, isDark: boolean) => ({
  page: isDark ? colors.background : '#F3F6F4',
  card: isDark ? colors.card : '#FFFFFF',
  border: isDark ? 'rgba(250, 251, 252, 0.10)' : '#E1E9E4',
  ink: isDark ? '#FFFFFF' : '#0B1F17',
  muted: isDark ? 'rgba(250, 251, 252, 0.66)' : '#5B6B63',
  label: isDark ? 'rgba(250, 251, 252, 0.72)' : '#5E7A6C',
  focus: isDark ? LIME : FOREST,
  track: isDark ? 'rgba(250, 251, 252, 0.14)' : '#DDE7E1',
  soft: isDark ? 'rgba(184, 243, 107, 0.14)' : '#E3F2E8',
  danger: isDark ? '#FF8A6B' : '#B42318',
  dangerBg: isDark ? 'rgba(255, 138, 107, 0.12)' : '#FDF1F1',
  dangerLine: isDark ? 'rgba(255, 138, 107, 0.35)' : '#F4CCCC',
  ok: isDark ? LIME : '#16A34A',
});
type Palette = ReturnType<typeof palette>;

const fonts = () => ({
  display: Font.isLoaded('BricolageGrotesque_800ExtraBold') ? 'BricolageGrotesque_800ExtraBold' : undefined,
  body: Font.isLoaded('Figtree_500Medium') ? 'Figtree_500Medium' : undefined,
  semi: Font.isLoaded('Figtree_600SemiBold') ? 'Figtree_600SemiBold' : undefined,
  bold: Font.isLoaded('Figtree_700Bold') ? 'Figtree_700Bold' : undefined,
});
const ff = (family: string | undefined, weight: '500' | '600' | '700' | '800') =>
  family ? { fontFamily: family } : { fontWeight: weight };

/** Seconds left until `until`, ticking once a second. */
function useSecondsLeft(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // catch up at once when a new deadline is set
    const id = setInterval(() => {
      tick();
      if (Date.now() >= until) clearInterval(id);
    }, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export const PasswordScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const p = useMemo(() => palette(colors, isDark), [colors, isDark]);
  const font = fonts();
  const user = useAuthStore((s) => s.user);

  // Fixed when the screen opens, so the copy doesn't flip to "change" right after saving
  const [isChange] = useState(!!user?.hasPassword);
  const [step, setStep] = useState<Step>('send');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sentTo, setSentTo] = useState(maskEmail(user?.email));
  const [resendAt, setResendAt] = useState(0);
  const resendIn = useSecondsLeft(resendAt);

  const [code, setCode] = useState('');
  const codeRef = useRef<TextInput>(null);
  const checking = useRef(false);
  const [ticket, setTicket] = useState('');

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [hidden, setHidden] = useState(true);
  const confirmRef = useRef<TextInput>(null);

  const showError = (err: unknown) => setError((err as Error)?.message || 'Something went wrong. Please try again.');

  const sendCode = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authService.sendPasswordCode();
      setSentTo(res.sentTo || maskEmail(user?.email));
      setResendAt(Date.now() + (res.retryAfterSeconds || 60) * 1000);
      setCode('');
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 350);
    } catch (e) {
      const err = e as PasswordStepError;
      if (err.code === 'CODE_TOO_SOON' && step === 'send') {
        // A code went out moments ago and still works: go and type it in
        setResendAt(Date.now() + (err.retryAfterSeconds || 60) * 1000);
        setStep('code');
        setTimeout(() => codeRef.current?.focus(), 350);
      } else if (err.code === 'CODE_DAILY_LIMIT' && err.retryAfterSeconds) {
        setError(`You’ve asked for too many codes today. Try again in ${formatWait(err.retryAfterSeconds)}.`);
      } else {
        if (err.retryAfterSeconds) setResendAt(Date.now() + err.retryAfterSeconds * 1000);
        showError(err);
      }
    } finally {
      setBusy(false);
    }
  }, [busy, step, user?.email]);

  const checkCode = useCallback(async (value: string) => {
    if (checking.current) return;
    checking.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await authService.verifyPasswordCode(value);
      setTicket(res.ticket);
      setStep('password');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      const err = e as PasswordStepError;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      showError(err);
      setCode('');
      // A burnt or expired code can't be retried: only "Resend" helps, so keep the keyboard down
      if (err.code === 'CODE_BURNT' || err.code === 'CODE_EXPIRED') {
        setResendAt(0);
        codeRef.current?.blur();
      } else {
        setTimeout(() => codeRef.current?.focus(), 50);
      }
    } finally {
      checking.current = false;
      setBusy(false);
    }
  }, []);

  const onCodeChange = (text: string) => {
    if (checking.current) return;
    const value = cleanCode(text);
    setCode(value);
    if (value.length && error) setError(null);
    if (value.length === CODE_LENGTH) checkCode(value);
  };

  const pasteCode = async () => {
    const text = await Clipboard.getStringAsync().catch(() => '');
    const value = cleanCode(text || '');
    if (value.length === CODE_LENGTH) onCodeChange(value);
    else setError('No 6-digit code to paste.');
  };

  const save = async () => {
    const problem = passwordProblem(password, user?.email);
    if (problem) return setError(problem);
    if (password !== confirm) return setError('The passwords don’t match.');
    setBusy(true);
    setError(null);
    try {
      await authService.savePassword(ticket, password);
      setPassword('');
      setConfirm('');
      setStep('done');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      const err = e as PasswordStepError;
      if (err.code === 'TICKET_INVALID') {
        setTicket('');
        setCode('');
        setResendAt(0);
        setStep('code');
      }
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const title =
    step === 'send'
      ? isChange ? 'Change password' : 'Set a password'
      : step === 'code'
        ? 'Enter the code'
        : isChange ? 'Choose a new password' : 'Create your password';

  const matches = confirm.length > 0 && confirm === password;

  return (
    <View style={[styles.screen, { backgroundColor: p.page }]}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.backBtn, { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.7 : 1 }]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name={step === 'done' ? 'x' : 'arrow-left'} size={18} color={p.focus} />
        </Pressable>
        {step !== 'done' && (
          <View style={styles.progress} accessibilityLabel={`Step ${STEP_INDEX[step] + 1} of 3`}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.bar, { backgroundColor: i <= STEP_INDEX[step] ? p.focus : p.track }]} />
            ))}
          </View>
        )}
      </View>

      <KeyboardScreen
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {step === 'done' ? (
          <Animated.View entering={FadeIn.duration(350)}>
            <View style={styles.hero}>
              <View style={styles.heroCheck}>
                <Feather name="check" size={30} color={FOREST} />
              </View>
              <Text style={[styles.heroTitle, ff(font.display, '800')]}>{isChange ? 'Password changed' : 'Password set'}</Text>
              <Text style={[styles.heroLine, ff(font.body, '500')]}>
                {isChange ? 'Use it next time you log in.' : 'Log in with your email or with Google.'}
              </Text>
            </View>
            <Text style={[styles.note, { color: p.muted }, ff(font.body, '500')]}>Other devices were signed out.</Text>
            <PrimaryButton label="Back to Settings" onPress={() => navigation.goBack()} p={p} font={font.bold} />
          </Animated.View>
        ) : (
          <Animated.View key={step} entering={FadeInDown.duration(300)}>
            <Text style={[styles.title, { color: p.ink }, ff(font.display, '800')]}>{title}</Text>
            <Text style={[styles.lead, { color: p.muted }, ff(font.body, '500')]}>
              {step === 'send'
                ? 'We’ll email you a code to confirm it’s you.'
                : step === 'code'
                  ? `Sent to ${sentTo}`
                  : `At least ${PASSWORD_MIN} characters.`}
            </Text>

            {error && (
              <Animated.View
                entering={FadeIn.duration(200)}
                style={[styles.banner, { backgroundColor: p.dangerBg, borderColor: p.dangerLine }]}
                accessibilityLiveRegion="polite"
              >
                <Feather name="alert-circle" size={16} color={p.danger} />
                <Text style={[styles.bannerText, { color: p.danger }, ff(font.semi, '600')]}>{error}</Text>
              </Animated.View>
            )}

            {step === 'send' && (
              <>
                <View style={[styles.emailCard, { backgroundColor: p.card, borderColor: p.border }]}>
                  <View style={[styles.emailIcon, { backgroundColor: p.soft }]}>
                    <Feather name="mail" size={18} color={p.focus} />
                  </View>
                  <Text style={[styles.emailText, { color: p.ink }, ff(font.semi, '600')]} numberOfLines={1}>
                    {sentTo}
                  </Text>
                </View>
                <PrimaryButton
                  label={resendIn > 0 ? `Send code in ${formatCountdown(resendIn)}` : 'Send code'}
                  onPress={sendCode}
                  loading={busy}
                  disabled={resendIn > 0}
                  p={p}
                  font={font.bold}
                />
              </>
            )}

            {step === 'code' && (
              <>
                <CodeBoxes
                  value={code}
                  onChange={onCodeChange}
                  inputRef={codeRef}
                  locked={busy}
                  invalid={!!error}
                  p={p}
                  font={font.display}
                />
                <View style={styles.codeRow}>
                  {busy ? (
                    <View style={styles.checking}>
                      <ActivityIndicator size="small" color={p.focus} />
                      <Text style={[styles.small, { color: p.muted }, ff(font.semi, '600')]}>Checking code…</Text>
                    </View>
                  ) : (
                    <Pressable
                      onPress={pasteCode}
                      style={({ pressed }) => [styles.pill, { backgroundColor: p.soft, opacity: pressed ? 0.7 : 1 }]}
                      accessibilityRole="button"
                    >
                      <Feather name="clipboard" size={14} color={p.focus} />
                      <Text style={[styles.small, { color: p.focus }, ff(font.bold, '700')]}>Paste</Text>
                    </Pressable>
                  )}
                  {resendIn > 0 ? (
                    <Text style={[styles.small, { color: p.muted }, ff(font.semi, '600')]}>
                      Resend in {formatCountdown(resendIn)}
                    </Text>
                  ) : (
                    <Pressable onPress={sendCode} disabled={busy} hitSlop={10} accessibilityRole="button">
                      <Text style={[styles.small, { color: p.focus }, ff(font.bold, '700')]}>Resend code</Text>
                    </Pressable>
                  )}
                </View>
              </>
            )}

            {step === 'password' && (
              <>
                <PasswordField
                  label="New password"
                  value={password}
                  onChangeText={(t) => {
                    setPassword(t);
                    if (error) setError(null);
                  }}
                  hidden={hidden}
                  onToggle={() => setHidden((h) => !h)}
                  autoFocus
                  returnKeyType="next"
                  onSubmitEditing={() => confirmRef.current?.focus()}
                  p={p}
                  font={font}
                />
                <PasswordField
                  label="Confirm password"
                  value={confirm}
                  onChangeText={(t) => {
                    setConfirm(t);
                    if (error) setError(null);
                  }}
                  hidden={hidden}
                  inputRef={confirmRef}
                  returnKeyType="done"
                  onSubmitEditing={save}
                  right={matches ? <Feather name="check-circle" size={18} color={p.ok} /> : null}
                  p={p}
                  font={font}
                />
                <PrimaryButton
                  label="Save password"
                  onPress={save}
                  loading={busy}
                  disabled={!canSavePassword(password, confirm, user?.email)}
                  p={p}
                  font={font.bold}
                />
              </>
            )}
          </Animated.View>
        )}
      </KeyboardScreen>
    </View>
  );
};

/** Six boxes over one hidden input, so the keyboard, SMS/email autofill and paste all just work. */
function CodeBoxes({
  value,
  onChange,
  inputRef,
  locked,
  invalid,
  p,
  font,
}: {
  value: string;
  onChange: (text: string) => void;
  inputRef: React.RefObject<TextInput | null>;
  locked: boolean;
  invalid: boolean;
  p: Palette;
  font?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => inputRef.current?.focus()} style={styles.boxes} accessibilityLabel="Code">
      {Array.from({ length: CODE_LENGTH }, (_, i) => {
        const active = focused && !locked && i === Math.min(value.length, CODE_LENGTH - 1);
        return (
          <View
            key={i}
            style={[
              styles.box,
              {
                backgroundColor: p.card,
                borderColor: invalid ? p.dangerLine : active ? p.focus : p.border,
                borderWidth: active ? 2 : 1.5,
                opacity: locked ? 0.6 : 1,
              },
            ]}
          >
            <Text style={[styles.boxText, { color: p.ink }, ff(font, '800')]}>{value[i] ?? ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        editable={!locked}
        keyboardType="number-pad"
        maxLength={CODE_LENGTH}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        importantForAutofill="yes"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        caretHidden
        style={styles.hiddenInput}
        accessibilityLabel="Six-digit code"
      />
    </Pressable>
  );
}

function PasswordField({
  label,
  hidden,
  onToggle,
  inputRef,
  right,
  p,
  font,
  ...input
}: React.ComponentProps<typeof TextInput> & {
  label: string;
  hidden: boolean;
  onToggle?: () => void;
  inputRef?: React.Ref<TextInput>;
  right?: React.ReactNode;
  p: Palette;
  font: ReturnType<typeof fonts>;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: p.label }, ff(font.semi, '600')]}>{label}</Text>
      <View style={[styles.inputBox, { backgroundColor: p.card, borderColor: focused ? p.focus : p.border }]}>
        <Feather name="lock" size={18} color={focused ? p.focus : p.muted} />
        <TextInput
          ref={inputRef}
          secureTextEntry={hidden}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          placeholderTextColor={p.muted}
          selectionColor={p.focus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: p.ink }, ff(font.body, '500')]}
          {...input}
        />
        {right}
        {onToggle && (
          <Pressable
            onPress={onToggle}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
          >
            <Feather name={hidden ? 'eye-off' : 'eye'} size={18} color={p.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
  p,
  font,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  p: Palette;
  font?: string;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? p.track : FOREST, opacity: pressed ? 0.85 : 1 },
      ]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
    >
      {loading ? (
        <ActivityIndicator color={LIME} />
      ) : (
        <Text style={[styles.buttonText, { color: disabled ? p.muted : LIME }, ff(font, '700')]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingBottom: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  body: { paddingHorizontal: 20, paddingTop: 20 },
  title: { fontSize: 30, letterSpacing: -0.6, lineHeight: 36 },
  lead: { fontSize: 15, lineHeight: 22, marginTop: 8 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 20,
  },
  bannerText: { flex: 1, fontSize: 14, lineHeight: 20 },
  emailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    marginTop: 24,
  },
  emailIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  emailText: { flex: 1, fontSize: 16 },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 28 },
  box: { flex: 1, maxWidth: 52, height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  boxText: { fontSize: 26 },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, minHeight: 34 },
  checking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 34, borderRadius: 17 },
  small: { fontSize: 14 },
  field: { marginTop: 22 },
  label: { fontSize: 13, marginBottom: 8 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 16,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 0 },
  button: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: 28 },
  buttonText: { fontSize: 16 },
  hero: { backgroundColor: FOREST, borderRadius: 28, padding: 28, alignItems: 'center', marginTop: 12 },
  heroCheck: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: LIME,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  heroTitle: { color: '#FFFFFF', fontSize: 28, letterSpacing: -0.5 },
  heroLine: { color: 'rgba(255, 255, 255, 0.78)', fontSize: 15, marginTop: 8, textAlign: 'center' },
  note: { fontSize: 14, textAlign: 'center', marginTop: 18 },
});
