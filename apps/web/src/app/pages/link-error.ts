import { Component, computed, input } from '@angular/core';
import { Message } from '../ui/message';

/** Why a link was not saved. Google asks for these addresses next to its warnings. */
@Component({
  selector: 'app-link-error',
  imports: [Message],
  template: `
    <app-message tone="error">
      {{ text() }}
      @if (fromGoogle()) {
        <a href="https://developers.google.com/safe-browsing/v4/advisory">Safe Browsing Advisory</a
        >. Read more about
        <a
          href="https://developers.google.com/search/docs/monitor-debug/security/social-engineering"
          >deceptive websites</a
        >
        and
        <a href="https://developers.google.com/search/docs/monitor-debug/security/malware"
          >harmful software</a
        >.
      }
    </app-message>
  `,
  styles: 'a { color: inherit; }',
})
export class LinkError {
  readonly text = input.required<string>();
  protected readonly fromGoogle = computed(() => this.text().includes('provided by Google'));
}
