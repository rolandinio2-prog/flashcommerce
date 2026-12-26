import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  OperationsAccess,
  OperationPermission,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { CashSummaryService } from './cash-summary.service';
import { SalesReportService } from './sales-report.service';

@Controller('ops/payments')
@OperationsAccess()
export class CashSummaryController {
  constructor(
    private readonly summary: CashSummaryService,
    private readonly report: SalesReportService,
  ) {}

  @Get('sales')
  @OperationPermission('payments.read')
  getSales(
    @Req() request: StaffAuthenticatedRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.report.getSales(request.staff, query);
  }

  @Get('summary')
  @OperationPermission('payments.read')
  getSummary(
    @Req() request: StaffAuthenticatedRequest,
    @Query('date') date: unknown,
  ) {
    return this.summary.getSummary(request.staff, date);
  }
}
