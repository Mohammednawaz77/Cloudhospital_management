import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ReportsService } from './reports.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

@Controller('reports')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get(':type')
  @RequirePermissions('reports:read')
  async getReport(
    @Param('type') type: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.generateReportData(type, from, to);
  }

  @Get(':type/export.csv')
  @RequirePermissions('reports:read')
  async exportCsv(
    @Param('type') type: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
  ) {
    const data = await this.reportsService.generateReportData(type, from, to);
    const csv = this.reportsService.toCsv(data.columns, data.rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${type}_report.csv"`);
    res.send(csv);
  }

  @Get(':type/export.pdf')
  @RequirePermissions('reports:read')
  async exportPdf(
    @Param('type') type: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.reportsService.exportPdf(type, from, to);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

registerOpenApiRoute({ method: 'get', path: '/reports/:type', summary: 'Report data by type (IST date range)', tags: ['Reports'] });
registerOpenApiRoute({ method: 'get', path: '/reports/:type/export.csv', summary: 'Report CSV export', tags: ['Reports'] });
registerOpenApiRoute({ method: 'get', path: '/reports/:type/export.pdf', summary: 'Report PDF export', tags: ['Reports'] });
