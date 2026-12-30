import { BlockList, isIP } from 'node:net';

export const MAX_URL_LENGTH = 2048;

// Parsing a very long address can block the server, so longer text is refused before parsing.
// It may be a little longer than the limit, because parsing can shorten it, like ":443" or "/../".
const MAX_TEXT_LENGTH = MAX_URL_LENGTH + 512;

// Addresses that belong to private networks or have a special use, not to public websites.
// Two lists, because Node.js also finds IPv4 addresses in the IPv6 range ::ffff:0:0/96.
const privateIPv4 = new BlockList();
const privateIPv6 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  privateIPv4.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 96], // includes ::1, this computer
  ['::ffff:0:0', 96], // IPv4 addresses written as IPv6
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  privateIPv6.addSubnet(address, prefix, 'ipv6');
}

const privateNames = ['localhost', 'local', 'internal', 'lan', 'home.arpa'];

export type DestinationResult = { url: string } | { problem: string };

/** Checks an address and returns it in the browser's standard form. */
export function checkDestination(input: string, shortOrigin: string): DestinationResult {
  const tooLong = {
    problem: `The address is too long. The limit is ${MAX_URL_LENGTH} characters.`,
  };
  const text = input.trim();
  if (text.length > MAX_TEXT_LENGTH) return tooLong;
  const url = URL.parse(text);
  if (!url) return { problem: 'Enter a full web address that starts with https://' };
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { problem: 'Only addresses that start with https:// or http:// are allowed' };
  }
  if (url.username || url.password) {
    return { problem: 'The address must not contain a username or password' };
  }
  if (url.href.length > MAX_URL_LENGTH) return tooLong;
  // "example.com." with a final dot is the same host as "example.com".
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (host === new URL(shortOrigin).hostname) {
    return { problem: 'A short link cannot lead to another short link' };
  }
  if (isPrivateHost(host)) return { problem: 'This address is not on the public internet' };
  return { url: url.href };
}

function isPrivateHost(host: string): boolean {
  if (isIP(host) === 4) return privateIPv4.check(host, 'ipv4');
  if (isIP(host) === 6) return privateIPv6.check(host, 'ipv6');
  return (
    !host.includes('.') || privateNames.some((name) => host === name || host.endsWith(`.${name}`))
  );
}
