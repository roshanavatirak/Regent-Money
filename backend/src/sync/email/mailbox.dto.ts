import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export const MAILBOX_PROVIDERS = ['gmail', 'outlook', 'forward'] as const;
export type MailboxProvider = (typeof MAILBOX_PROVIDERS)[number];
export const HISTORY_DAYS = [0, 30, 90] as const;

export class ConnectMailboxDto {
  @IsIn(MAILBOX_PROVIDERS as unknown as string[])
  provider: MailboxProvider;

  /** The Gmail or Outlook address the phone signed in to. Not sent for `forward`. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  address?: string;

  /** The accounts this mailbox may create rows for. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  bankProfileIds: string[];

  @IsIn(HISTORY_DAYS as unknown as number[])
  historyDays: number;
}

export class UpdateMailboxDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  bankProfileIds?: string[];

  @IsOptional()
  @IsIn(['active', 'paused'])
  status?: 'active' | 'paused';

  /** Short reason the phone couldn't read the mailbox ("token_revoked"), or '' once it can again. */
  @IsOptional()
  @Matches(/^[a-z_]{0,40}$/)
  lastError?: string;
}

/** The user's answer to "Which account?" for one row an email saved without an account. */
export class AssignEmailAccountDto {
  @IsIn(['transactions', 'income'])
  ledger: 'transactions' | 'income';

  @IsString()
  @MaxLength(80)
  id: string;

  @IsString()
  @MaxLength(80)
  bankProfileId: string;

  /** The prompt's notification, marked resolved when `resolve` is true (its last row answered). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  notificationId?: string;

  @IsOptional()
  @IsBoolean()
  resolve?: boolean;
}
