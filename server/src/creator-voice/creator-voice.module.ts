import { Module, forwardRef } from '@nestjs/common';

import { AuthGuardsModule } from '../auth/auth-guards.module';
import { CreatorVoiceController } from './creator-voice.controller';
import { CreatorVoiceService } from './creator-voice.service';

/**
 * Creator voice sample: a short clip of the creator reading one scripted line
 * in their primary language, recorded during onboarding.
 *
 * Its own module rather than part of CreatorProfileModule because the scripts
 * are reference data with their own lifecycle (seeded by migration, corrected
 * by native speakers) and the upload path is S3, not the profile write path.
 */
@Module({
  imports: [forwardRef(() => AuthGuardsModule)],
  controllers: [CreatorVoiceController],
  providers: [CreatorVoiceService],
  exports: [CreatorVoiceService],
})
export class CreatorVoiceModule {}
