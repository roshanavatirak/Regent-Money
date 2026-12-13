import { createHash } from 'crypto';
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PfIngestDto, SavePfAccountDto, SavePfEntryDto } from './pf.dto';
import { PfService } from './pf.service';
import { parsePassbookLines, readPdfLines } from './pf-passbook.parser';
import { parseSalarySlip } from './pf-salary-slip.parser';
import { pfRules } from './pf-rules';

const MAX_PASSBOOK_BYTES = 5 * 1024 * 1024;
const MAX_SLIP_BYTES = 10 * 1024 * 1024;

/** The PF account (docs/plans/pf-account.md). Every reply is the whole account, so the phone just replaces it. */
@Controller('pf')
@UseGuards(JwtAuthGuard)
export class PfController {
  constructor(private readonly pf: PfService) {}

  /** Rates, ceilings and EPFO's SMS details in force (no user data). */
  @Get('rules')
  rules() {
    return pfRules();
  }

  @Get('account')
  get(@Req() req: any) {
    return this.pf.get(req.user.id);
  }

  @Post('account')
  @HttpCode(HttpStatus.OK)
  save(@Req() req: any, @Body() body: SavePfAccountDto) {
    return this.pf.saveAccount(req.user.id, body);
  }

  @Delete('account')
  remove(@Req() req: any) {
    return this.pf.deleteAccount(req.user.id);
  }

  @Post('entries')
  @HttpCode(HttpStatus.OK)
  saveEntry(@Req() req: any, @Body() body: SavePfEntryDto) {
    return this.pf.saveEntry(req.user.id, body);
  }

  /** Months read from EPFO SMS on the phone. */
  @Post('ingest')
  @HttpCode(HttpStatus.OK)
  ingest(@Req() req: any, @Body() body: PfIngestDto) {
    if (body.unmatched) this.pf.noteUnreadable(req.user.id, body.unmatched);
    return this.pf.ingestSms(req.user.id, body.items, body.balance ?? null);
  }

  /** Sets the savings to the balance EPFO last reported. */
  @Post('match-epfo')
  @HttpCode(HttpStatus.OK)
  matchEpfo(@Req() req: any) {
    return this.pf.matchEpfo(req.user.id);
  }

  /**
   * EPFO passbook PDF: read in memory and dropped. `mode` = preview (default) or import.
   * The password, when the PDF has one, opens it once and is never kept.
   */
  @Post('passbook')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PASSBOOK_BYTES, files: 1 } }))
  async passbook(@Req() req: any, @UploadedFile() file?: any, @Body('password') password?: string, @Body('mode') mode?: string) {
    if (!file?.buffer) throw new BadRequestException('Pick your passbook PDF.');
    const isPdf = file.mimetype === 'application/pdf' || file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!isPdf) throw new BadRequestException('Pick the passbook PDF from EPFO.');
    const lines = await readPdfLines(file.buffer, password || undefined);
    const fileKey = createHash('sha256').update(file.buffer).digest('hex');
    const read = await this.pf.readPassbook(req.user.id, lines, parsePassbookLines(lines), fileKey);
    return this.pf.importPassbook(req.user.id, read, mode === 'import');
  }

  /**
   * Salary slip PDF: the month, PF salary (Basic + DA) and PF amounts, to fill one month on the
   * phone. Nothing is saved; the file and password are dropped after the request.
   */
  @Post('salary-slip')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SLIP_BYTES, files: 1 } }))
  async salarySlip(@Req() req: any, @UploadedFile() file?: any, @Body('password') password?: string) {
    if (!file?.buffer) throw new BadRequestException('Pick your salary slip.');
    const isPdf = file.mimetype === 'application/pdf' || file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (isPdf) {
      const lines = await readPdfLines(file.buffer, password || undefined);
      return this.pf.readSalarySlip(req.user.id, { lines, byRules: parseSalarySlip(lines) });
    }
    if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(String(file.mimetype || ''))) {
      throw new BadRequestException('Pick the salary slip as a PDF or a photo.');
    }
    return this.pf.readSalarySlip(req.user.id, { imageBase64: file.buffer.toString('base64'), mimeType: file.mimetype });
  }

  @Delete('entries/:id')
  deleteEntry(@Req() req: any, @Param('id') id: string) {
    return this.pf.deleteEntry(req.user.id, id);
  }
}
