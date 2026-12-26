import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import {
  OperationsAccess,
  OperationPermission,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { SaleReceiptService } from './sale-receipt.service';

type Input = Record<string, unknown> | undefined;

@Controller('ops/payments')
@OperationsAccess()
export class SaleReceiptController {
  constructor(private readonly receipts: SaleReceiptService) {}

  @Get('receipt-settings')
  @OperationPermission('payments.read')
  settings(@Req() request: StaffAuthenticatedRequest) {
    return this.receipts.getSettings(request.staff);
  }

  @Put('receipt-settings')
  @OperationPermission('payments.read')
  saveSettings(
    @Req() request: StaffAuthenticatedRequest,
    @Body() input: Input,
  ) {
    return this.receipts.saveSettings(request.staff, input);
  }

  @Get('sales/:orderId/receipt')
  @OperationPermission('payments.read')
  get(
    @Req() request: StaffAuthenticatedRequest,
    @Param('orderId') orderId: string,
  ) {
    return this.receipts.get(request.staff, orderId);
  }

  @Post('sales/:orderId/receipt')
  @OperationPermission('payments.read')
  issue(
    @Req() request: StaffAuthenticatedRequest,
    @Param('orderId') orderId: string,
    @Body() input: Input,
  ) {
    return this.receipts.issue(request.staff, orderId, input);
  }
}
