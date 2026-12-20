import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HORIZON_TIMEOUT_MS,
  HorizonTimeoutError,
  MIN_REFRESH_INTERVAL_MS,
  withTimeout,
} from "../lib/stellar/client";

describe("withTimeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves before the deadline and clears its timer", async () => {
    const request = Promise.resolve("ok");
    const result = withTimeout(request, 100);

    await expect(result).resolves.toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with a payload-free HorizonTimeoutError when the request never settles", async () => {
    const result = withTimeout(new Promise<never>(() => {}), 100);
    const rejection = result.then(
      () => undefined,
      (reason: unknown) => reason
    );

    await vi.advanceTimersByTimeAsync(100);
    const error = await rejection;

    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(HorizonTimeoutError);
    if (!(error instanceof HorizonTimeoutError)) {
      throw new Error("Expected a HorizonTimeoutError");
    }
    expect(error.name).toBe("HorizonTimeoutError");
    expect(error.message).not.toMatch(/secret|payload/i);
  });

  it("propagates the original rejection and clears its timer", async () => {
    const underlyingError = new Error("request failed");
    const result = withTimeout(Promise.reject(underlyingError), 100);

    await expect(result).rejects.toBe(underlyingError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("propagates a synchronous throw from the promise executor", async () => {
    const underlyingError = new Error("synchronous request failure");
    const request = new Promise<never>(() => {
      throw underlyingError;
    });

    await expect(withTimeout(request, 100)).rejects.toBe(underlyingError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves a rejection that races the deadline", async () => {
    const underlyingError = new Error("request failed at deadline");
    let rejectRequest!: (error: Error) => void;
    const request = new Promise<never>((_, reject) => {
      rejectRequest = reject;
    });
    setTimeout(() => rejectRequest(underlyingError), 100);
    const result = withTimeout(request, 100);

    const rejection = expect(result).rejects.toBe(underlyingError);
    await vi.advanceTimersByTimeAsync(100);
    await rejection;

    expect(vi.getTimerCount()).toBe(0);
  });

  it("tracks and clears timers independently for concurrent requests", async () => {
    const resolved = withTimeout(Promise.resolve("ok"), 100);
    const timedOut = withTimeout(new Promise<never>(() => {}), 100);

    await expect(resolved).resolves.toBe("ok");
    expect(vi.getTimerCount()).toBe(1);

    const rejection = expect(timedOut).rejects.toBeInstanceOf(
      HorizonTimeoutError
    );
    await vi.advanceTimersByTimeAsync(100);
    await rejection;

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Horizon timeout constants", () => {
  it("keeps the timeout budget longer than the minimum refresh interval", () => {
    expect(HORIZON_TIMEOUT_MS).toBeGreaterThan(MIN_REFRESH_INTERVAL_MS);
  });
});
