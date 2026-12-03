import { Controller, Get, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { WalletService } from './wallet.service';

@Controller('wallet')
@UseGuards(RolesGuard)
@Roles(Role.CUSTOMER)
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get('me')
  getMine(@CurrentUser() user: AuthUser) {
    return this.wallet.getMine(user.id);
  }
}
