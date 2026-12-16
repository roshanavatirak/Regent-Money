import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNumber,
  IsBoolean,
  IsIn,
  Matches,
  MaxLength,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SMS_KINDS } from '../sms-parser.util';

export class OcrSyncTransactionDto {
  @IsNumber()
  amount: number;

  @IsIn(['debit', 'credit'])
  type: 'debit' | 'credit';

  @IsString()
  date: string; // YYYY-MM-DD

  @IsOptional()
  @IsString()
  time?: string | null; // HH:mm or HH:mm:ss

  @IsString()
  merchant: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsNumber()
  balanceAfter?: number | null;

  @IsOptional()
  @IsNumber()
  timestamp?: number;

  @IsOptional()
  @IsString()
  referenceId?: string;

  @IsOptional()
  @IsString()
  smsId?: string;

  /** Balance stated in the SMS. Sent by the inbox scan; the batch-level updatedBalance is what's applied. */
  @IsOptional()
  @IsNumber()
  availableBalance?: number;

  /** Hash of the SMS text alone, stable across parser changes; used to recognise a re-scanned SMS. */
  @IsOptional()
  @Matches(/^sms_\d{1,12}$/)
  contentId?: string;

  /** Inbox scan: what the SMS is about (SmsKind). */
  @IsOptional()
  @IsIn(SMS_KINDS)
  kind?: string;

  /** Inbox scan: 0–1, how sure the parser is. A credit below 0.70 is held for the user to confirm. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  /** Hash of the SMS wording without amounts, names or numbers (smsTemplateKey). */
  @IsOptional()
  @Matches(/^tpl_[0-9a-f]{8}$/)
  templateKey?: string;

  /** Inbox scan: who it was with ("vpa:rohit.c@okaxis" or "acct:4821"). Stored encrypted. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  // Checked (and dropped if malformed) in SyncService, so an odd value never loses the transaction
  counterpartyKey?: string;

  /** Global scan: links this row with the other side of a self transfer (set by the server). */
  @IsOptional()
  @Matches(/^xfer_[A-Za-z0-9_]{6,60}$/)
  transferGroupId?: string;

  /** The user saw it marked as already added and ticked it anyway: no duplicate check. */
  @IsOptional()
  @IsBoolean()
  addAnyway?: boolean;
}

export class OcrSyncDto {
  @IsOptional()
  @IsString()
  bankProfileId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OcrSyncTransactionDto)
  transactions: OcrSyncTransactionDto[];

  @IsOptional()
  @IsNumber()
  updatedBalance?: number | null;

  @IsOptional()
  @IsBoolean()
  applyBalanceChange?: boolean;
}
