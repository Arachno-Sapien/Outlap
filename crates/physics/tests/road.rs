//! What sets a road car apart: a reverse gear, nitro, and a lot more weight.

mod common;

use common::{CV, KART_CV, ROAD_CARS, rolling, speed};
use outlap_physics::{Car, CarSpec, DT, Inputs, NITRO_REFILL, State};

fn road(json: &str, change: impl Fn(&mut CarSpec)) -> Car {
    let mut spec = CarSpec::from_json(json).unwrap();
    change(&mut spec);
    Car::new(spec).unwrap()
}

/// Holds the same controls for this long.
fn hold(car: &Car, mut state: State, inputs: Inputs, seconds: f64) -> State {
    for _ in 0..(seconds / DT).round() as u32 {
        state = car.step(&state, &inputs, DT);
    }
    state
}

const REVERSE: Inputs = Inputs { throttle: 0.3, brake: 0.0, steer: 0.0, gear: -1, nitro: false };

#[test]
fn reverse_drives_backwards_up_to_the_rev_limit() {
    for json in ROAD_CARS {
        let car = road(json, |_| ());
        let state = hold(&car, State::default(), REVERSE, 1.5);
        assert_eq!(state.gear, -1);
        assert!(state.velocity[0] < -2.0, "{:?}", state.velocity);
        assert!(state.position[1].abs() < 1e-6 && state.heading.abs() < 1e-6, "straight back");

        let flat_out = Inputs { throttle: 1.0, ..REVERSE };
        let state = hold(&car, state, flat_out, 20.0);
        let limit = -car.spec().powertrain.axle_speed_limit(-1);
        for wheel in &state.wheel_speeds[2..] {
            assert!((limit * 1.001..0.9 * limit).contains(wheel), "{wheel} against {limit}");
        }
    }
}

#[test]
fn brakes_stop_a_car_that_is_reversing_and_hold_it() {
    for json in ROAD_CARS {
        let car = road(json, |_| ());
        let state = hold(&car, State::default(), REVERSE, 3.0);
        let stopped = hold(&car, state, Inputs { throttle: 0.0, brake: 1.0, ..REVERSE }, 3.0);
        assert!(speed(&stopped) < 1e-6, "{}", speed(&stopped));
    }
}

/// Real gearboxes lock reverse out while the car is rolling.
#[test]
fn going_in_or_out_of_reverse_waits_until_the_car_has_almost_stopped() {
    let car = road(ROAD_CARS[1], |_| ());
    let radius = car.spec().tyres.radius;
    let coasting = Inputs { gear: -1, ..Inputs::default() };
    let mut state = State { gear: 3, ..rolling(20.0, radius) };
    state = hold(&car, state, coasting, 0.5);
    assert_eq!(state.gear, 3, "still rolling forwards");
    state = hold(&car, state, Inputs { brake: 1.0, ..coasting }, 3.0);
    assert_eq!(state.gear, -1);

    let mut state = State { gear: -1, ..rolling(-8.0, radius) };
    state = hold(&car, state, Inputs { gear: 1, ..Inputs::default() }, 0.2);
    assert_eq!(state.gear, -1, "still rolling backwards");
    state = hold(&car, state, Inputs { gear: 1, brake: 1.0, ..Inputs::default() }, 3.0);
    assert_eq!(state.gear, 1);
}

/// The event rules ban it for these, so their specs have no ratio for it.
#[test]
fn a_car_without_reverse_stays_in_first() {
    for json in [CV, KART_CV] {
        let state = hold(&road(json, |_| ()), State::default(), REVERSE, 1.0);
        assert_eq!(state.gear, 1);
        assert!(state.velocity[0] > 0.0);
    }
}

const FLAT_OUT: Inputs = Inputs { throttle: 1.0, brake: 0.0, steer: 0.0, gear: 4, nitro: false };
const NITRO: Inputs = Inputs { nitro: true, ..FLAT_OUT };

/// Fast enough in fourth for the tyres to take all of it.
fn at_speed(car: &Car) -> State {
    State { gear: 4, ..rolling(45.0, car.spec().tyres.radius) }
}

#[test]
fn nitro_adds_its_share_of_the_engines_push() {
    for json in ROAD_CARS {
        let car = road(json, |_| ());
        // Without drag or rolling resistance to blur it, push is mass times
        // acceleration, less what goes into spinning up the wheels.
        let push = |inputs| {
            let state = hold(&car, at_speed(&car), inputs, 0.3);
            let drag = 0.5 * 1.2 * car.spec().aero.drag_area * speed(&state) * speed(&state);
            state.acceleration[0] * car.spec().chassis.mass + drag
        };
        let boost = car.spec().nitro.as_ref().unwrap().boost;
        let gain = push(NITRO) / push(FLAT_OUT) - 1.0;
        assert!((gain - boost).abs() < 0.15 * boost, "{gain:.3}, not {boost}");
    }
}

