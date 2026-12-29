import { CashClosingController } from './cash-closing.controller';
import { CashClosingService } from './cash-closing.service';
import { CashSummaryController } from './cash-summary.controller';
import { CashSummaryService } from './cash-summary.service';
import { SalesReportService } from './sales-report.service';
import { SaleReceiptController } from './sale-receipt.controller';
import { SaleReceiptService } from './sale-receipt.service';
import { OperationsModule } from '../core/operations/operations.module';
import { Module } from '@nestjs/common';

import { StaffModule } from '../core/staff/staff.module';
import { AdminDevQrPaymentController } from './admin-dev-qr-payment.controller';
import { AdminDevQrPaymentService } from './admin-dev-qr-payment.service';
import { BcpPaymentCallbackController } from './bcp-payment-callback.controller';
import { BcpQrProvider } from './bcp-qr.provider';
import { MockQrProvider } from './mock-qr.provider';
import {
  OpsPaymentsController,
  PaymentsController,
} from './payments.controller';
import { OpsAccessGuard } from '../delivery/ops-access.guard';
import { PaymentsService } from './payments.service';
import { BcpQrCallbackService } from './bcp-qr-callback.service';
import { CashPaymentService } from './cash-payment.service';
import { DriverCodCashService } from './driver-cod-cash.service';
import {
  PayoutVerificationController,
  SettlementsController,
} from './settlements/settlements.controller';
import { PayoutVerificationService } from './settlements/payout-verification.service';
import { SellerPlanController } from './plan/seller-plan.controller';
import { PlanPaymentRecoveryService } from './plan/plan-payment-recovery.service';
import { SellerPlanService } from './plan/seller-plan.service';
import { Mailer } from '../signup/mailer';

@Module({
  imports: [OperationsModule, StaffModule],
  controllers: [
    CashClosingController,
    CashSummaryController,
    SaleReceiptController,
    PaymentsController,
    OpsPaymentsController,
    BcpPaymentCallbackController,
    AdminDevQrPaymentController,
    SettlementsController,
    PayoutVerificationController,
    SellerPlanController,
  ],
  providers: [
    CashClosingService,
    CashSummaryService,
    SalesReportService,
    SaleReceiptService,
    PaymentsService,
    PayoutVerificationService,
    SellerPlanService,
    PlanPaymentRecoveryService,
    Mailer,
    BcpQrCallbackService,
    CashPaymentService,
    DriverCodCashService,
    MockQrProvider,
    BcpQrProvider,
    OpsAccessGuard,
    AdminDevQrPaymentService,
  ],
  exports: [PaymentsService, SaleReceiptService],
})
export class PaymentsModule {}
