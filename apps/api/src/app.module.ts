import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AlertsController } from './alerts/alerts.controller.js';
import { AlertsService } from './alerts/alerts.service.js';
import { AllocationController } from './allocation/allocation.controller.js';
import { AllocationService } from './allocation/allocation.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { ClientsController } from './clients/clients.controller.js';
import { AuditService } from './common/audit.service.js';
import { BootstrapService } from './common/bootstrap.service.js';
import { ProblemDetailsFilter } from './common/errors.js';
import { HealthController } from './common/health.controller.js';
import { PrismaService } from './common/prisma.service.js';
import { SerializeInterceptor } from './common/serialize.js';
import { CostsController } from './costs/costs.controller.js';
import { CostsService } from './costs/costs.service.js';
import { FinanceController } from './finance/finance.controller.js';
import { FinanceService } from './finance/finance.service.js';
import { FxController } from './fx/fx.controller.js';
import { FxService } from './fx/fx.service.js';
import { ProjectsController } from './projects/projects.controller.js';
import { ProvidersController } from './providers/providers.controller.js';
import { ReportsController } from './reports/reports.controller.js';
import { ResourcesController } from './resources/resources.controller.js';
import { UsersController } from './users/users.controller.js';

export const SERVICES = [PrismaService, AuditService, AuthService, FxService, CostsService, AllocationService, FinanceService, AlertsService];

@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 300 }])],
  controllers: [
    HealthController, AuthController, UsersController, ClientsController, ProjectsController, ProvidersController, ResourcesController,
    FxController, CostsController, AllocationController, FinanceController, AlertsController, ReportsController,
  ],
  providers: [
    ...SERVICES,
    BootstrapService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_INTERCEPTOR, useClass: SerializeInterceptor },
  ],
})
export class AppModule {}
