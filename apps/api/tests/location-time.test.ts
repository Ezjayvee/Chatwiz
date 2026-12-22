import assert from "node:assert/strict";
import test from "node:test";
import { locationClock } from "../../web/lib/location-time";

test("GPS age survives device clock offsets and time spent waiting for permission", () => {
  const serverTime = Date.UTC(2026, 11, 22);
  const clock = locationClock(serverTime, performance.now() - 30_000);
  for (const skew of [65_000, -600_000, 0]) {
    const deviceNow = serverTime + 30_000 + skew;
    const before = clock.now();
    const captured = Date.parse(clock.capturedAt(deviceNow - 4000, deviceNow));
    assert.ok(captured >= serverTime + 26_000);
    assert.ok(captured >= Math.floor(before - 4000) && captured <= clock.now() - 4000);
  }
});

test("old, invalid and future fixes are not restamped as fresh", () => {
  const clock = locationClock(Date.now());
  const deviceNow = Date.now() + 65_000;
  for (const time of [deviceNow - 120_001, deviceNow + 15_001, NaN, Infinity]) {
    assert.throws(() => clock.capturedAt(time, deviceNow), /outdated or invalid location/);
  }
});
