// Turns the short values from the server into words.
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

const devices: Record<string, string> = {
  desktop: 'Computer',
  mobile: 'Phone',
  tablet: 'Tablet',
  bot: 'Bot',
};

export const deviceIcons: Record<string, string> = {
  desktop: 'monitor',
  mobile: 'smartphone',
  tablet: 'tablet',
};

export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return 'Unknown';
  return countryNames.of(code) ?? code;
}

export const deviceName = (device: string): string => devices[device] ?? device;

/** Browsers do not always say where a visitor comes from, so we cannot be sure it was "direct". */
export const referrerName = (host: string): string => host || 'Direct or unknown';
