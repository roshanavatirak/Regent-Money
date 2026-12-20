import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { PaymentAppIcon, paymentAppName } from './PaymentAppIcon';
import type { SourceKind, TransactionSource } from '../utils/transactionSource';

const FOREST = '#0B3D2C';
const LIME = '#B8F36B';
/** The space the logo keeps in the header (it balances the round button on the right). */
const SIZE = 44;
/** The logo itself: small and quiet, a hint of where the transaction came from. */
const ICON = 26;

const LABELS: Record<SourceKind, string> = {
  sms: 'Detected from SMS',
  email: 'Detected from email',
  app: 'Detected from an app notification',
  voice: 'Added by voice',
  image: 'Added from an image scan',
  statement: 'Added from a statement',
  manual: 'Added by you',
};

/** Two-tone icons: `f` the shape, `l` the detail on it. */
const Glyph = ({ kind, f, l }: { kind: SourceKind; f: string; l: string }) => {
  const detail = { stroke: l, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  const outline = { stroke: f, strokeWidth: 2.1, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  switch (kind) {
    case 'sms':
      return (
        <>
          <Path d="M5 3.5h14A2.5 2.5 0 0 1 21.5 6v9a2.5 2.5 0 0 1-2.5 2.5h-7.2L7 21.4v-3.9H5A2.5 2.5 0 0 1 2.5 15V6A2.5 2.5 0 0 1 5 3.5z" fill={f} />
          <Circle cx={7.6} cy={10.5} r={1.4} fill={l} />
          <Circle cx={12} cy={10.5} r={1.4} fill={l} />
          <Circle cx={16.4} cy={10.5} r={1.4} fill={l} />
        </>
      );
    case 'email':
      return (
        <>
          <Rect x={2} y={4.5} width={20} height={15} rx={3} fill={f} />
          <Path d="M5.8 8.6L12 13.2l6.2-4.6" {...detail} />
        </>
      );
    case 'app':
      return (
        <>
          <Path d="M12 2.5a6.6 6.6 0 0 0-6.6 6.6v4.2l-1.8 3.1c-.5.8.1 1.8 1 1.8h14.8c.9 0 1.5-1 1-1.8l-1.8-3.1V9.1A6.6 6.6 0 0 0 12 2.5z" fill={f} />
          <Path d="M9.4 19.7h5.2a2.6 2.3 0 0 1-5.2 0z" fill={f} />
          <Path d="M8.7 9.4A3.3 3.3 0 0 1 12 6.1" {...detail} />
        </>
      );
    case 'voice':
      return (
        <>
          <Rect x={8} y={2} width={8} height={12.6} rx={4} fill={f} />
          <Path d="M10.8 6.6h2.4M10.8 9.8h2.4" {...detail} />
          <Path d="M4.9 11.2a7.1 7.1 0 0 0 14.2 0M12 18.3v3.2" {...outline} />
        </>
      );
    case 'image':
      return (
        <>
          <Path d="M2.5 7V5A2.5 2.5 0 0 1 5 2.5h2M17 2.5h2A2.5 2.5 0 0 1 21.5 5v2M21.5 17v2a2.5 2.5 0 0 1-2.5 2.5h-2M7 21.5H5A2.5 2.5 0 0 1 2.5 19v-2" {...outline} />
          <Rect x={5.8} y={5.8} width={12.4} height={12.4} rx={2.6} fill={f} />
          <Path d="M7.7 15.8l3-4 2.2 2.5 1.2-1.3 2.2 2.8z" fill={l} />
          <Circle cx={14.7} cy={9.3} r={1.3} fill={l} />
        </>
      );
    case 'statement':
      return (
        <>
          <Path d="M6.5 2h7.8L20 7.7v11.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" fill={f} />
          <Path d="M14.3 2v4.2a1.5 1.5 0 0 0 1.5 1.5H20z" fill={l} />
          <Path d="M7.9 12.2h8.2M7.9 16.4h5" {...detail} />
        </>
      );
    case 'manual':
      return (
        <>
          <Path d="M15.7 3.4a2.5 2.5 0 0 1 3.5 0l1.4 1.4a2.5 2.5 0 0 1 0 3.5L9.3 19.6l-5.6 1.3c-.5.1-.8-.2-.7-.7l1.3-5.6z" fill={f} />
          <Path d="M13.9 6.6l3.5 3.5" {...detail} />
          <Path d="M14.6 21h6" {...outline} />
        </>
      );
  }
};

const GmailLogo = () => (
  <Svg width={17} height={17} viewBox="50 34 92 82">
    <Path fill="#4285F4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
    <Path fill="#34A853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
    <Path fill="#FBBC04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
    <Path fill="#EA4335" d="M72 74V48l24 18 24-18v26L96 92" />
    <Path fill="#C5221F" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2" />
  </Svg>
);

const OutlookLogo = () => (
  <Svg width={17} height={17} viewBox="0 0 24 24">
    <Rect x={7} y={3} width={15} height={10} rx={1.4} fill="#28A8EA" />
    <Path fill="#0A5FB4" d="M7 11.2l7.7 5 7.8-5v7.4a1.9 1.9 0 0 1-1.9 1.9H8.9A1.9 1.9 0 0 1 7 18.6z" />
    <Rect x={1.5} y={6.6} width={11.4} height={11.4} rx={1.6} fill="#0F6CBD" />
    <Ellipse cx={7.2} cy={12.3} rx={2.7} ry={3} stroke="#FFFFFF" strokeWidth={1.7} fill="none" />
  </Svg>
);

const MAILBOXES: Record<string, { name: string; Logo: React.FC }> = {
  gmail: { name: 'Gmail', Logo: GmailLogo },
  outlook: { name: 'Outlook', Logo: OutlookLogo },
};

/**
 * Where a transaction came from, 44 wide: the app's own icon when it is known (PhonePe, Gmail...),
 * otherwise an icon for the kind. Keeps its space when the source is unknown.
 */
export const SourceLogo = ({ source, isDark }: { source: TransactionSource | null; isDark: boolean }) => {
  if (!source) return <View style={{ width: SIZE, height: SIZE }} />;

  const mailbox = source.mailbox ? MAILBOXES[source.mailbox] : undefined;
  const name = mailbox?.name ?? (source.app ? paymentAppName(source.app) : undefined);

  const glyph = (
    <View
      style={{
        width: ICON,
        height: ICON,
        borderRadius: ICON / 2,
        backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={15} height={15} viewBox="0 0 24 24">
        <Glyph kind={source.kind} f={isDark ? '#EAF2EE' : FOREST} l={isDark ? FOREST : LIME} />
      </Svg>
    </View>
  );

  let logo = glyph;
  if (mailbox) {
    logo = (
      <View style={{ width: ICON, height: ICON, borderRadius: 7, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
        <mailbox.Logo />
      </View>
    );
  } else if (source.app) {
    logo = <PaymentAppIcon pkg={source.app} size={ICON} radius={7} fallback={glyph} />;
  }

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name ? `Detected from ${name}` : LABELS[source.kind]}
      style={{ width: SIZE, height: SIZE, justifyContent: 'center' }}
    >
      {logo}
    </View>
  );
};
