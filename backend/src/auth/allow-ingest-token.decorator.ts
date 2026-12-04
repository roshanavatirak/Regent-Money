import { SetMetadata } from '@nestjs/common';

export const ALLOW_INGEST_TOKEN = 'auth:allowIngestToken';

/**
 * Marks a route that the Android background workers (bank SMS, payment-app notifications) may
 * call with their long-lived ingest-only token. Every other route refuses that token.
 */
export const AllowIngestToken = () => SetMetadata(ALLOW_INGEST_TOKEN, true);
