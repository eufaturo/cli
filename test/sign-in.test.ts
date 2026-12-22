import assert from "node:assert/strict";
import { test } from "node:test";
import { waitForApproval } from "../src/api/sign-in.js";
import { account, deviceCode, fakeApi } from "./helpers/api.js";

const TOKEN = "POST /cli/device-codes/token";

function fakeClock() {
  const waits: number[] = [];
  let time = 0;

  return {
    waits,
    now: () => time,
    wait: async (seconds: number) => {
      waits.push(seconds);
      time += seconds * 1000;
    },
  };
}

test("waits longer when told to slow down", async (t) => {
  await fakeApi(t, {
    [TOKEN]: [
      { status: 400, body: { error: "slow_down" } },
      { status: 429 },
      { body: account("cmp_1", "Padaria Central") },
    ],
  });
  const clock = fakeClock();

  await waitForApproval({ ...deviceCode, interval: 5 }, clock);

  assert.deepEqual(clock.waits, [5, 10, 15]);
});

test("gives up when the code expires", async (t) => {
  await fakeApi(t, {
    [TOKEN]: { status: 400, body: { error: "authorization_pending" } },
  });
  const clock = fakeClock();

  await assert.rejects(
    waitForApproval({ ...deviceCode, interval: 5, expires_in: 20 }, clock),
    { code: "sign_in_expired" },
  );
  assert.deepEqual(clock.waits, [5, 5, 5]);
});
