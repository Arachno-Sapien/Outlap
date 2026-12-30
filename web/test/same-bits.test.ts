// Replaying a lap on a server only works if native Rust and WASM agree exactly.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { initSync, Sim } from "../src/wasm/outlap_wasm.js";

const path = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

initSync({
  module: readFileSync(path("../src/wasm/outlap_wasm_bg.wasm")),
});

/** The same drive as crates/physics/examples/trace.rs. Change both together. */
function traceInWasm(car: string): string[] {
  const sim = new Sim(car);
  const yard = [-20, -20, 40, -20, 40, 20, -20, 20, -20, -20];
  const walls = [0, 2, 4, 6].flatMap((i) => yard.slice(i, i + 4));
  sim.setWalls(1.5, 1, 0.75, new Float64Array(walls));
  const lines: string[] = [];
  for (let step = 0; step < 7200; step++) {
    const wave = (period: number) => (step % period) / period;
    const throttle = step % 700 < 450 ? wave(350) : 0;
    const brake = step % 700 >= 550 ? wave(150) : 0;
    // From reverse, through none at all, to sixth.
    const gear = (Math.floor(step / 500) % 8) - 1;
    const nitro = step % 900 < 200;
    sim.step(throttle, brake, 2 * wave(433) - 1, gear, nitro);
    if (step % 240 === 239) {
      const bits = new BigUint64Array(sim.state().buffer);
      lines.push(
        Array.from(bits, (b) => b.toString(16).padStart(16, "0")).join(" "),
      );
    }
  }
  return lines;
}

for (const name of [
  ...["reference-ev", "reference-cv", "kart-ev", "kart-cv"],
  ...["road-tarn", "road-bulwark", "road-perigee"],
]) {
  test(`${name}: 30 s of driving is bit for bit the same natively and in WASM`, () => {
    const file = path(`../../cars/${name}.json`);
    const native = execFileSync(
      "cargo",
      ["run", "-q", "-p", "outlap-physics", "--example", "trace", "--", file],
      { cwd: path("../.."), encoding: "utf8" },
    );
    const lines = native.trim().split("\n");
    assert.equal(lines.length, 30);
    assert.deepEqual(traceInWasm(readFileSync(file, "utf8")), lines);
  });
}
