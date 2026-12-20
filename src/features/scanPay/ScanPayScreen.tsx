// Scan & pay: scan a UPI QR → amount, tag, account → the UPI app pays → receipt.
// Opened from the scan button on Home (Android). See scanPayService.ts for what is stored.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useBankStore } from '../../store';
import { isCashProfile } from '../../services/cashService';
import { isCreditCardProfile } from '../creditCards/creditCardLogic';
import { buildPayUri, type UpiPayee } from './upiQr';
import {
  flushQueue,
  listUpiApps,
  newClientId,
  payWithApp,
  recordPayment,
  useScanPayPrefs,
  type UpiApp,
} from './scanPayService';
import { ScanStep } from './ScanStep';
import { AmountStep, type PayChoice } from './AmountStep';
import { PaidStep, PendingStep } from './ResultSteps';
import { HandoffStep } from './HandoffStep';
import { OpeningOverlay, useWhileOpening } from './OpeningOverlay';
import * as Haptics from 'expo-haptics';

type Step = 'scan' | 'amount' | 'handoff' | 'paid' | 'pending' | 'failed';
type SaveState = 'asking' | 'saving' | 'saved' | 'queued' | 'failed';

interface Attempt {
  clientId: string;
  choice: PayChoice;
  referenceId: string | null;
  at: number;
}

export function ScanPayScreen() {
  const navigation = useNavigation<any>();
  const bankProfiles = useBankStore((s) => s.bankProfiles);
  const accounts = useMemo(
    () => bankProfiles.filter((b) => !isCashProfile(b) && !isCreditCardProfile(b) && !(b as any).isDeleted),
    [bankProfiles],
  );
  const { remember } = useScanPayPrefs();

  const [step, setStep] = useState<Step>('scan');
  const [payee, setPayee] = useState<UpiPayee | null>(null);
  const [apps, setApps] = useState<UpiApp[]>([]);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saving');
  const [bankId, setBankId] = useState<string | null>(null);
  const saving = useRef(false);
  const [opening, setOpening] = useState<UpiApp | null>(null);
  const stopOpening = useCallback(() => setOpening(null), []);
  useWhileOpening(!!opening, stopOpening);

  useEffect(() => {
    listUpiApps().then(setApps);
    flushQueue().catch(() => {});
  }, []);

  const close = useCallback(() => navigation.goBack(), [navigation]);

  // Android back: one step back, never out of a finished payment without "Done"
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'amount') {
          setStep('scan');
          return true;
        }
        if (step === 'handoff') {
          setStep('amount');
          return true;
        }
        if (step === 'paid') {
          close();
          return true;
        }
        // Not confirmed: answer the question or tap "Decide later"
        return step === 'pending';
      });
      return () => sub.remove();
    }, [step, close]),
  );

  const save = async (a: Attempt, account: string | null) => {
    if (saving.current) return;
    saving.current = true;
    setSaveState('saving');
    setBankId(account);
    try {
      const saved = await recordPayment({
        clientId: a.clientId,
        amount: a.choice.amount,
        payee: payee!.name,
        vpa: payee!.vpa,
        ...(a.choice.category ? { category: a.choice.category } : {}),
        ...(a.choice.note ? { note: a.choice.note } : {}),
        ...(account ? { bankProfileId: account } : {}),
        ...(a.referenceId ? { referenceId: a.referenceId } : {}),
        app: a.choice.app.packageName,
        timestamp: a.at,
      });
      if (saved) {
        // The bank SMS may already have named the account
        if (saved.bankProfileId) setBankId(saved.bankProfileId);
        setSaveState('saved');
      } else setSaveState('queued');
    } catch {
      setSaveState('failed');
    } finally {
      saving.current = false;
    }
  };

  /** The UPI app reported success (or the person said it went through). */
  const paid = (a: Attempt) => {
    setAttempt(a);
    setStep('paid');
    // Only an account the person picked: never a guess (the bank SMS names it otherwise)
    const account = a.choice.bankId ?? null;
    if (account || accounts.length === 0) save(a, account);
    else setSaveState('asking');
  };

  const pay = async (choice: PayChoice) => {
    if (!payee) return;
    const a: Attempt = { clientId: newClientId(), choice, referenceId: null, at: Date.now() };
    setAttempt(a);
    remember(choice.app.packageName);
    // A person's QR or UPI ID: UPI apps block person-to-person payments that another app starts
    // (UPI risk policy), so the person pays in the UPI app and tells us when it went through.
    if (!payee.merchant) {
      setStep('handoff');
      return;
    }
    // Android takes a moment to bring the UPI app up: show that the tap worked
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setOpening(choice.app);
    try {
      const result = await payWithApp(buildPayUri(payee, choice.amount, choice.note), choice.app.packageName);
      const done = { ...a, referenceId: result.approvalRefNo || null, at: Date.now() };
      if (result.status === 'SUCCESS') paid(done);
      else if (result.status === 'FAILURE') {
        setAttempt(done);
        setStep('failed');
      } else {
        setAttempt(done);
        setStep('pending');
      }
    } catch {
      setStep('failed');
    } finally {
      setOpening(null);
    }
  };

  const bank = accounts.find((b) => b.id === bankId) ?? bankProfiles.find((b) => b.id === bankId) ?? null;

  return (
    <View style={{ flex: 1, backgroundColor: step === 'paid' ? '#0B3D2C' : '#07110D' }}>
      <StatusBar style={step === 'amount' || step === 'pending' || step === 'failed' ? 'dark' : 'light'} />
      {step === 'scan' ? (
        <ScanStep
          onClose={close}
          onPayee={(p) => {
            setPayee(p);
            setStep('amount');
          }}
        />
      ) : null}
      {step === 'amount' && payee ? (
        <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1 }}>
          <AmountStep payee={payee} accounts={accounts} apps={apps} initial={attempt?.choice} onBack={() => setStep('scan')} onPay={pay} />
        </Animated.View>
      ) : null}
      {step === 'handoff' && payee && attempt ? (
        <HandoffStep
          payee={payee}
          amount={attempt.choice.amount}
          app={attempt.choice.app}
          onPaid={() => paid({ ...attempt, at: Date.now() })}
          onBack={() => setStep('amount')}
          onClose={close}
        />
      ) : null}
      {step === 'paid' && payee && attempt ? (
        <PaidStep
          amount={attempt.choice.amount}
          payee={payee.name}
          vpa={payee.vpa}
          app={attempt.choice.app}
          referenceId={attempt.referenceId}
          at={attempt.at}
          category={attempt.choice.category}
          bank={bank}
          accounts={accounts}
          saveState={saveState}
          onPickAccount={(id) => save(attempt, id)}
          onDone={() => {
            // Leaving without answering "Paid from?": saved without an account; the bank SMS names it
            if (saveState === 'asking') save(attempt, null);
            close();
          }}
        />
      ) : null}
      {(step === 'pending' || step === 'failed') && payee && attempt ? (
        <PendingStep
          failed={step === 'failed'}
          amount={attempt.choice.amount}
          payee={payee.name}
          app={attempt.choice.app}
          onPaid={() => paid({ ...attempt, at: attempt.at })}
          onFailed={close}
          onRetry={() => setStep('amount')}
          onClose={close}
        />
      ) : null}
      {opening && step === 'amount' ? <OpeningOverlay app={opening} amount={attempt?.choice.amount} /> : null}
    </View>
  );
}
