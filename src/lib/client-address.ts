import "server-only";

/**
 * The visitor's network address, for limits on things that need no account.
 * It is only as good as the header it comes from: set CLIENT_IP_HEADER to the
 * one your hosting fills in itself. Without it the first X-Forwarded-For entry
 * is used, which slows casual abuse but which some hosts let a client invent.
 */
export function clientAddress(headers: Pick<Headers, "get">): string | null {
  const trusted = process.env.CLIENT_IP_HEADER?.trim();
  const value = trusted ? headers.get(trusted) : headers.get("x-forwarded-for")?.split(",")[0];
  const address = value?.trim().toLowerCase().slice(0, 64);
  return address ? networkOf(address) : null;
}

/** One IPv6 customer gets a whole /64 to pick addresses from, so it counts as one. */
function networkOf(address: string): string {
  if (!address.includes(":")) return address;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (v4) return v4[1];
  const [head, tail] = address.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail?.split(":").filter(Boolean) ?? [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
