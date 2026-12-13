import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PF_KINDS, type PfKind } from './pf.util';

/** Creates the PF account, or changes its details. Opening amounts are read only on create. */
export class SavePfAccountDto {
  /** Last 4 digits of the PF number (UAN). Never the whole number. */
  @IsOptional()
  @Matches(/^\d{4}$/)
  uanLast4?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  employer?: string;

  @IsOptional()
  @IsInt()
  @Min(14)
  @Max(80)
  age?: number;

  /** Balances from the passbook today: your share, company share, pension. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1e9, { message: 'That amount looks too big.' })
  openingYou?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1e9, { message: 'That amount looks too big.' })
  openingCompany?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1e9, { message: 'That amount looks too big.' })
  openingPension?: number;
}

/** One PF entry added or changed by hand. */
export class SavePfEntryDto {
  /** Set to change an entry; left out to add one. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string;

  @IsIn(PF_KINDS as unknown as string[])
  kind: PfKind;

  /** `YYYY-MM` (or EPFO's `YYYYMM`): the month the money is for. Needed for contributions. */
  @IsOptional()
  @Matches(/^\d{4}-?\d{2}$/)
  dueMonth?: string;

  /** When the money was added (ms). Defaults to now. */
  @IsOptional()
  @IsNumber()
  postedAt?: number;

  @IsOptional() @IsNumber() @Min(0, { message: 'Amounts can’t be below zero.' }) @Max(1e9, { message: 'That amount looks too big.' }) you?: number;
  @IsOptional() @IsNumber() @Min(0, { message: 'Amounts can’t be below zero.' }) @Max(1e9, { message: 'That amount looks too big.' }) company?: number;
  @IsOptional() @IsNumber() @Min(0, { message: 'Amounts can’t be below zero.' }) @Max(1e9, { message: 'That amount looks too big.' }) pension?: number;
  @IsOptional() @IsNumber() @Min(0, { message: 'Amounts can’t be below zero.' }) @Max(1e9, { message: 'That amount looks too big.' }) amount?: number;
  @IsOptional() @IsNumber() @Min(0, { message: 'Amounts can’t be below zero.' }) @Max(1e9, { message: 'That amount looks too big.' }) salary?: number;
}

/** One EPFO credit read on the phone: never the SMS text. */
export class PfSmsItemDto {
  @IsString()
  @MaxLength(120)
  smsId: string;

  @IsNumber()
  postedAt: number;

  @Matches(/^\d{4}-?\d{2}$/)
  dueMonth: string;

  @IsNumber()
  @Min(0)
  @Max(1e7, { message: 'That amount looks too big.' })
  contribution: number;
}

export class PfBalanceDto {
  @IsNumber()
  @Min(0)
  @Max(1e9, { message: 'That amount looks too big.' })
  amount: number;

  @IsNumber()
  @Min(0)
  postedAt: number;
}

export class PfIngestDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PfSmsItemDto)
  items: PfSmsItemDto[];

  /** The newest balance EPFO reported by SMS, if any. */
  @IsOptional()
  @ValidateNested()
  @Type(() => PfBalanceDto)
  balance?: PfBalanceDto;

  /** EPFO messages that looked like a credit or balance but couldn't be read: a count, never text. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  unmatched?: number;
}
