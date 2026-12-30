import { Component, inject, signal } from '@angular/core';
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
  selector: 'app-register-page',
  imports: [SiteHeader, Button, Card, Input, Message, ReactiveFormsModule, RouterLink],
  templateUrl: './register-page.html',
  styleUrl: './sign-in.css',
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly service = inject(SettingsService);

  protected readonly settings = this.service.settings;

  protected readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(12), Validators.maxLength(128)],
    }),
    inviteCode: new FormControl('', { nonNullable: true }),
  });
  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  constructor() {
    void this.service.load();
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set('');
    if (this.form.invalid || this.sending()) return;

    const { email, password, inviteCode } = this.form.getRawValue();
    this.sending.set(true);
    const error = await this.auth.register({
      email,
      password,
      ...(inviteCode && { inviteCode }),
    });
    this.sending.set(false);
    if (error) this.error.set(error);
    else await this.router.navigateByUrl('/');
  }
}
