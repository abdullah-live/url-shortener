import { z } from 'zod';
import { isInWindow } from './partitions.js';

/** The Redis Stream between the API and the worker, and the place for clicks that cannot be saved. */
export const CLICK_STREAM = 'clicks';
export const DEAD_STREAM = 'clicks:dead';

const clickSchema = z.object({
  // Created once, in the API. Both stay the same on every retry, so the database can find duplicates.
  id: z.uuid(),
  at: z.number().int().refine(isInWindow, 'There is no partition for this day'),
  link: z.number().int().positive(),
  country: z.string().regex(/^([A-Z]{2}|unknown)$/),
  device: z.enum(['desktop', 'mobile', 'tablet', 'bot']),
  referrer: z.string().max(253),
});

/** One click as it travels through the queue. It must never contain an IP address. */
export type Click = z.infer<typeof clickSchema>;
export type Device = Click['device'];

/** Returns undefined if the text from the queue is not a valid click. */
export function parseClick(text: string | undefined): Click | undefined {
  try {
    return clickSchema.safeParse(JSON.parse(text ?? '')).data;
  } catch {
    return undefined;
  }
}
