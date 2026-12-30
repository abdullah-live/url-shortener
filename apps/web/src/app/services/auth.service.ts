import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from './error-message';

export interface User {
  email: string;
  /** The shared account that visitors use to try the app. */
  demo: boolean;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface Registration extends Credentials {
  inviteCode?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly currentUser = signal<User | null>(null);
  private firstCheck: Promise<void> | undefined;

  readonly user = this.currentUser.asReadonly();

  /** Asks the server once who is signed in. Later calls get the same answer. */
  ready(): Promise<void> {
    this.firstCheck ??= this.loadUser();
    return this.firstCheck;
  }

  /** Returns an error message, or null when it worked. */
  register(registration: Registration): Promise<string | null> {
    return this.signIn('/api/auth/register', registration);
  }

  /** Returns an error message, or null when it worked. */
  login(credentials: Credentials): Promise<string | null> {
    return this.signIn('/api/auth/login', credentials);
  }

  /** Returns an error message, or null when it worked. */
  startDemo(): Promise<string | null> {
    return this.signIn('/api/auth/demo', null);
  }

  /** Returns an error message, or null when it worked. */
  async deleteAccount(password: string): Promise<string | null> {
    try {
      await firstValueFrom(this.http.delete<void>('/api/me', { body: { password } }));
      this.currentUser.set(null);
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }

  /** Returns an error message, or null when it worked. */
  async logout(): Promise<string | null> {
    try {
      await firstValueFrom(this.http.post<void>('/api/auth/logout', null));
      this.currentUser.set(null);
      return null;
    } catch {
      return 'Signing out did not work. Try again.';
    }
  }

  /** The server no longer knows this session, for example after 7 days. */
  sessionEnded(): void {
    this.currentUser.set(null);
  }

  private async loadUser(): Promise<void> {
    try {
      this.currentUser.set(await firstValueFrom(this.http.get<User>('/api/me')));
    } catch {
      this.currentUser.set(null);
    }
  }

  private async signIn(path: string, body: Registration | null): Promise<string | null> {
    try {
      this.currentUser.set(await firstValueFrom(this.http.post<User>(path, body)));
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  }
}
