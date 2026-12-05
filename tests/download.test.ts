// Which devices save a file through the share sheet instead of a download.
import { describe, expect, it } from "vitest";
import { shareFirst } from "../src/lib/store";

const UA = {
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  android: "Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("saving a file", () => {
  it("uses the share sheet on an iPad (which says it's a Mac) and an iPhone", () => {
    expect(shareFirst(UA.ipad, 5)).toBe(true);
    expect(shareFirst(UA.iphone, 5)).toBe(true);
  });
  it("downloads on a Mac, Android and Windows", () => {
    expect(shareFirst(UA.mac, 0)).toBe(false);
    expect(shareFirst(UA.android, 5)).toBe(false);
    expect(shareFirst(UA.windows, 10)).toBe(false);
  });
});
