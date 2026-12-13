import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SMS_KINDS } from '../sms-parser.util';

/** Fields the phone extracted from one bank alert email. Never the email text. */
export class EmailItemDto {
  /** `mail_<16 hex>` from the email's Message-ID (emailIdOf). */
  @Matches(/^mail_[0-9a-f]{16}$/)
  emailId: string;

  /** Domain of the From address; must be on the sender list. */
  @IsString()
  @MaxLength(120)
  senderDomain: string;

  /** The mailbox provider reported DKIM pass for that bank's domain. */
  @IsBoolean()
  dkimPass: boolean;

  @IsIn(['debit', 'credit'])
  type: 'debit' | 'credit';

  @IsNumber()
  @IsPositive()
  @Max(1e9)
  amount: number;

  @IsString()
  @MaxLength(120)
  merchant: string;

  /** When the payment happened (ms): from the email text, or when it arrived (timeApprox). */
  @IsNumber()
  timestamp: number;

  @IsBoolean()
  timeApprox: boolean;

  /** Last 3–4 digits only: never a full account or card number. */
  @IsOptional()
  @Matches(/^\d{3,4}$/)
  accountSuffix?: string;

  /** Bank reference: letters and digits only (the phone drops anything else). */
  @IsOptional()
  @Matches(/^[A-Za-z0-9]{6,32}$/)
  referenceId?: string;

  /** "vpa:rohit.c@okaxis" or "acct:4821". Checked (and dropped if malformed) in SyncService. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  counterpartyKey?: string;

  @IsOptional()
  @IsIn(SMS_KINDS)
  kind?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  @IsOptional()
  @Matches(/^tpl_[0-9a-f]{8}$/)
  templateKey?: string;

  /** Balance the email states after this payment. */
  @IsOptional()
  @IsNumber()
  availableBalance?: number;
}

export class EmailIngestDto {
  @IsString()
  @MaxLength(40)
  mailboxId: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => EmailItemDto)
  items: EmailItemDto[];
}
