import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  OperationsAccess,
  OperationPermission,
} from '../operations/operations-access';
import type { StaffAuthenticatedRequest } from '../staff/staff.types';
import { CatalogSetupService } from './catalog-setup.service';
import { ClothingCatalogService } from './clothing-catalog.service';
import { FirstStepsService } from './first-steps.service';
import { StoreDesignService } from './store-design.service';

/** R4c: a business ADMIN sets up categories, product photos and the logo. */
@Controller('ops/branch-configuration')
@OperationsAccess()
export class CatalogSetupController {
  constructor(
    private readonly setup: CatalogSetupService,
    private readonly clothing: ClothingCatalogService,
  ) {}

  @Get('categories')
  @OperationPermission('configuration.read')
  categories(@Req() r: StaffAuthenticatedRequest) {
    return this.setup.listCategories(r.staff);
  }

  @Post('categories')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  createCategory(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.setup.createCategory(r.staff, body);
  }

  @Patch('categories/:id')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  updateCategory(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.setup.updateCategory(r.staff, id, body);
  }

  /** Raw image body (image/jpeg, image/png or image/webp), parsed in main.ts. */
  @Post('images')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  upload(
    @Req() r: StaffAuthenticatedRequest & Request,
    @Headers('content-type') type: string | undefined,
  ) {
    return this.setup.uploadImage(r.staff, r.body, type);
  }

  @Patch('products/:id/image')
  @OperationPermission('configuration.write')
  setProductImage(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.setup.setProductImage(r.staff, id, body);
  }

  // V2 clothing catalog: garment photos and size guides per category.
  @Get('products/:id/photos')
  @OperationPermission('configuration.read')
  photos(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.clothing.getPhotos(r.staff, id);
  }

  @Patch('products/:id/photos')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  savePhotos(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.clothing.savePhotos(r.staff, id, body);
  }

  @Get('categories/:id/size-guide')
  @OperationPermission('configuration.read')
  sizeGuide(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.clothing.getGuide(r.staff, id);
  }

  @Patch('categories/:id/size-guide')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  saveSizeGuide(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.clothing.saveGuide(r.staff, id, body);
  }

  @Delete('categories/:id/size-guide')
  @OperationPermission('configuration.write')
  deleteSizeGuide(
    @Req() r: StaffAuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.clothing.deleteGuide(r.staff, id);
  }

  @Get('branding')
  @OperationPermission('configuration.read')
  branding(@Req() r: StaffAuthenticatedRequest) {
    return this.setup.getBranding(r.staff);
  }

  @Patch('branding/logo')
  @OperationPermission('configuration.write')
  setLogo(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.setup.setLogo(r.staff, body);
  }

  @Patch('branding/store-layout')
  @OperationPermission('configuration.write')
  setStoreLayout(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.setup.setStoreLayout(r.staff, body);
  }
}

/** Public product photos and logos. */
@Controller('catalog/images')
export class CatalogImagesController {
  constructor(private readonly setup: CatalogSetupService) {}

  @Get(':id')
  async image(@Param('id') id: string, @Res() res: Response) {
    const img = await this.setup.readImage(id);
    res.setHeader('Content-Type', img.content_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', `"${img.sha256}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Shown by the store and Ops pages, which may be on another subdomain.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(img.bytes);
  }
}

/** P3 «Tienda»: draft, discard and publish of how the store looks. */
@Controller('ops/branch-configuration/store-design')
@OperationsAccess()
export class StoreDesignController {
  constructor(private readonly design: StoreDesignService) {}

  @Get()
  @OperationPermission('configuration.read')
  get(@Req() r: StaffAuthenticatedRequest) {
    return this.design.get(r.staff);
  }

  @Patch('draft')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  saveDraft(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.design.saveDraft(r.staff, body);
  }

  @Delete('draft')
  @OperationPermission('configuration.write')
  discard(@Req() r: StaffAuthenticatedRequest) {
    return this.design.discard(r.staff);
  }

  @Post('publish')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  publish(@Req() r: StaffAuthenticatedRequest) {
    return this.design.publish(r.staff);
  }
}

/** A2 «Primeros pasos» of a new store, shown at the top of Administración. */
@Controller('ops/first-steps')
@OperationsAccess()
export class FirstStepsController {
  constructor(private readonly steps: FirstStepsService) {}

  @Get()
  @OperationPermission('configuration.read')
  get(@Req() r: StaffAuthenticatedRequest) {
    return this.steps.get(r.staff);
  }
}
