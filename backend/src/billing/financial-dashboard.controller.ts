import {
  Controller,
  Get,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { FinancialDashboardService } from './financial-dashboard.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

@Controller('financial-dashboard')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class FinancialDashboardController {
  constructor(private readonly dashboard: FinancialDashboardService) {}

  @Get('collections')
  @RequirePermissions('reports:read')
  async getCollections(
    @Query('period') period: string = 'today',
    @Query('customStart') customStart?: string,
    @Query('customEnd') customEnd?: string,
  ): Promise<any> {
    return this.dashboard.getCollectionsSummary(period, customStart, customEnd);
  }

  @Get('transaction/:type/:id')
  @RequirePermissions('reports:read')
  async getTransaction(
    @Query('type') type: 'receipt' | 'refund',
    @Query('id') id: string,
  ): Promise<any> {
    return this.dashboard.getTransactionDetails(id, type);
  }

  @Get('export/csv')
  @RequirePermissions('reports:read')
  async exportCsv(
    @Query('period') period: string = 'today',
    @Query('customStart') customStart?: string,
    @Query('customEnd') customEnd?: string,
    @Res() res?: Response,
  ): Promise<any> {
    const csv = await this.dashboard.exportToCsv(period, customStart, customEnd);
    const filename = `collections_${period}_${new Date().toISOString().slice(0, 10)}.csv`;
    if (res) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    }
    return csv;
  }
}

registerOpenApiRoute({ method: 'get', path: '/financial-dashboard/collections', summary: 'Get collections summary (Super Admin)', tags: ['Financial Dashboard'] });
registerOpenApiRoute({ method: 'get', path: '/financial-dashboard/transaction/:type/:id', summary: 'Get transaction details', tags: ['Financial Dashboard'] });
registerOpenApiRoute({ method: 'get', path: '/financial-dashboard/export/csv', summary: 'Export collections to CSV', tags: ['Financial Dashboard'] });