import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { toLocalValue, toUtc } from '../services/dates';
import { Link, LinkChange, LinksService } from '../services/links.service';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { LinkError } from './link-error';

@Component({
  selector: 'app-edit-link-form',
  imports: [Button, Input, LinkError, ReactiveFormsModule],
  templateUrl: './edit-link-form.html',
  styleUrl: './link-form.css',
})
export class EditLinkForm implements OnInit {
  private readonly links = inject(LinksService);

  readonly link = input.required<Link>();
  readonly done = output<void>();

  protected readonly form = new FormGroup({
    destination: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    expiresAt: new FormControl('', { nonNullable: true }),
  });
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  ngOnInit(): void {
    const { destination, expiresAt } = this.link();
    this.form.setValue({ destination, expiresAt: expiresAt ? toLocalValue(expiresAt) : '' });
  }

  protected async submit(): Promise<void> {
    this.error.set('');
    if (this.form.invalid || this.sending()) return;

    const change = this.change();
    if (Object.keys(change).length > 0) {
      this.sending.set(true);
      const error = await this.links.change(this.link().code, change);
      this.sending.set(false);
      if (error) {
        this.error.set(error);
        return;
      }
    }
    this.done.emit();
  }

  /** Only what the user changed. An old expiry date in the past would otherwise be refused. */
  private change(): LinkChange {
    const { destination, expiresAt } = this.form.getRawValue();
    const before = this.link();
    const expiryBefore = before.expiresAt ? toLocalValue(before.expiresAt) : '';
    return {
      ...(destination !== before.destination && { destination }),
      ...(expiresAt !== expiryBefore && { expiresAt: expiresAt ? toUtc(expiresAt) : null }),
    };
  }
}
