/**
 * A car spec as JSON, in SI units. `crates/physics/src/spec.rs` describes the
 * fields and checks them, so this only names what the page itself touches.
 */
export interface CarSpec {
  name: string;
  class: "formula" | "kart" | "road";
  chassis: {
    mass: number;
    wheelbase: number;
    track_front: number;
    track_rear: number;
    cg_height: number;
    front_weight: number;
    /** Estimated by the physics where it is left out. */
    yaw_inertia?: number;
  };
  tyres: { radius: number; width: number };
  steering: { max_angle: number };
  powertrain: {
    type: "ev" | "cv";
    /** An engine has a gearbox and a final drive. A motor has one ratio. */
    gear_ratios?: number[];
    /** Left out of a car that can't reverse. */
    reverse_ratio?: number;
    final_drive?: number;
    gear_ratio?: number;
    /** The most the battery gives a motor, W. */
    power_limit?: number;
    /** Speed in rad/s and torque in N m. */
    torque_curve?: number[][];
  };
  /** Only for cars that carry a bottle of it. */
  nitro?: {
    /** Extra torque, as a share of what the engine gives without it. */
    boost: number;
    /** How long a full bottle lasts, s. */
    duration: number;
  };
}

/** Why the physics refused a spec. */
export interface SpecError {
  /** Such as "chassis.mass". */
  field: string;
  message: string;
  /** Lowest and highest value allowed, in SI units. */
  range: [number, number] | null;
}
