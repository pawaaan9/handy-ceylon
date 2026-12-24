import { afterEach, describe, expect, it, vi } from "vitest";

import { clientAddress } from "./client-address";

afterEach(() => vi.unstubAllEnvs());
const from = (values: Record<string, string>) => clientAddress(new Headers(values));

describe("client address", () => {
  it("uses only the header the hosting is trusted for, when one is named", () => {
    vi.stubEnv("CLIENT_IP_HEADER", "x-real-client");
    expect(from({ "x-real-client": "203.0.113.9", "x-forwarded-for": "1.2.3.4" })).toBe("203.0.113.9");
    expect(from({ "x-forwarded-for": "1.2.3.4" })).toBeNull();
  });

  it("falls back to the first forwarded address", () => {
    expect(from({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" })).toBe("203.0.113.9");
    expect(from({ "x-forwarded-for": "::ffff:127.0.0.1" })).toBe("127.0.0.1");
    expect(from({})).toBeNull();
  });

  it("counts an IPv6 network as one visitor", () => {
    const network = from({ "x-forwarded-for": "2001:0db8:1:2:aaaa:bbbb:cccc:dddd" });
    expect(network).toBe("2001:db8:1:2::/64");
    expect(from({ "x-forwarded-for": "2001:db8:1:2::7" })).toBe(network);
    expect(from({ "x-forwarded-for": "2001:db8:1:3::7" })).not.toBe(network);
    expect(from({ "x-forwarded-for": "::1" })).toBe("0:0:0:0::/64");
  });
});
