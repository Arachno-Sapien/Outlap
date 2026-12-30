//! Prints the state of a scripted drive as raw bits, for `web/test/same-bits.test.ts`
//! to compare with the same drive in WASM. The script is repeated there, so change
//! both together. It uses whole numbers so that both get exactly the same inputs.

use outlap_physics::{Car, DT, Hull, Inputs, State, Wall};

fn main() {
    let path = std::env::args().nth(1).expect("usage: trace <car.json>");
    let car = Car::from_json(&std::fs::read_to_string(path).expect("car file")).expect("valid car");
    // A yard that is too small for the drive, so that the car hits its walls.
    let hull = Hull { front: 1.5, back: 1.0, side: 0.75 };
    let yard = [[-20.0, -20.0], [40.0, -20.0], [40.0, 20.0], [-20.0, 20.0]];
    let walls: Vec<Wall> = (0..4).map(|i| Wall { from: yard[i], to: yard[(i + 1) % 4] }).collect();
    let mut state = State::default();
    for step in 0..7200_u32 {
        let wave = |period: u32| f64::from(step % period) / f64::from(period);
        let inputs = Inputs {
            throttle: if step % 700 < 450 { wave(350) } else { 0.0 },
            brake: if step % 700 >= 550 { wave(150) } else { 0.0 },
            steer: 2.0 * wave(433) - 1.0,
            // From reverse, through none at all, to sixth.
            gear: (step / 500 % 8) as i8 - 1,
            nitro: step % 900 < 200,
        };
        state = car.collide(&car.step(&state, &inputs, DT), &hull, &walls);
        if step % 240 == 239 {
            let bits: Vec<String> =
                state.to_numbers().iter().map(|n| format!("{:016x}", n.to_bits())).collect();
            println!("{}", bits.join(" "));
        }
    }
}
