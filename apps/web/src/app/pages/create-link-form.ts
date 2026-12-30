import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../services/auth.service';
import { toUtc } from '../services/dates';
import { LinksService } from '../services/links.service';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Input } from '../ui/input';
import { LinkError } from './link-error';

@Component({
  selector: 'app-create-link-form',
  imports: [Button, Icon, Input, LinkError, ReactiveFormsModule],
  templateUrl: './create-link-form.html',
  styleUrl: './link-form.css',
})
export class CreateLinkForm {
  private readonly links = inject(LinksService);
  protected readonly user = inject(AuthService).user;

  protected readonly form = new FormGroup({
    destination: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    customName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^[a-z0-9-]{4,32}$/)],
    }),
    expiresAt: new FormControl('', { nonNullable: true }),
  });
  protected readonly submitted = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  constructor() {
    const name = this.form.controls.customName;
    name.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (value !== value.toLowerCase()) name.setValue(value.toLowerCase());
    });
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    this.error.set('');
    if (this.form.invalid || this.sending()) return;

    const { destination, customName, expiresAt } = this.form.getRawValue();
    this.sending.set(true);
    const error = await this.links.create({
      destination,
      ...(customName && { customName }),
      ...(expiresAt && { expiresAt: toUtc(expiresAt) }),
    });
    this.sending.set(false);
    if (error) {
      this.error.set(error);
      return;
    }
    this.form.reset();
    this.submitted.set(false);
  }
}
