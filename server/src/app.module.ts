import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { SentryGlobalFilter, SentryModule } from '@sentry/nestjs/setup';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { envValidationSchema } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { CreatorProfileModule } from './creator-profile/creator-profile.module';
import { StorageModule } from './storage/storage.module';
import { CreatorPortfolioModule } from './creator-portfolio/creator-portfolio.module';
import { CreatorVoiceModule } from './creator-voice/creator-voice.module';
import { CreatorDemoVideosModule } from './creator-demo-videos/creator-demo-videos.module';
import { BrandProfileModule } from './brand-profile/brand-profile.module';
import { OrdersModule } from './orders/orders.module';
import { CouponsModule } from './coupons/coupons.module';
import { WalletModule } from './wallet/wallet.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { FxModule } from './fx/fx.module';
import { JobsModule } from './jobs/jobs.module';
import { RealtimeModule } from './realtime/realtime.module';
import { OrderChatModule } from './order-chat/order-chat.module';
import { ChatsModule } from './chats/chats.module';
import { BriefsModule } from './briefs/briefs.module';
import { WishlistsModule } from './wishlists/wishlists.module';
import { CreatorEventsModule } from './creator-events/creator-events.module';
import { BrandAccessModule } from './brand-access/brand-access.module';
import { AgencyModule } from './agency/agency.module';
import { AgencyBrandLinkModule } from './agency-brand-link/agency-brand-link.module';
import { MailModule } from './mail/mail.module';
import { CitiesModule } from './cities/cities.module';
import { LegalPagesModule } from './legal-pages/legal-pages.module';
import { MetaCapiModule } from './meta-capi/meta-capi.module';
import { ContactUsModule } from './contact-us/contact-us.module';
import { SocialConnectionsModule } from './social-connections/social-connections.module';
import { LoggingModule } from './logging/logging.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';

import { NotificationsModule } from './notifications/notifications.module';
import { NotificationPreferencesModule } from './notification-preferences/notification-preferences.module';
import { PushModule } from './push/push.module';

@Module({
  imports: [
    // First: the request/trace context it sets up has to exist before any
    // other module's handlers run.
    SentryModule.forRoot(),
    NotificationsModule,
    LoggingModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: true },
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),
    PrismaModule,
    MailModule,
    WhatsAppModule,
    MetaCapiModule,
    BrandAccessModule,
    StorageModule,
    HealthModule,
    AuthModule,
    CitiesModule,
    CreatorProfileModule,
    CreatorPortfolioModule,
    CreatorVoiceModule,
    CreatorDemoVideosModule,
    BrandProfileModule,
    AgencyModule,
    AgencyBrandLinkModule,
    NotificationPreferencesModule,
    PushModule,
    OrdersModule,
    CouponsModule,
    WalletModule,
    BriefsModule,
    WishlistsModule,
    CreatorEventsModule,
    OrderChatModule,
    ChatsModule,
    WebhooksModule,
    FxModule,
    JobsModule,
    RealtimeModule,
    LegalPagesModule,
    ContactUsModule,
    SocialConnectionsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Must stay ahead of any other APP_FILTER added later: Nest runs the
    // last matching filter, and one that swallows the exception without
    // rethrowing would stop it ever reaching Sentry.
    {
      provide: APP_FILTER,
      useClass: SentryGlobalFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
