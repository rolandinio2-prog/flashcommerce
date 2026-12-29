import {
  Body,
  Controller,
  Delete,
  Post,
  Get,
  Header,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { OperationsModule } from '../operations/operations.module';
import {
  OperationsAccess,
  OperationPermission,
} from '../operations/operations-access';
import type { StaffAuthenticatedRequest } from '../staff/staff.types';
import { BranchOperationsService } from './branch-operations.service';
import { ProductLifecycleService } from './product-lifecycle.service';
import { ProductVariantsService } from './product-variants.service';
import {
  CatalogImagesController,
  CatalogSetupController,
  FirstStepsController,
  StoreDesignController,
} from './catalog-setup.controller';
import { StoreDesignService } from './store-design.service';
import { FirstStepsService } from './first-steps.service';
import { CatalogSetupService } from './catalog-setup.service';
import { ClothingCatalogService } from './clothing-catalog.service';
import { ProductStockService } from './product-stock.service';
import { ProductSheetService } from './product-sheet.service';
@Controller('ops/branch-configuration')
@OperationsAccess()
export class BranchConfigurationController {
  constructor(
    private readonly service: BranchOperationsService,
    private readonly lifecycle: ProductLifecycleService,
    private readonly variants: ProductVariantsService,
    private readonly stock: ProductStockService,
    private readonly sheet: ProductSheetService,
  ) {}
  @Get('services')
  @OperationPermission('configuration.read')
  getServices(@Req() r: StaffAuthenticatedRequest) {
    return this.service.getServices(r.staff);
  }
  @Patch('services')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  saveServices(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.service.saveServices(r.staff, body);
  }
  @Patch('payments')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  savePayments(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.service.savePayments(r.staff, body);
  }
  @Get('product-creation-options')
  @OperationPermission('configuration.read')
  creationOptions(@Req() r: StaffAuthenticatedRequest) {
    return this.lifecycle.options(r.staff);
  }
  @Post('products')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  createProduct(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.lifecycle.create(r.staff, body);
  }
  @Get('products/:id/deletion')
  @OperationPermission('configuration.read')
  deletion(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.lifecycle.eligibility(r.staff, id);
  }
  @Delete('products/:id')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  removeProduct(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.lifecycle.remove(r.staff, id, body);
  }
  @Get('products')
  @OperationPermission('configuration.read')
  getProducts(@Req() r: StaffAuthenticatedRequest) {
    return this.service.getProducts(r.staff);
  }
  /** T8: the whole product on one page, saved in a single transaction. */
  @Get('products/:id/sheet')
  @OperationPermission('configuration.read')
  getSheet(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.sheet.get(r.staff, id);
  }
  @Patch('products/:id/sheet')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  saveSheet(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.sheet.save(r.staff, id, body);
  }
  @Get('products/:id/variants')
  @OperationPermission('configuration.read')
  getVariants(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.variants.get(r.staff, id);
  }
  @Patch('products/:id/variants')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  saveVariants(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.variants.save(r.staff, id, body);
  }
  @Get('products/:id/stock-movements')
  @OperationPermission('configuration.read')
  stockMovements(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.stock.movements(r.staff, id);
  }
  @Post('products/:id/stock')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  adjustStock(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.stock.adjust(r.staff, id, body);
  }
  @Patch('products/:id')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  saveProduct(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.service.saveProduct(r.staff, id, body);
  }
}
@Controller('catalog/services')
export class PublicBranchServicesController {
  constructor(private readonly service: BranchOperationsService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Query('tenant') tenant?: string, @Query('branch') branch?: string) {
    return this.service.publicServices(tenant, branch);
  }
}
@Module({
  imports: [OperationsModule],
  controllers: [
    BranchConfigurationController,
    PublicBranchServicesController,
    CatalogSetupController,
    CatalogImagesController,
    StoreDesignController,
    FirstStepsController,
  ],
  providers: [
    BranchOperationsService,
    ProductLifecycleService,
    ProductVariantsService,
    ProductStockService,
    ProductSheetService,
    CatalogSetupService,
    ClothingCatalogService,
    StoreDesignService,
    FirstStepsService,
  ],
})
export class BranchOperationsModule {}
