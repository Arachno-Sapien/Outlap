// The parts of meshoptimizer's triangle reducer used here. It comes with
// three.js, but without types.
declare module "three/addons/libs/meshopt_simplifier.module.js" {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Numbers the vertices that are used, and says how many there are. */
    generatePositionRemap(positions: Float32Array, stride: number): Uint32Array;
    simplify(
      index: Uint32Array,
      positions: Float32Array,
      stride: number,
      targetIndexCount: number,
      targetError: number,
      flags?: string[],
    ): [index: Uint32Array, error: number];
    simplifyWithAttributes(
      index: Uint32Array,
      positions: Float32Array,
      stride: number,
      attributes: Float32Array,
      attributeStride: number,
      weights: number[],
      lock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
      flags?: string[],
    ): [index: Uint32Array, error: number];
  };
}
