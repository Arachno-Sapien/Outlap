// Tests for the models of the three road cars.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Box3, type Mesh, type Object3D, Vector3 } from "three";
import { fitModel, readModel, WHEELS } from "../src/car.ts";
import { boxOf } from "../src/run.ts";
import { ROAD_CARS } from "./drive.ts";

const FILES = ["road-tarn", "road-bulwark", "road-perigee"];

for (const [index, name] of FILES.entries()) {
  const spec = ROAD_CARS[index];
  assert.ok(spec);
  const load = () =>
    readFileSync(new URL(`../../assets/cars/${name}.glb`, import.meta.url));
  const read = () => readModel(new Uint8Array(load()).buffer);
  const boundsOf = (part: Object3D) => new Box3().setFromObject(part);

  test(`${name}: the wheels are where the physics has them`, async () => {
    const model = await read();
    const { wheelbase, track_front, track_rear } = spec.chassis;
    const wanted = [
      [track_front / 2, wheelbase / 2],
      [-track_front / 2, wheelbase / 2],
      [track_rear / 2, -wheelbase / 2],
      [-track_rear / 2, -wheelbase / 2],
    ];
    for (const [i, corner] of WHEELS.entries()) {
      const wheel = model.getObjectByName(corner);
      assert.ok(wheel, corner);
      // glTF has x to the left, y up and z forward.
      const { x, y, z } = wheel.getWorldPosition(new Vector3());
      const [across, along] = wanted[i] as [number, number];
      assert.ok(Math.abs(x - across) < 1e-4 && Math.abs(z - along) < 1e-4);
      assert.ok(Math.abs(y - spec.tyres.radius) < 1e-4);
      const { min, max } = boundsOf(wheel);
      assert.ok(Math.abs(max.y - min.y - 2 * spec.tyres.radius) < 0.004);
      assert.ok(Math.abs(max.x - min.x - spec.tyres.width) < 0.004);
    }
  });

  test(`${name}: the body fits the box that hits cones and walls`, async () => {
    const body = (await read()).getObjectByName("Body");
    assert.ok(body);
    const { front, back, side } = boxOf(spec);
    // The physics measures from the centre of gravity, the model from halfway
    // between the axles.
    const middle = spec.chassis.wheelbase * (0.5 - spec.chassis.front_weight);
    const { min, max } = boundsOf(body);
    assert.ok(max.z + middle <= front + 0.01, `nose at ${max.z}`);
    assert.ok(max.z + middle >= front - 0.12, `nose at ${max.z}`);
    // A wing can hang over the back.
    assert.ok(min.z + middle >= -back - 0.2, `tail at ${min.z}`);
    assert.ok(min.z + middle <= -back + 0.12, `tail at ${min.z}`);
    // Mirrors stand out a little.
    assert.ok(max.x <= side + 0.12 && min.x >= -side - 0.12, `side ${max.x}`);
    assert.ok(min.y > 0.05, `${min.y} above the ground`);
    assert.ok(max.y > 1 && max.y < 1.45, `${max.y} high`);
  });

  test(`${name}: it has everything that moves, and the driver holds on`, async () => {
    const { arms, eyes, steeringWheel } = fitModel(await read(), spec);
    assert.equal(arms.length, 2);
    for (const { length } of arms) assert.ok(length > 0.2 && length < 0.5);
    const seen = eyes.getWorldPosition(new Vector3());
    const wheel = steeringWheel.getWorldPosition(new Vector3());
    const reach = seen.distanceTo(wheel);
    assert.ok(reach > 0.35 && reach < 0.65, `${reach} m from the eyes`);
  });

  test(`${name}: it is light enough for a weak laptop, and can be painted`, async () => {
    const colours = new Set<string>();
    let triangles = 0;
    (await read()).traverse((part) => {
      const { isMesh, geometry, material } = part as Mesh;
      if (!isMesh) return;
      triangles += (geometry.index?.count ?? 0) / 3;
      colours.add((material as { name: string }).name);
    });
    // Closed bodies, windows and a whole cabin need more than the formula car's
    // 60,000. A car that a player brings may have 120,000.
    assert.ok(triangles < 110_000, `${triangles} triangles`);
    assert.ok(load().byteLength < 3_500_000, `${load().byteLength} bytes`);
    for (const paint of ["crimson", "chalk", "marking"]) {
      assert.ok(colours.has(paint), paint);
    }
  });
}
