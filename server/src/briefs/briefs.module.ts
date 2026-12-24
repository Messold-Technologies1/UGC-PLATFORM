import { Module } from '@nestjs/common';
import { AgencyModule } from '../agency/agency.module';
import { AiModule } from '../ai/ai.module';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import { PrismaModule } from '../prisma/prisma.module';
import { BriefScriptGeneratorService } from './brief-script-generator.service';
import { BriefsController } from './briefs.controller';
import { BriefsService } from './briefs.service';

@Module({
  imports: [AuthModule, AgencyModule, PrismaModule, OrdersModule, AiModule],
  controllers: [BriefsController],
  providers: [BriefsService, BriefScriptGeneratorService],
  exports: [BriefsService],
})
export class BriefsModule {}
