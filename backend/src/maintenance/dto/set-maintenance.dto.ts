import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class SetMaintenanceDto {
  @IsBoolean()
  on: boolean;

  /** Shown to users; the default text is used when empty. */
  @IsOptional()
  @IsString()
  @MaxLength(160)
  message?: string;

  /** ISO time it should end, or empty for none. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  until?: string;

  /** Also send a push notification to everyone (only when turning it on). */
  @IsOptional()
  @IsBoolean()
  notify?: boolean;
}
