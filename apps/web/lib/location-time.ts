// Anchor server time to elapsed browser time, independent of device clock adjustments.
export function locationClock(serverTime: number, receivedAt = performance.now()) {
  const now = () => serverTime + (performance.now() - receivedAt);
  return {
    now,
    capturedAt(timestamp: number, deviceNow = Date.now()) {
      const age = deviceNow - timestamp;
      if (!Number.isFinite(age) || age > 120_000 || age < -15_000) {
        throw new Error("Your device returned an outdated or invalid location. Request a new position and try again.");
      }
      // Preserve the age of the GPS reading, even when the device clock is wrong.
      return new Date(now() - age).toISOString();
    }
  };
}
