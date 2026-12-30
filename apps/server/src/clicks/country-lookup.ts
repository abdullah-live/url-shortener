import { readFile, stat } from 'node:fs/promises';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { Reader, type CountryResponse } from 'mmdb-lib';
import type { AppConfig } from '../config/config.js';
import { APP_CONFIG } from '../config/config.module.js';

const HOUR_MS = 60 * 60 * 1000;

/** Finds the country of an IP address in a local GeoLite2 file, so the address never leaves the API. */
@Injectable()
export class CountryLookup implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(CountryLookup.name);
  private readonly file: string;
  private reader: Reader<CountryResponse> | undefined;
  private loadedVersion = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.file = config.GEOIP_FILE;
  }

  async onModuleInit(): Promise<void> {
    // The licence asks us to use new versions of the file soon after they appear.
    this.timer = setInterval(() => void this.load(), HOUR_MS);
    await this.load();
    if (!this.reader) this.logger.warn('No GeoLite2 file. Countries will be unknown.');
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Two letters such as "DE", or "unknown". */
  find(ip: string | undefined): string {
    return (ip && this.reader?.get(ip)?.country?.iso_code) || 'unknown';
  }

  private async load(): Promise<void> {
    try {
      const { mtimeMs } = await stat(this.file);
      if (mtimeMs === this.loadedVersion) return;
      this.reader = new Reader<CountryResponse>(await readFile(this.file));
      this.loadedVersion = mtimeMs;
      this.logger.log('GeoLite2 file loaded');
    } catch (error) {
      // Keep using the old file, if there was one.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.error(`GeoLite2 file not loaded: ${(error as Error).message}`);
      }
    }
  }
}
