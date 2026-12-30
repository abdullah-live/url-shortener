/**
 * A tiny country file in the same format as GeoLite2: addresses from 0.0.0.0 to 127.255.255.255
 * are in Germany, all others are unknown. The real file may not be shared, so tests cannot use it.
 */
export function tinyGeoIpFile(): Buffer {
  const text = (value: string) =>
    Buffer.concat([Buffer.of(0x40 | value.length), Buffer.from(value)]);
  const map = (entries: [string, Buffer][]) =>
    Buffer.concat([
      Buffer.of(0xe0 | entries.length),
      ...entries.flatMap(([key, value]) => [text(key), value]),
    ]);
  const number = (value: number) => Buffer.of(0xa1, value);

  // One node. First bit 0: the data at position 0 (1 node + 16). First bit 1: nothing.
  const tree = Buffer.of(0, 0, 17, 0, 0, 1);
  const data = map([['country', map([['iso_code', text('DE')]])]]);
  const info = map([
    ['node_count', number(1)],
    ['record_size', number(24)],
    ['ip_version', number(4)],
    ['database_type', text('Test-Country')],
    ['languages', Buffer.of(0x00, 0x04)],
    ['binary_format_major_version', number(2)],
    ['binary_format_minor_version', number(0)],
    ['build_epoch', number(1)],
    ['description', map([])],
  ]);
  const marker = Buffer.concat([Buffer.of(0xab, 0xcd, 0xef), Buffer.from('MaxMind.com')]);
  return Buffer.concat([tree, Buffer.alloc(16), data, marker, info]);
}
