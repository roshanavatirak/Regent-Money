import { Throttle } from '@nestjs/throttler';
import { Controller, Get, Post, Patch, Put, Body, Req, Res, UseGuards, HttpCode, HttpStatus, Delete, Param, Query, UseInterceptors, UploadedFile, UploadedFiles, BadRequestException, Optional } from '@nestjs/common';
import { DataHealthService } from '../health/data-health.service';
import type { Response } from 'express';
import { SyncVersionInterceptor } from './sync-version.interceptor';
import { AllowIngestToken } from '../auth/allow-ingest-token.decorator';
import { SyncService } from './sync.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OcrSyncDto } from './dto/ocr-sync.dto';
import { ManualTransactionDto } from './dto/manual-transaction.dto';
import { ConfirmDuplicateDto } from './dto/confirm-duplicate.dto';
import { OutboxBatchDto } from './dto/outbox-batch.dto';
import { DirectSmsDto } from './dto/direct-sms.dto';
import { DirectNotificationDto } from './dto/direct-notification.dto';
import { ScanPayDto } from './dto/scan-pay.dto';
import { notificationSourcesManifest } from './notification-sources';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { GlobalScanService, GlobalScanKind, MAX_GLOBAL_FILES } from './global-scan/global-scan.service';
import { GlobalSyncDto } from './dto/global-scan.dto';
import { AiStatusService } from '../ai/ai-status.service';

/**
 * Even when nothing changed, a phone gets the full data at least once in this window,
 * so a missed version bump can never leave it stale for long.
 */
export const SYNC_ETAG_WINDOW_MS = 15 * 60 * 1000;

/** Uploaded files are held in memory, so they are capped (same limits the app enforces). */
export const MAX_SCREENSHOT_BYTES = 15 * 1024 * 1024;
export const MAX_STATEMENT_BYTES = 25 * 1024 * 1024;

@Controller('sync')
@UseGuards(JwtAuthGuard)
@UseInterceptors(SyncVersionInterceptor)
export class SyncController {
  constructor(
    private readonly syncService: SyncService,
    private readonly globalScanService: GlobalScanService,
    @Optional() private readonly dataHealth?: DataHealthService,
    @Optional() private readonly aiStatus?: AiStatusService,
  ) {}

  /**
   * Full sync, with "nothing changed" replies. The ETag is the user's sync version (bumped on
   * every write) plus a 15-minute window. If the phone already has that version, reply 304 with
   * no body and skip the database entirely. When something did change, a phone that sends
   * ?since=<cursor> receives only the changed rows (see SyncService.syncForClient).
   */
  @Get()
  async getSyncData(@Req() req: any, @Res({ passthrough: true }) res: Response, @Query('since') since?: string) {
    const userId = req.user.id;
    const version = await this.syncService.getSyncVersion(userId);
    const etag = version ? `"${version}-${Math.floor(Date.now() / SYNC_ETAG_WINDOW_MS)}"` : null;

    res.setHeader('Cache-Control', 'private, no-cache');
    if (etag && req.headers['if-none-match'] === etag) {
      res.setHeader('ETag', etag);
      res.status(HttpStatus.NOT_MODIFIED);
      return;
    }

    // With ?since=<cursor> the phone gets only what changed; without it, everything
    const data: any = await this.syncService.syncForClient(userId, since);
    const degraded =
      (data?.unreadableTransactionIds?.length ?? 0) > 0 || (data?.unreadableIncomeIds?.length ?? 0) > 0;
    if (degraded) {
      // Some rows couldn't be read: no ETag and no cursor, so the next sync asks for everything
      // again instead of "nothing changed" or "only what changed since"
      delete data.cursor;
    } else if (etag) {
      res.setHeader('ETag', etag);
    }
    return data;
  }