#[test]
fn a_bottle_lasts_as_long_as_it_says_and_fills_up_once_let_go() {
    let car = road(ROAD_CARS[0], |_| ());
    let duration = car.spec().nitro.as_ref().unwrap().duration;
    let start = at_speed(&car);
    assert_eq!(start.nitro, 1.0, "full to begin with");
    let half = hold(&car, start, NITRO, duration / 2.0);
    assert!((half.nitro - 0.5).abs() < 0.01, "{}", half.nitro);

    // Held on past the end it stays empty, and doesn't stutter.
    let empty = hold(&car, half, NITRO, duration);
    assert_eq!(empty.nitro, 0.0);
    let with = car.step(&empty, &NITRO, DT);
    let without = car.step(&empty, &FLAT_OUT, DT);
    assert_eq!(with.velocity, without.velocity);

    let filled = hold(&car, empty, Inputs::default(), NITRO_REFILL / 2.0);
    assert!((filled.nitro - 0.5).abs() < 0.01, "{}", filled.nitro);
    assert_eq!(hold(&car, filled, Inputs::default(), NITRO_REFILL).nitro, 1.0);
}

#[test]
fn nitro_is_not_wasted_off_the_throttle_or_in_reverse() {
    let car = road(ROAD_CARS[0], |_| ());
    let coasting = hold(&car, at_speed(&car), Inputs { throttle: 0.0, ..NITRO }, 1.0);
    assert_eq!(coasting.nitro, 1.0);
    let back = hold(&car, State::default(), Inputs { nitro: true, ..REVERSE }, 1.0);
    assert_eq!(back.nitro, 1.0);
}

#[test]
fn a_car_without_nitro_takes_no_notice_of_the_button() {
    let car = road(ROAD_CARS[2], |spec| spec.nitro = None);
    let start = at_speed(&car);
    assert_eq!(hold(&car, start, NITRO, 2.0), hold(&car, start, FLAT_OUT, 2.0));
}

/// The best a launch can be: throttle held where the tyres pull hardest, and a
/// gear change just before the rev limit.
fn time_to(car: &Car, target: f64) -> f64 {
    let (mut state, mut gear, mut throttle) = (State::default(), 1_i8, 1.0_f64);
    let last = car.spec().powertrain.gear_count() as i8;
    for step in 1..=(60.0 / DT) as u32 {
        let slip = state.wheels[2].slip_ratio.max(state.wheels[3].slip_ratio);
        throttle = (throttle + 0.5 * (0.12 - slip)).clamp(0.0, 1.0);
        let limit = car.spec().powertrain.axle_speed_limit(gear);
        if state.wheel_speeds[2] > 0.96 * limit && gear < last && state.shift_timer == 0.0 {
            gear += 1;
        }
        state = car.step(&state, &Inputs { throttle, gear, ..Inputs::default() }, DT);
        if speed(&state) >= target {
            return f64::from(step) * DT;
        }
    }
    f64::INFINITY
}

/// By hand. The rear tyres carry r + h/L * a/g of the weight, so with friction m
/// the most a car can pull is m r / (1 - m h/L) g: about 1.0 to 1.2 g for these
/// three. That is 2.4 to 2.9 s to 100 km/h, and more with the gear changes, the
/// wheels to spin up and the tyres short of their best. From there on power
/// over weight decides, so the lightest is no longer the quickest.
#[test]
fn road_cars_launch_as_hard_as_their_tyres_allow() {
    let to_100: Vec<f64> =
        ROAD_CARS.iter().map(|json| time_to(&road(json, |_| ()), 100.0 / 3.6)).collect();
    for time in &to_100 {
        assert!((2.4..3.6).contains(time), "0 to 100 km/h in {to_100:?}");
    }
    let to_250: Vec<f64> =
        ROAD_CARS.iter().map(|json| time_to(&road(json, |_| ()), 250.0 / 3.6)).collect();
    assert!(to_250[2] < to_250[1] && to_250[1] < to_250[0], "0 to 250 km/h in {to_250:?}");
}

#[test]
fn road_cars_stand_still_without_shaking() {
    for json in ROAD_CARS {
        let state = hold(&road(json, |_| ()), State::default(), Inputs::default(), 10.0);
        assert_eq!((state.position, state.heading), ([0.0; 2], 0.0));
    }
}
