//! Thin layer that lets the browser drive `outlap-physics`.

use outlap_physics::{Car, CarSpec, DT, Hull, Inputs, PEAK_SLIP, SpecError, State, Wall, on_grass};
use wasm_bindgen::prelude::*;

/// Checks a car spec. Returns nothing when it is fine, or a JSON object with
/// `field`, `message` and `range` when it isn't.
#[wasm_bindgen(js_name = checkSpec)]
pub fn check_spec(json: &str) -> Option<String> {
    Car::from_json(json).err().map(to_json)
}

/// Slip at which a tyre grips best, for the controls and the debug panel.
#[wasm_bindgen(js_name = peakSlip)]
pub fn peak_slip() -> f64 {
    PEAK_SLIP
}

/// One car being driven.
#[wasm_bindgen]
pub struct Sim {
    /// The car with none of its wheels on grass, then one, and so on to four.
    cars: Vec<Car>,
    on_grass: usize,
    hull: Hull,
    walls: Vec<Wall>,
    state: State,
}

#[wasm_bindgen]
impl Sim {
    /// Throws the same JSON that `checkSpec` returns if the spec is no good.
    #[wasm_bindgen(constructor)]
    pub fn new(json: &str) -> Result<Sim, String> {
        let spec = CarSpec::from_json(json).map_err(to_json)?;
        let cars = (0..=4)
            .map(|wheels| Car::new(on_grass(&spec, wheels)))
            .collect::<Result<_, _>>()
            .map_err(to_json)?;
        let hull = Hull { front: 0.0, back: 0.0, side: 0.0 };
        Ok(Self { cars, on_grass: 0, hull, walls: Vec::new(), state: State::default() })
    }

    /// Puts barriers round the car. `hull` is how far the car reaches forwards,
    /// back and to each side of its centre of gravity. Each wall is four
    /// numbers: x and y of one end, then of the other.
    #[wasm_bindgen(js_name = setWalls)]
    pub fn set_walls(&mut self, front: f64, back: f64, side: f64, walls: &[f64]) {
        self.hull = Hull { front, back, side };
        let (ends, _) = walls.as_chunks::<4>();
        self.walls = ends.iter().map(|&[a, b, c, d]| Wall { from: [a, b], to: [c, d] }).collect();
    }

    /// Says how many of the wheels are on grass from now on.
    #[wasm_bindgen(js_name = setOnGrass)]
    pub fn set_on_grass(&mut self, wheels: u8) {
        self.on_grass = usize::from(wheels.min(4));
    }

    /// Moves on by one fixed step of 1/240 s. `gear` is counted from 1, and -1 is
    /// reverse.
    pub fn step(&mut self, throttle: f64, brake: f64, steer: f64, gear: i8, nitro: bool) {
        let inputs = Inputs { throttle, brake, steer, gear, nitro };
        let car = &self.cars[self.on_grass];
        self.state = car.collide(&car.step(&self.state, &inputs, DT), &self.hull, &self.walls);
    }

    /// The whole state as numbers, in the order `State` declares them.
    pub fn state(&self) -> Vec<f64> {
        self.state.to_numbers()
    }
}

fn to_json(error: SpecError) -> String {
    serde_json::to_string(&error).expect("a SpecError is plain text and numbers")
}
