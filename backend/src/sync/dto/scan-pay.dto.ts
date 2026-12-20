import { IsString, IsNumber, IsOptional, IsPositive, Matches, MaxLength, Max } from 'class-validator';

/** A payment made through Scan & pay that the UPI app reported as successful. */
export class ScanPayDto {
  /** Made on the phone for this payment; sending it again changes nothing. */
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  clientId: string;

  @IsNumber()
  @IsPositive()
  @Max(10_000_000)
  amount: number;

  /** Who was paid, as the QR names them. */
  @IsString()
  @MaxLength(120)
  payee: string;

  /** The payee's UPI ID from the QR. */
  @IsString()
  @MaxLength(120)
  vpa: string;

  /** The tag the person picked; without one the server picks it from the payee's name. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_]+$/)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  /** The account the person said they paid from; the bank SMS can correct it. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankProfileId?: string;

  /** The UPI reference (ApprovalRefNo) the UPI app returned. The bank SMS carries the same one. */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  referenceId?: string;

  /** Android package of the UPI app that made the payment. */
  @IsString()
  @MaxLength(120)
  @Matches(/^[A-Za-z0-9_.]+$/)
  app: string;

  /** When the payment was made (ms). */
  @IsNumber()
  timestamp: number;
}