  /**
   * A phone reports that it refused a sync reply (manifest mismatch or guard rail), so the
   * problem raises an alert instead of staying on one phone. Kind and a short reason only.
   */
  @Post('health-report')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reportSyncHealth(@Req() req: any, @Body() body: { kind?: string; reason?: string; appVersion?: string }) {
    const kind = typeof body?.kind === 'string' ? body.kind.slice(0, 40) : 'unknown';
    const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 300) : '';
    const version = typeof body?.appVersion === 'string' ? body.appVersion.slice(0, 20) : '?';
    this.dataHealth?.record('phone_rejected_sync', `${kind} (app ${version}): ${reason}`, req.user.id);
  }

  @Post('bank-profile')
  @HttpCode(HttpStatus.CREATED)
  async createBankProfile(
    @Req() req: any,
    @Body() body: {
      id: string;
      bankName: string;
      accountNumberSuffix: string;
      currentBalance: number;
      accountType?: string;
      smsSenderId?: string;
      upiId?: string;
      customKeywords?: string;
      smsConsent?: boolean;
      creditLimit?: number | null;
      billDueDay?: number | null;
      cardName?: string | null;
    },
  ) {
    const userId = req.user.id;
    return this.syncService.createBankProfile(userId, body);
  }

  @Post('bank-profile/:id/debit-cards')
  @HttpCode(HttpStatus.OK)
  async setDebitCards(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { cardSuffixes: string[] },
  ) {
    const userId = req.user.id;
    return this.syncService.setDebitCards(userId, id, Array.isArray(body?.cardSuffixes) ? body.cardSuffixes : []);
  }

  @Delete('bank-profile/:id')
  @HttpCode(HttpStatus.OK)
  async deleteBankProfile(
    @Req() req: any,
    @Param('id') id: string,
  ) {
    const userId = req.user.id;
    return this.syncService.deleteBankProfile(userId, id);
  }

  @Get('net-worth-snapshots')
  async getNetWorthSnapshots(@Req() req: any) {
    const userId = req.user.id;
    return this.syncService.getNetWorthSnapshots(userId);
  }

  @Get('income-records')
  async getIncomeRecords(@Req() req: any) {
    const userId = req.user.id;
    return this.syncService.getIncomeRecords(userId);
  }

  @Patch('transaction/:id/category')
  async updateCategory(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { category: string; merchant?: string; updateMerchantRule?: boolean },
  ) {
    const userId = req.user.id;
    return this.syncService.updateTransactionCategory(
      userId,
      id,
      body.category,
      body.merchant,
      body.updateMerchantRule,
    );
  }

  @Post('merchant-tag-rule')
  @HttpCode(HttpStatus.OK)
  async saveMerchantTagRule(
    @Req() req: any,
    @Body() body: { merchant: string; tag: string },
  ) {
    const userId = req.user.id;
    return this.syncService.saveMerchantTagRule(userId, body.merchant, body.tag);
  }

  @Delete('merchant-tag-rule')
  @HttpCode(HttpStatus.OK)
  async deleteMerchantTagRule(
    @Req() req: any,
    @Query('merchant') merchant: string,
  ) {
    const userId = req.user.id;
    return this.syncService.deleteMerchantTagRule(userId, merchant);
  }

  @Get('merchant-tag-rules')
  @HttpCode(HttpStatus.OK)
  async getMerchantTagRules(@Req() req: any) {
    const userId = req.user.id;
    return this.syncService.getUserMerchantTagRules(userId);
  }

  /** Saved answers for bank SMS templates ("not money in" / "money in"). */
  @Get('sms-template-rules')
  @HttpCode(HttpStatus.OK)
  async getSmsTemplateRules(@Req() req: any) {
    return this.syncService.getSmsTemplateRules(req.user.id);
  }

  @Delete('sms-template-rule/:key')
  @HttpCode(HttpStatus.OK)
  async deleteSmsTemplateRule(@Req() req: any, @Param('key') key: string) {
    return this.syncService.deleteSmsTemplateRule(req.user.id, key);
  }

  /** The user's own tags ("Your tags" in the tag sheet), shared by all their devices. */
  @Get('custom-tags')
  @HttpCode(HttpStatus.OK)
  async getCustomTags(@Req() req: any) {
    return this.syncService.getCustomTags(req.user.id);
  }

  /** Names the user gave payees on the voice review screen, shared by all their devices. */
  @Get('merchant-aliases')
  @HttpCode(HttpStatus.OK)
  async getMerchantAliases(@Req() req: any) {
    return this.syncService.getMerchantAliases(req.user.id);
  }

  /** Saves aliases: { aliases: [{ spoken, name }] }, at most 200 per request. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('merchant-aliases')
  @HttpCode(HttpStatus.OK)
  async saveMerchantAliases(@Req() req: any, @Body() body: unknown) {
    return this.syncService.saveMerchantAliases(req.user.id, body);
  }

  /** Adds one tag ({ name }) or several ({ names: [...] }); returns the full list. */
  @Post('custom-tags')
  @HttpCode(HttpStatus.OK)
  async addCustomTags(@Req() req: any, @Body() body: { name?: string; names?: string[] }) {
    return this.syncService.addCustomTags(req.user.id, body?.names ?? body?.name);
  }

  @Post('ocr-sync')
  @HttpCode(HttpStatus.OK)
  async syncOcrTransactions(
    @Req() req: any,
    @Body() body: OcrSyncDto,
    @Query('from') from?: string,
  ) {
    const userId = req.user.id;
    return this.syncService.syncOcrTransactions(userId, body, from);
  }

  /** Inbox re-scan of bank SMS: identical SMS are no-ops, only distinct look-alikes are reviewed. */
  @Post('sms-catchup')
  @HttpCode(HttpStatus.OK)
  async syncSmsCatchup(
    @Req() req: any,
    @Body() body: OcrSyncDto,
  ) {
    const userId = req.user.id;
    return this.syncService.syncSmsCatchup(userId, body);
  }

  // The Android background worker posts here with its SMS-only token while the app is closed
  @Post('direct-sms')
  @AllowIngestToken()
  @HttpCode(HttpStatus.OK)
  async ingestDirectSms(
    @Req() req: any,
    @Body() body: DirectSmsDto,
  ) {
    const userId = req.user.id;
    return this.syncService.ingestDirectSms(userId, body);
  }

  // The Android notification listener posts here (same background token) when a payment app
  // announces a payment; only the extracted fields arrive, never the notification text
  /** Apps whose payment notifications the phone may read (see notification-sources.ts). */
  @Get('notification-sources')
  getNotificationSources() {
    return notificationSourcesManifest();
  }

  @Post('direct-notification')
  @AllowIngestToken()
  @HttpCode(HttpStatus.OK)
  async ingestDirectNotification(
    @Req() req: any,
    @Body() body: DirectNotificationDto,
  ) {
    const userId = req.user.id;
    return this.syncService.ingestDirectNotification(userId, body);
  }

  /** Scan & pay: a payment the UPI app reported as successful (scan-pay.util.ts). */
  @Post('scan-pay')
  @HttpCode(HttpStatus.OK)
  async recordScanPay(@Req() req: any, @Body() body: ScanPayDto) {
    return this.syncService.recordScanPay(req.user.id, body);
  }

  @Post('confirm-duplicate')
  @HttpCode(HttpStatus.OK)
  async confirmDuplicate(
    @Req() req: any,
    @Body() body: ConfirmDuplicateDto,
  ) {
    const userId = req.user.id;
    return this.syncService.confirmDuplicateTransaction(userId, body);
  }

  @Post('outbox')
  @HttpCode(HttpStatus.OK)
  async outbox(@Req() req: any, @Body() body: OutboxBatchDto) {
    return this.syncService.applyOutbox(req.user.id, body?.ops || []);
  }

  @Post('manual-transaction')
  @HttpCode(HttpStatus.CREATED)
  async addManualTransaction(
    @Req() req: any,
    @Body() body: ManualTransactionDto,
    @Query('from') from?: string,
  ) {
    const userId = req.user.id;
    return this.syncService.addManualTransaction(userId, body, from);
  }

  @Patch('transaction-entry')
  @HttpCode(HttpStatus.OK)
  async updateTransactionEntry(
    @Req() req: any,
    @Body() body: {
      id: string;
      type: 'credit' | 'debit';
      amount: number;
      category: string;
      note?: string;
      timestamp?: number;
      bankProfileId?: string | null;
      updateMerchantRule?: boolean;
    },
  ) {
    const userId = req.user.id;
    return this.syncService.updateTransactionEntry(userId, body);
  }

  @Delete('transaction-entry/:id')
  @HttpCode(HttpStatus.OK)
  async deleteTransactionEntry(
    @Req() req: any,
    @Param('id') id: string,
    @Query('type') type: 'credit' | 'debit',
    @Query('keepBalance') keepBalance?: string,
  ) {
    const userId = req.user.id;
    return this.syncService.deleteTransactionEntry(userId, id, type, keepBalance === '1' || keepBalance === 'true');
  }

  /** Self transfer: delete both sides or one, or choose the other account (see SyncService.changeTransfer). */
  @Patch('transfer')
  @HttpCode(HttpStatus.OK)
  async changeTransfer(
    @Req() req: any,
    @Body() body: { id: string; type: 'credit' | 'debit'; action: 'delete' | 'set_account'; scope?: 'both' | 'this'; accountId?: string },
  ) {
    return this.syncService.changeTransfer(req.user.id, body);
  }

  @Post('upload-screenshot')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SCREENSHOT_BYTES, files: 1 } }))
  @HttpCode(HttpStatus.OK)
  async uploadScreenshot(
    @Req() req: any,
    @Body('bankProfileId') bankProfileId: string,
    @UploadedFile() file?: any,
  ) {
    const userId = req.user.id;
    if (!file) {
      throw new BadRequestException('Screenshot image file is required.');
    }
    this.aiStatus?.assertAvailable('scan');
    await this.syncService.assertScanQuota(userId);
    const result = await this.syncService.processScreenshotUpload(userId, bankProfileId, file.buffer, file.mimetype);
    void this.aiStatus?.recordUse('scan');
    return result;
  }

  @Post('upload-statement')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_STATEMENT_BYTES, files: 1 } }))
  @HttpCode(HttpStatus.OK)
  async uploadStatement(
    @Req() req: any,
    @Body('bankProfileId') bankProfileId: string,
    @Body('password') password?: string,
    @UploadedFile() file?: any,
  ) {
    const userId = req.user.id;
    if (!file) {
      throw new BadRequestException('Statement file is required.');
    }
    this.aiStatus?.assertAvailable('statement');
    await this.syncService.assertScanQuota(userId);
    const result = await this.syncService.syncStatementFile(userId, bankProfileId, file.buffer, file.mimetype, password);
    void this.aiStatus?.recordUse('statement');
    return result;
  }

  /**
   * Global scan: up to 5 screenshots, a statement or a diary photo, no account chosen first.
   * Field `files` (multipart), `kind` = screenshot | statement | diary, optional `password`
   * (locked PDF) and `bankProfileId` ("all from one account"). Nothing is saved: the reply
   * says, per row, which account it belongs to, whether it's already saved, and whether it's
   * one side of a self transfer. Each file counts as one scan against the daily limit.
   */
  @Post('upload-global')
  @UseInterceptors(FilesInterceptor('files', MAX_GLOBAL_FILES, { limits: { fileSize: MAX_STATEMENT_BYTES, files: MAX_GLOBAL_FILES } }))
  @HttpCode(HttpStatus.OK)
  async uploadGlobal(
    @Req() req: any,
    @Body('kind') kind?: string,
    @Body('password') password?: string,
    @Body('bankProfileId') bankProfileId?: string,
    @UploadedFiles() files?: any[],
  ) {
    const userId = req.user.id;
    if (!files?.length) throw new BadRequestException('Add at least one screenshot, statement or photo.');
    const scanKind: GlobalScanKind = kind === 'statement' || kind === 'diary' ? kind : 'screenshot';
    this.aiStatus?.assertAvailable(scanKind === 'statement' ? 'statement' : 'scan');
    for (const f of files) {
      const isImage = String(f.mimetype || '').startsWith('image/');
      if (isImage && f.size > MAX_SCREENSHOT_BYTES) throw new BadRequestException('Each image must be under 15 MB.');
      if (!isImage && f.mimetype !== 'application/pdf') throw new BadRequestException('Only images and PDF statements can be scanned.');
    }
    for (let i = 0; i < files.length; i++) await this.syncService.assertScanQuota(userId);
    const result = await this.globalScanService.scan(
      userId,
      files.map((f) => ({ buffer: f.buffer, mimetype: f.mimetype })),
      { kind: scanKind, password, forcedAccountId: bankProfileId || null },
    );
    void this.aiStatus?.recordUse(scanKind === 'statement' ? 'statement' : 'scan');
    return result;
  }

  /** Saves a confirmed global scan: rows per account, self transfers, and "always use" rules. */
  @Post('ocr-sync-global')
  @HttpCode(HttpStatus.OK)
  async syncGlobal(@Req() req: any, @Body() body: GlobalSyncDto, @Query('from') from?: string) {
    return this.globalScanService.save(req.user.id, body, from);
  }

  @Patch('bank-profile/:id/consent')
  async toggleSmsConsent(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { smsConsent: boolean },
  ) {
    const userId = req.user.id;
    return this.syncService.updateSmsConsent(userId, id, body.smsConsent);
  }

  @Post('goal')
  @HttpCode(HttpStatus.CREATED)
  async createGoal(@Req() req: any, @Body() body: any) {
    const userId = req.user.id;
    return this.syncService.createGoal(userId, body);
  }

  @Patch('goal/:id')
  @HttpCode(HttpStatus.OK)
  async updateGoal(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const userId = req.user.id;
    return this.syncService.updateGoal(userId, id, body);
  }

  @Post('goal/:id/contribute')
  @HttpCode(HttpStatus.OK)
  async contributeToGoal(
    @Req() req: any,
    @Param('id') id: string,
    @Body('amount') amount: number,
    @Body('note') note?: string,
    @Body('bankId') bankId?: string | null,
  ) {
    const userId = req.user.id;
    return this.syncService.contributeToGoal(userId, id, amount, note, bankId);
  }

  @Post('goal/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  async withdrawFromGoal(
    @Req() req: any,
    @Param('id') id: string,
    @Body('amount') amount: number,
    @Body('note') note?: string,
    @Body('bankId') bankId?: string | null,
  ) {
    const userId = req.user.id;
    return this.syncService.withdrawFromGoal(userId, id, amount, note, bankId);
  }

  @Delete('goal/:id/entry/:entryId')
  @HttpCode(HttpStatus.OK)
  async deleteGoalEntry(
    @Req() req: any,
    @Param('id') goalId: string,
    @Param('entryId') entryId: string,
  ) {
    const userId = req.user.id;
    return this.syncService.deleteGoalEntry(userId, goalId, entryId);
  }

  /** Tag a payment into a goal, change it, or take it off (goalId null). */
  @Put('goal-link')
  @HttpCode(HttpStatus.OK)
  async linkPaymentToGoal(@Req() req: any, @Body() body: any) {
    const userId = req.user.id;
    return this.syncService.linkPaymentToGoal(userId, body);
  }

  @Get('goal/:id/history')
  @HttpCode(HttpStatus.OK)
  async getGoalHistory(@Req() req: any, @Param('id') goalId: string) {
    const userId = req.user.id;
    return this.syncService.getGoalHistory(userId, goalId);
  }

  @Delete('goal/:id')
  @HttpCode(HttpStatus.OK)
  async deleteGoal(@Req() req: any, @Param('id') id: string) {
    const userId = req.user.id;
    return this.syncService.deleteGoal(userId, id);
  }

  @Post('budget')
  @HttpCode(HttpStatus.CREATED)
  async createBudget(@Req() req: any, @Body() body: any) {
    const userId = req.user.id;
    return this.syncService.createBudget(userId, body);
  }

  @Patch('budget/:id')
  @HttpCode(HttpStatus.OK)
  async updateBudget(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const userId = req.user.id;
    return this.syncService.updateBudget(userId, id, body);
  }

  @Delete('budget/:id')
  @HttpCode(HttpStatus.OK)
  async deleteBudget(@Req() req: any, @Param('id') id: string) {
    const userId = req.user.id;
    return this.syncService.deleteBudget(userId, id);
  }

  @Post('budget/exclude-transaction')
  @HttpCode(HttpStatus.OK)
  async excludeTransactionFromBudget(
    @Req() req: any,
    @Body() body: { transactionId: string; budgetId?: string },
  ) {
    const userId = req.user.id;
    return this.syncService.excludeTransactionFromBudget(userId, body);
  }

  @Post('budget/restore-transaction')
  @HttpCode(HttpStatus.OK)
  async restoreTransactionToBudget(
    @Req() req: any,
    @Body() body: { transactionId: string },
  ) {
    const userId = req.user.id;
    return this.syncService.restoreTransactionToBudget(userId, body);
  }
}
