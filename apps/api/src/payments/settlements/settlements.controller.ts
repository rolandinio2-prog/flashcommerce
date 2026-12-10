import { Body, Controller, Get, Header, Put, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { DatabaseService } from '../../core/database/database.service';
import {
  OperationPermission,
  OperationsAccess,
} from '../../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../../core/staff/staff.types';
import {
  bankAccount,
  settlementOverview,
  type Query,
} from './settlement-ledger';
import {
  BANKS,
  addDays,
  parseBankAccount,
  todayLaPaz,
} from './settlement-rules';

/** LQ1/LQ2: Administración › Liquidaciones of the signed-in business. */
@Controller('ops/settlements')
@OperationsAccess()
export class SettlementsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @OperationPermission('configuration.read')
  @Header('Cache-Control', 'no-store')
  async get(@Req() r: StaffAuthenticatedRequest) {
    const today = todayLaPaz();
    return {
      today,
      banks: BANKS,
      ...(await settlementOverview(
        this.db as unknown as Query,
        r.staff.tenantId,
        addDays(today, -30),
      )),
    };
  }

  /** Saves the deposit account; any change goes back to review before the next deposit. */
  @Put('account')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async saveAccount(
    @Req() r: StaffAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    const a = parseBankAccount(body);
    const c = this.db as unknown as Query;
    const before = await bankAccount(c, r.staff.tenantId);
    const same =
      before &&
      before.bank === a.bank &&
      before.accountType === a.accountType &&
      before.accountNumber === a.accountNumber &&
      before.holderName === a.holderName &&
      before.holderDocument === a.holderDocument;
    if (!same)
      await c.query(
        `insert into public.tenant_bank_accounts
           (tenant_id, bank, account_type, account_number, holder_name, holder_document, status, updated_by_staff_user_id)
         values ($1::uuid,$2,$3,$4,$5,$6,'PENDING',$7::uuid)
         on conflict (tenant_id) do update set bank=excluded.bank, account_type=excluded.account_type,
           account_number=excluded.account_number, holder_name=excluded.holder_name,
           holder_document=excluded.holder_document, status='PENDING', reject_reason=null,
           reviewed_by_platform_user_id=null, reviewed_at=null,
           updated_by_staff_user_id=excluded.updated_by_staff_user_id, updated_at=now()`,
        [
          r.staff.tenantId,
          a.bank,
          a.accountType,
          a.accountNumber,
          a.holderName,
          a.holderDocument,
          r.staff.userId,
        ],
      );
    return { account: await bankAccount(c, r.staff.tenantId) };
  }
}
