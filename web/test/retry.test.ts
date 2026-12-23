import assert from "node:assert/strict";
import { test } from "node:test";
import { DownloadError, retry } from "../src/retry.ts";

/** Fails this many times, and works from then on. */
function flaky(failures: number) {
  const tries = { count: 0 };
  const download = async () => {
    tries.count += 1;
    if (tries.count <= failures) throw new TypeError("Failed to fetch");
    return "the car";
  };
  return { tries, download };
}

test("a download that fails for a moment is tried again", async () => {
  const { tries, download } = flaky(2);
  assert.equal(await retry(download, [0, 0]), "the car");
  assert.equal(tries.count, 3);
});

test("one that works is only done once", async () => {
  const { tries, download } = flaky(0);
  await retry(download, [0, 0]);
  assert.equal(tries.count, 1);
});

test("one that keeps failing says so, and why", async () => {
  const { tries, download } = flaky(9);
  await assert.rejects(retry(download, [0, 0]), (error) => {
    assert.ok(error instanceof DownloadError);
    assert.ok(error.cause instanceof TypeError);
    return true;
  });
  assert.equal(tries.count, 3);
});
