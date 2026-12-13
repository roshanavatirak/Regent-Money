import { Body, Controller, DefaultValuePipe, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AdminGuard } from '../../admin/admin.guard';
import { SyncService } from '../sync.service';
import { SyncVersionInterceptor } from '../sync-version.interceptor';
import { EmailIngestDto } from '../dto/email-ingest.dto';
import { emailSendersManifest } from './email-senders';
import { AssignEmailAccountDto, ConnectMailboxDto, UpdateMailboxDto } from './mailbox.dto';
import { MailboxService } from './mailbox.service';

/** Email reading (docs/plans/email-reading.md): sender list, connected mailboxes, ingest. */
@Controller('mail')
@UseGuards(JwtAuthGuard)
export class MailboxController {
  constructor(
    private readonly mailboxes: MailboxService,
    private readonly syncService: SyncService,
  ) {}

  /** Banks whose alert emails the phone may read (see email-senders.ts). */
  @Get('senders')
  getSenders() {
    return emailSendersManifest();
  }

  /** Whether Settings → Bank emails shows, and which mailboxes can be connected. */
  @Get('availability')
  availability(@Req() req: any) {
    return this.mailboxes.availability(req.user.id, req.user.role);
  }

  @Get('connections')
  list(@Req() req: any) {
    return this.mailboxes.list(req.user.id);
  }

  @Post('connections')
  connect(@Req() req: any, @Body() body: ConnectMailboxDto) {
    return this.mailboxes.connect(req.user.id, body, req.user.role);
  }

  @Patch('connections/:id')
  update(@Req() req: any, @Param('id') id: string, @Body() body: UpdateMailboxDto) {
    return this.mailboxes.update(req.user.id, id, body);
  }

  @Delete('connections/:id')
  disconnect(@Req() req: any, @Param('id') id: string) {
    return this.mailboxes.disconnect(req.user.id, id);
  }

  /** "Which account?": puts a row an email saved without an account on the chosen one. */
  @Post('assign-account')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SyncVersionInterceptor)
  assignAccount(@Req() req: any, @Body() body: AssignEmailAccountDto) {
    return this.syncService.assignEmailRowAccount(req.user.id, body);
  }

  /** Fields the phone parsed from bank alert emails; never the email text. */
  @Post('ingest')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SyncVersionInterceptor)
  ingest(@Req() req: any, @Body() body: EmailIngestDto) {
    return this.syncService.ingestEmailItems(req.user.id, body);
  }
}

/** Launch numbers for email reading, admins only. */
@Controller('admin/email-reading')
@UseGuards(JwtAuthGuard, AdminGuard)
export class MailboxAdminController {
  constructor(private readonly mailboxes: MailboxService) {}

  @Get('stats')
  stats(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.mailboxes.stats(Math.min(Math.max(days, 1), 365));
  }
}
