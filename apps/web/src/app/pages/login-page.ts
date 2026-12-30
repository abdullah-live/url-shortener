import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { SettingsService } from '../services/settings.service';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Message } from '../ui/message';
import { SiteHeader } from './site-header';

@Component({
  selector: 'app-login-page',
  imports: [SiteHeader, Button, Card, Input, Message, ReactiveFormsModule, RouterLink],
  templateUrl: './login-page.html',
  styleUrl: './sign-in.css',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly settings = inject(SettingsService);

  protected readonly hasDemo = computed(() => !!this.settings.settings()?.demoSites.length);

  protected readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  constructor() {
    void this.settings.load();
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set('');
    if (this.form.invalid) return;
    await this.signIn(() => this.auth.login(this.form.getRawValue()));
  }

  protected startDemo(): Promise<void> {
    return this.signIn(() => this.auth.startDemo());
  }

  private async signIn(action: () => Promise<string | null>): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    const error = await action();
    this.sending.set(false);
    if (error) this.error.set(error);
    else await this.router.navigateByUrl('/');
  }
}
