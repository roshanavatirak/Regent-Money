import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/** One ordinary row of a global scan, with the account the user confirmed. */
export class GlobalSyncRowDto {
  @IsString()
  @MaxLength(120)
  bankProfileId: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsIn(['debit', 'credit'])
  type: 'debit' | 'credit';

  @IsString()
  date: string;

  @IsOptional()
  @IsString()
  time?: string | null;

  @IsOptional()
  @IsNumber()
  timestamp?: number;

  @IsString()
  @MaxLength(200)
  merchant: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  referenceId?: string;

  @IsOptional()
  @IsNumber()
  balanceAfter?: number | null;

  /** The user saw it marked as already added and ticked it anyway: no duplicate check. */
  @IsOptional()
  @IsBoolean()
  addAnyway?: boolean;
}

/**
 * One move between the user's own accounts. Each side is either linked to an entry that is
 * already saved (existingDebitId / existingCreditId) or added in its account.
 */
export class GlobalTransferDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fromBankProfileId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  toBankProfileId?: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsString()
  date: string;

  @IsOptional()
  @IsString()
  time?: string | null;

  @IsOptional()
  @IsNumber()
  timestamp?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  referenceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  existingDebitId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  existingCreditId?: string;

  /** The user saw it marked as already added and ticked it anyway: no duplicate check. */
  @IsOptional()
  @IsBoolean()
  addAnyway?: boolean;
}

/** "Always use this account for <merchant>". */
export class ScanAccountRuleDto {
  @IsString()
  @MaxLength(200)
  merchant: string;

  @IsString()
  @MaxLength(120)
  bankProfileId: string;
}

export class GlobalSyncDto {
  @IsOptional()
  @IsBoolean()
  applyBalanceChange?: boolean;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GlobalSyncRowDto)
  rows: GlobalSyncRowDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GlobalTransferDto)
  transfers?: GlobalTransferDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ScanAccountRuleDto)
  rememberRules?: ScanAccountRuleDto[];
}
