import { Logger } from '@nestjs/common';

/**
 * Expo push delivery checks, shared by every sender.
 *
 * Expo answers HTTP 200 even when every message failed: each message gets its own
 * "ticket" in the response body, and a ticket can be an error (for example
 * InvalidCredentials when the Expo project has no FCM key). A successful ticket only
 * means Expo accepted the message. Whether Firebase took it shows up later in a
 * "receipt", fetched with the ticket id. Both are logged here, so a push that never
 * reaches the phone leaves a log line instead of failing silently.
 */

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
// Expo recommends asking for receipts about 15 minutes after sending
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
const RECEIPT_BATCH = 300;

export interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string; [k: string]: unknown };
}

export const maskPushToken = (token?: string | null): string => {
  if (!token || token.length < 15) return '***';
  return `${token.slice(0, 15)}...${token.slice(-5)}`;
};

export const expoHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const accessToken = process.env.EXPO_ACCESS_TOKEN;
  if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
  return headers;
};

/** Reads the tickets from a send response. Logs and returns null when the body has none. */
export const readTickets = async (
  response: Response,
  logger: Logger,
  context: string,
): Promise<ExpoTicket[] | null> => {
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    logger.error(`[${context}] Expo push HTTP ${response.status}: ${text}`);
    return null;
  }
  const body: any = await response.json().catch(() => null);
  if (Array.isArray(body?.errors) && body.errors.length > 0) {
    // Request-level errors, e.g. a missing or wrong EXPO_ACCESS_TOKEN
    logger.error(`[${context}] Expo push request rejected: ${JSON.stringify(body.errors)}`);
  }
  const tickets = body?.data;
  if (!Array.isArray(tickets)) {
    logger.error(`[${context}] Expo push response had no tickets: ${JSON.stringify(body)}`);
    return null;
  }
  return tickets as ExpoTicket[];
};

/** Logs one failed ticket or receipt with the fix for the common causes. */
export const logPushError = (
  logger: Logger,
  context: string,
  stage: 'ticket' | 'receipt',
  token: string | undefined,
  err: ExpoTicket,
): void => {
  const code = err.details?.error;
  const hint =
    code === 'InvalidCredentials'
      ? ' Upload an FCM V1 service-account key for com.regentmoney in the Expo project credentials.'
      : code === 'MismatchSenderId'
        ? ' The FCM key in Expo is from a different Firebase project than google-services.json.'
        : code === 'DeviceNotRegistered'
          ? ' The app was uninstalled or the token is stale.'
          : '';
  logger.error(
    `[${context}] Expo push ${stage} error for ${maskPushToken(token)}: ${err.message} (${JSON.stringify(err.details ?? {})}).${hint}`,
  );
};

/**
 * Some minutes from now, asks Expo for the receipts of the accepted tickets and logs
 * every one that failed. Runs in the background; nothing waits for it. A server
 * restart in between only loses the log lines, never a notification.
 */
export const scheduleReceiptCheck = (
  tickets: Array<{ id: string; token: string }>,
  logger: Logger,
  context: string,
  onDeadToken?: (token: string) => Promise<unknown>,
  delayMs = RECEIPT_DELAY_MS,
): void => {
  if (tickets.length === 0) return;
  const timer = setTimeout(() => {
    checkReceipts(tickets, logger, context, onDeadToken).catch((err) =>
      logger.warn(`[${context}] Expo receipt check failed: ${err?.message}`),
    );
  }, delayMs);
  // Don't keep the process (or a test run) alive just for this
  timer.unref?.();
};

export const checkReceipts = async (
  tickets: Array<{ id: string; token: string }>,
  logger: Logger,
  context: string,
  onDeadToken?: (token: string) => Promise<unknown>,
): Promise<{ ok: number; failed: number }> => {
  const tokenById = new Map(tickets.map((t) => [t.id, t.token]));
  const ids = [...tokenById.keys()];
  let ok = 0;
  let failed = 0;

  for (let i = 0; i < ids.length; i += RECEIPT_BATCH) {
    const chunk = ids.slice(i, i + RECEIPT_BATCH);
    const response = await fetch(RECEIPTS_URL, {
      method: 'POST',
      headers: expoHeaders(),
      body: JSON.stringify({ ids: chunk }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      logger.error(`[${context}] Expo receipts HTTP ${response.status}: ${text}`);
      continue;
    }
    const body: any = await response.json().catch(() => null);
    const receipts: Record<string, ExpoTicket> = body?.data ?? {};
    for (const [id, receipt] of Object.entries(receipts)) {
      const token = tokenById.get(id);
      if (receipt.status === 'ok') {
        ok++;
        continue;
      }
      failed++;
      logPushError(logger, context, 'receipt', token, receipt);
      if (receipt.details?.error === 'DeviceNotRegistered' && token && onDeadToken) {
        await onDeadToken(token).catch(() => {});
      }
    }
  }

  logger.log(`[${context}] Expo receipts: ${ok} delivered to FCM, ${failed} failed, ${ids.length - ok - failed} not ready.`);
  return { ok, failed };
};

export { SEND_URL as EXPO_PUSH_SEND_URL };
