import { Module } from '@nestjs/common';
import { ClickRecorder } from './click-recorder.js';
import { CountryLookup } from './country-lookup.js';

/** The API side: records clicks. The worker side is in worker.module.ts. */
@Module({ providers: [ClickRecorder, CountryLookup], exports: [ClickRecorder] })
export class ClicksModule {}
