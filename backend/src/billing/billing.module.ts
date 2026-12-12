import { Module } from '@nestjs/common';
import { BillingService } from './billing.service';
import { BillingController } from './billing.controller';
import { FinancialDashboardService } from './financial-dashboard.service';
import { FinancialDashboardController } from './financial-dashboard.controller';

@Module({
  controllers: [BillingController, FinancialDashboardController],
  providers: [BillingService, FinancialDashboardService],
})
export class BillingModule {}
