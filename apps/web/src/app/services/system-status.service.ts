import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type PartStatus = 'up' | 'down';

interface StatusResponse {
  api: PartStatus;
  database: PartStatus;
  redis: PartStatus;
}

export interface SystemPart {
  name: string;
  status: PartStatus;
}

@Injectable({ providedIn: 'root' })
export class SystemStatusService {
  private readonly http = inject(HttpClient);
  private readonly response = signal<StatusResponse | null>(null);

  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly parts = computed<SystemPart[]>(() => {
    const response = this.response();
    if (!response) return [];
    return [
      { name: 'API', status: response.api },
      { name: 'PostgreSQL', status: response.database },
      { name: 'Redis', status: response.redis },
    ];
  });

  async load(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      this.response.set(await firstValueFrom(this.http.get<StatusResponse>('/api/status')));
    } catch {
      this.response.set(null);
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
