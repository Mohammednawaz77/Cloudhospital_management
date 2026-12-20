import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { FinancialService } from './financial.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

@Controller('finance')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class FinancialController {
  constructor(private readonly financialService: FinancialService) {}

  @Get('panels')
  @RequirePermissions('billing:read')
  async panels(@CurrentUser() user: AuthenticatedUser) {
    return this.financialService.allowedPanels(user).map((p) => ({
      panel: p,
      label:
        p === 'LAB'
          ? 'Laboratory'
          : p === 'PHARMACY'
            ? 'Pharmacy'
            : 'Reception',
    }));
  }

  @Get('summary')
  @RequirePermissions('billing:read')
  async summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('panel') panel?: string,
    @Query('paymentMethod') paymentMethod?: string,
  ) {
    return this.financialService.summary(user, from, to, panel, paymentMethod);
  }

  @Get('transactions')
  @RequirePermissions('billing:read')
  async transactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('panel') panel?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.financialService.transactions(user, {
      from,
      to,
      panel,
      paymentMethod,
      status,
      search,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('transactions/export')
  @RequirePermissions('billing:read')
  async exportTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('panel') panel?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const csv = await this.financialService.transactionsExport(user, {
      from,
      to,
      panel,
      paymentMethod,
      status,
      search,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="financial-transactions-${stamp}.csv"`);
    res.send(csv);
  }
}

registerOpenApiRoute({ method: 'get', path: '/finance/panels', summary: 'Panels the current user may view', tags: ['Finance'] });
registerOpenApiRoute({ method: 'get', path: '/finance/summary', summary: 'Financial summary for a date range and panel', tags: ['Finance'] });
registerOpenApiRoute({ method: 'get', path: '/finance/transactions', summary: 'Filtered/paginated transactions', tags: ['Finance'] });
registerOpenApiRoute({ method: 'get', path: '/finance/transactions/export', summary: 'Export filtered transactions as CSV', tags: ['Finance'] });