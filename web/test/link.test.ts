// Tests for links that carry a car and a track.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromLink, isLink, toLink } from "../src/link.ts";
import type { OwnTrack } from "../src/own-tracks.ts";
import type { CarSpec } from "../src/spec.ts";
import { FIRST_CAR, STOCK_CARS, stockFor } from "../src/stock-cars.ts";
import { checkSpec } from "../src/wasm/outlap_wasm.js";
import { seeded, spec } from "./drive.ts";

const { look: USUAL_LOOK } = FIRST_CAR;
const PAGE = "https://example.com/game/";
const isValid = (value: unknown) =>
  checkSpec(JSON.stringify(value) ?? "null") === undefined;
const hashOf = (link: string | undefined) => {
  assert.ok(link);
  assert.ok(link.startsWith(`${PAGE}#`));
  return link.slice(PAGE.length);
};
const drawing: OwnTrack = {
  kind: "drawing",
  name: "Köln – 東京 <b>",
  width: 4.5,
  isLoop: true,
  corners: Array.from({ length: 9 }, (_, i) => ({
    x: Math.round(120 + 90 * Math.cos((2 * Math.PI * i) / 9)),
    y: Math.round(75 + 60 * Math.sin((2 * Math.PI * i) / 9)),
  })),
  slaloms: [2],
};

test("a link brings back what was put in it, and stays short", async () => {
  const mine = { ...spec, name: "Low & light" };
  for (const track of [undefined, "kari", drawing]) {
    const link = await toLink({ spec: mine, look: USUAL_LOOK, track }, PAGE);
    assert.ok((link?.length ?? 9e9) < 1500, `${link?.length} letters`);
    // Nothing in it that a chat app would trip over.
    assert.match(hashOf(link), /^#take=1\.[\w-]+$/);
    assert.ok(isLink(hashOf(link)));
    assert.deepEqual(await fromLink(hashOf(link), isValid), {
      ...{ spec: mine, look: USUAL_LOOK, track },
    });
  }
});

test("a track with too many cones doesn't go in a link", async () => {
  const random = seeded(4);
  const line = () =>
    `blue,${(random() * 900).toFixed(4)},${(random() * 900).toFixed(4)}`;
  const text = Array.from({ length: 2500 }, line).join("\n");
  const track: OwnTrack = { kind: "cones", name: "Big", text };
  assert.equal(
    await toLink({ spec, look: USUAL_LOOK, track }, PAGE),
    undefined,
  );
});

test("a broken or made-up link brings nothing", async () => {
  const good = hashOf(await toLink({ spec, look: USUAL_LOOK }, PAGE));
  const pack = async (value: unknown) =>
    hashOf(await toLink(value as Parameters<typeof toLink>[0], PAGE));
  const heavy = { ...spec, chassis: { ...spec.chassis, mass: 1e9 } };
  for (const bad of [
    "",
    "#home",
    "#take=1.",
    "#take=1.!!!",
    good.slice(0, -40),
    good.replace("1.", "2."),
    await pack({ spec: heavy, look: USUAL_LOOK }),
    await pack({ spec, look: { ...USUAL_LOOK, body: "url(x)" } }),
    await pack({ spec, look: USUAL_LOOK, track: { kind: "drawing" } }),
    await pack({ spec, look: USUAL_LOOK, track: 7 }),
    await pack({}),
    // It would hold up the game for a long time to lay this one out.
    await pack({
      spec,
      look: USUAL_LOOK,
      track: {
        ...drawing,
        slaloms: [],
        corners: Array.from({ length: 100 }, (_, i) => ({
          x: i % 2 ? 1000 : -1000,
          y: 20 * i - 1000,
        })),
      },
    }),
  ]) {
    assert.equal(await fromLink(bad, isValid), undefined, bad.slice(0, 40));
  }
});

test("a short link can't unpack into something enormous", async () => {
  // 60 MB of the same letter packs down to almost nothing.
  const stream = new Blob(["a".repeat(60_000_000)])
    .stream()
    .pipeThrough(new CompressionStream("deflate-raw"));
  const packed = Buffer.from(await new Response(stream).arrayBuffer());
  const hash = `#take=1.${packed.toString("base64url")}`;
  const before = process.memoryUsage().arrayBuffers;
  assert.equal(await fromLink(hash, isValid), undefined);
  assert.ok(process.memoryUsage().arrayBuffers - before < 20_000_000);
});

test("a link says which car it is for, whatever was changed on it", async () => {
  for (const car of STOCK_CARS) {
    for (const kind of car.kinds) {
      // Nothing about it still looks like the car it started from.
      const mine: CarSpec = {
        ...car.usual[kind],
        name: "Mine",
        chassis: {
          ...spec.chassis,
          mass: 1111,
          wheelbase: 2.55,
        },
      };
      const shared = { spec: mine, look: car.look, car: car.id };
      const link = await toLink(shared, PAGE);
      const back = await fromLink(hashOf(link), isValid);
      assert.deepEqual(back, { ...shared, track: undefined });
      assert.equal(stockFor(mine, back?.car), car, car.name);
    }
  }
});

test("a link from before the road cars still opens the car it was for", async () => {
  // Made by the version that was online then, from a superkart.
  const old =
    "#take=1.RVLBruIwDPyVld_VqpK2AV4_Y68IVaZ1waIkrBNgq6f--yotsJfIHo-dyTg_EG_cQfMDD9YowUNjETxdGRr4TeKnXz1NgNCNFCM0cCFNOT1TjBJz43UplJVBeJ6ZxyNFhsYW1iEkpe7SDhp8WqDyDSmTvkndqT2znM4JGlOUG4SF3z4_WF0iTPRsxbMmIWiq-k3SMI5tTDIMnrMMU2w3M0KalBdxXbjewt33_5Ur9XJfmLZGeEqfzkuyyyOlS6sHxQ5hDNS3kX2UJA9J00IrZwRiDXl4r3RqSZlyJWvqw9MPQTv-oNu30E9pfdCMcFS68MvBv-2r5kpj3i1HoUWnczNCTMwq_vTmkz-N66wZoZdhYGWfhMZMGEN3gcbOCLfwZE1K4jOeplvea_cAhBT0z53b7q4Phma_t6beYr094N5aY9CZJdoZdK5wOS7dFt1mjavKoKtyVNsaq93hgHBi0lYpSYjQ7MuidJhttEWdjyUz32iK790BYRBPY9ur5MsrBB4G6YR9t7j8Xc1z9j9csupj6Cdo4MuW9eboIHuhcsvWwddQDZYJEHpOJOOKDRuyFcyvv7auXmD-Bw";
  const back = await fromLink(old, isValid);
  assert.ok(back);
  assert.equal(back.spec.name, "Rainy day");
  assert.equal(back.track, "kari");
  assert.ok(!("car" in back));
  assert.equal(stockFor(back.spec, back.car).id, "superkart");
});

test("a link for a car that isn't one of ours brings nothing", async () => {
  const pack = async (car: unknown) =>
    hashOf(
      await toLink(
        { spec, look: USUAL_LOOK, car } as Parameters<typeof toLink>[0],
        PAGE,
      ),
    );
  for (const car of ["", "Tarn", "__proto__", 3, null, ["tarn"], {}]) {
    assert.equal(await fromLink(await pack(car), isValid), undefined);
  }
  // One of ours, but not one that this set-up can be for. It opens, and the
  // set-up goes with a car of its own kind.
  const back = await fromLink(await pack("tarn"), isValid);
  assert.ok(back);
  assert.equal(stockFor(back.spec, back.car), FIRST_CAR);
});
