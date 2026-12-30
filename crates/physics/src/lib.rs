//! Vehicle physics for Outlap.
//!
//! ```text
//! let car = Car::from_json(json)?;                  // checks the spec
//! state = car.step(&state, &inputs, DT);            // 240 times a second
//! ```
//!
//! Start reading at `car.rs`, which has the equations of motion. `tyre.rs` has
//! the grip, `powertrain.rs` the drive torque and `spec.rs` the numbers that
//! describe a car. `surroundings.rs` has barriers and grass.
#![forbid(unsafe_code)]

mod car;
mod powertrain;
mod spec;
mod surroundings;
mod tyre;

pub use car::{Car, DT, Inputs, NITRO_REFILL, State, Wheel};
pub use spec::*;
pub use surroundings::{Hull, Wall, on_grass};
pub use tyre::PEAK_SLIP;
