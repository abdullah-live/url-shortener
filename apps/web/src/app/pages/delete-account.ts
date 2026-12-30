import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Input } from '../ui/input';
import { Message } from '../ui/message';

/** The button, and the dialog that asks for the password. */
@Component({
  selector: 'app-delete-account',
  imports: [Button, Dialog, Input, Message, ReactiveFormsModule],
  templateUrl: './delete-account.html',
  styleUrl: './link-form.css',
})
export class DeleteAccount {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = new FormGroup({
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly asking = signal(false);
  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  protected close(): void {
    this.asking.set(false);
    this.submitted.set(false);
    this.error.set('');
    this.form.reset();
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set('');
    if (this.form.invalid || this.sending()) return;

    this.sending.set(true);
    const error = await this.auth.deleteAccount(this.form.getRawValue().password);
    this.sending.set(false);
    if (error) this.error.set(error);
    else await this.router.navigateByUrl('/login');
  }
}
