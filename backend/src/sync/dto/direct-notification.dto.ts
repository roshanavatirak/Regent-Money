import {
  IsString,
  IsNumber,
  IsOptional,
  IsIn,
  IsPositive,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/** Transaction fields extracted on the phone from a payment-app notification. Never the text. */
export class ParsedNotificationDto {
  @IsNumber()
  @IsPositive()
  amount: number;

  @IsIn(['debit', 'credit'])
  type: 'debit' | 'credit';

  @IsString()
  @MaxLength(120)
  merchant: string;

  @IsString()
  @MaxLength(8)
  accountSuffix: string;

  @IsString()
  @MaxLength(60)
  bankName: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  referenceId?: string;

  /** "vpa:rohit.c@okaxis" or "acct:4821". Checked (and dropped if malformed) in SyncService. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  counterpartyKey?: string;
}

export class DirectNotificationDto {
  /** Android package of the app that posted the notification. Never a chat or SMS app. */
  @IsString()
  @MaxLength(120)
  @Matches(/^[A-Za-z0-9_.]+$/)
  source: string;

  /** The app's name, for a UPI app the phone found that isn't on the server's list. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  appName?: string;

  /** When the notification was posted (ms). */
  @IsNumber()
  timestamp: number;

  /** `notif_<hash>` from app + text + minute, computed on the phone. */
  @IsString()
  @Matches(/^notif_\d{1,12}$/)
  notifId: string;

  @ValidateNested()
  @Type(() => ParsedNotificationDto)
  parsed: ParsedNotificationDto;
}
