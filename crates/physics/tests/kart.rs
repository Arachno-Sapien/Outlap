//! What sets a kart apart: one solid rear axle, no suspension, and steering that
//! lifts the inside rear wheel.

mod common;

use common::{KART_CV, KART_EV, rolling, scripted_inputs, speed};
use outlap_physics::{Car, CarSpec, DT, Inputs, State};

const G: f64 = 9.81;

fn kart(json: &str, change: impl Fn(&mut CarSpec)) -> Car {
    let mut spec = CarSpec::from_json(json).unwrap();
    change(&mut spec);
    Car::new(spec).unwrap()
}

/// Held in a left-hand circle of this radius at this many g, until it settles.
fn cornering(car: &Car, radius: f64, g: f64) -> State {
    let target = (g * G * radius).sqrt();
    let mut state = rolling(target, car.spec().tyres.radius);
    state.position = [0.0, -radius];
    state.yaw_rate = target / radius;
    let (mut trim, mut gas) = (0.2_f64, 0.0_f64);
    for _ in 0..(12.0 / DT) as u32 {
        let [x, y] = state.position;
        let distance = (x * x + y * y).sqrt();
        let drift = (x * state.velocity[0] + y * state.velocity[1]) / distance;
        let (wide, slow) = (distance - radius, target - speed(&state));
        trim = (trim + 0.4 * wide * DT).clamp(-1.0, 1.0);
        gas = (gas + 0.6 * slow * DT).clamp(0.0, 1.0);
        let inputs = Inputs {
            throttle: gas + 0.5 * slow,
            steer: trim + 0.5 * wide + 0.3 * drift,
            gear: 3,
            ..Inputs::default()
        };
        state = car.step(&state, &inputs, DT);
    }
    let [x, y] = state.position;
    assert!(((x * x + y * y).sqrt() - radius).abs() < 0.5, "ran wide at {g} g");
    state
}

#[test]
fn both_rear_wheels_always_turn_together() {
    for json in [KART_EV, KART_CV] {
        let car = kart(json, |_| ());
        // From speed and from a standstill, with the wheel going from lock to lock.
        for start in [15.0, 0.0] {
            let mut state = rolling(start, car.spec().tyres.radius);
            for step in 0..4800 {
                state = car.step(&state, &scripted_inputs(step), DT);
                let [_, _, left, right] = state.wheel_speeds;
                assert_eq!(left, right, "step {step}");
            }
        }
    }
}

/// Loads from a published model of a 170 kg gearbox kart in a corner of 15 m:
/// purpl.app, "Inside Rear Wheel Lift in a Kart" (October 2026). In kg, for the
/// inside front, outside front, inside rear and outside rear. Theirs is a little
/// heavier on the right, so each axle is evened out here.
#[test]
fn loads_move_between_the_wheels_as_in_a_published_model() {
    let published = [
        (1.0, [25.0, 43.0, 20.0, 82.0]),
        (1.25, [20.0, 48.0, 15.0, 87.0]),
        (1.5, [15.0, 53.0, 11.0, 91.0]),
    ];
    let car = kart(KART_CV, |spec| {
        spec.chassis.mass = 170.25;
        spec.chassis.front_weight = 0.4;
        spec.chassis.wheelbase = 1.05;
        spec.chassis.cg_height = 0.25;
        // Even front and back, before what the steering does. Our own karts are
        // stiffer at the front, which suits a keyboard but isn't what this checks.
        spec.chassis.front_roll_stiffness = 0.5;
        (spec.chassis.track_front, spec.chassis.track_rear) = (1.12, 1.12);
        spec.chassis.yaw_inertia = Some(22.0);
        spec.tyres.friction = 2.2;
        spec.aero.downforce_area = 0.0;
    });
    for (g, wanted) in published {
        let state = cornering(&car, 15.0, g);
        let loads = state.wheels.map(|wheel| wheel.load / G);
        println!("{g} g: {loads:.0?} kg, published {wanted:.0?}");
        for (load, wanted) in loads.iter().zip(wanted) {
            assert!((load - wanted).abs() < 4.0, "{g} g: {loads:.1?}, not {wanted:?}");
        }
    }
}

/// The way to see it in the paddock: turn the wheel all the way and look back.
/// It can't come up all the way without cornering, because the front axle has
/// less weight on it to give than the rear.
#[test]
fn full_lock_lifts_the_inside_rear_wheel_at_walking_pace() {
    for json in [KART_EV, KART_CV] {
        let car = kart(json, |_| ());
        for (steer, inside, outside) in [(1.0, 2, 3), (-1.0, 3, 2)] {
            let mut state = rolling(1.5, car.spec().tyres.radius);
            for _ in 0..60 {
                state = car.step(&state, &Inputs { steer, ..Inputs::default() }, DT);
            }
            let [lifted, loaded] = [state.wheels[inside].load, state.wheels[outside].load];
            let chassis = &car.spec().chassis;
            let at_rest = chassis.mass * G * (1.0 - chassis.front_weight) / 2.0;
            assert!(lifted < 0.25 * at_rest, "{lifted:.0} N, and {at_rest:.0} N at rest");
            assert!(loaded > 1.7 * at_rest, "{loaded:.0} N, and {at_rest:.0} N at rest");
            let total: f64 = state.wheels.iter().map(|wheel| wheel.load).sum();
            assert!((total - car.spec().chassis.mass * G).abs() < 5.0, "{total}");
        }
    }
}

/// Without the lift, a solid axle fights every corner and pushes straight on.
#[test]
fn a_kart_turns_better_for_lifting_its_wheel() {
    // The same kart as a formula car with a locked differential, which has the
    // axle but not the lift.
    let turned = |json: &str, class| {
        let car = kart(json, |spec| spec.class = class);
        let mut state = rolling(9.0, car.spec().tyres.radius);
        for _ in 0..(0.8 / DT) as u32 {
            let inputs = Inputs { steer: 0.35, throttle: 0.35, gear: 2, ..Inputs::default() };
            state = car.step(&state, &inputs, DT);
        }
        state.heading
    };
    for json in [KART_EV, KART_CV] {
        use outlap_physics::Class::{Formula, Kart};
        let (lifting, flat) = (turned(json, Kart), turned(json, Formula));
        assert!(lifting > 1.03 * flat, "{lifting:.3} rad against {flat:.3}");
    }
}

/// Figures quoted for the real things: a 250 superkart reaches 60 mph in under
/// 3 s and 225 to 250 km/h, on about 95 hp and 218 kg with its driver.
#[test]
fn the_superkart_is_as_quick_as_they_say() {
    let car = kart(KART_CV, |_| ());
    let limit = 1414.0;
    let ratios = [2.25, 1.8, 1.48, 1.25, 1.09, 0.98].map(|ratio| ratio * 3.0);
    let (mut state, mut gear, mut throttle) = (State::default(), 1_u8, 1.0_f64);
    let mut to_60_mph = None;
    for step in 0..(60.0 / DT) as u32 {
        let slip = state.wheels[2].slip_ratio;
        throttle = (throttle + 0.5 * (0.12 - slip)).clamp(0.0, 1.0);
        let engine = state.wheel_speeds[2] * ratios[usize::from(gear) - 1];
        if engine > 0.96 * limit && gear < 6 && state.shift_timer == 0.0 {
            gear += 1;
        }
        state = car.step(&state, &Inputs { throttle, gear, ..Inputs::default() }, DT);
        if to_60_mph.is_none() && speed(&state) > 26.8 {
            to_60_mph = Some(f64::from(step) * DT);
        }
    }
    let top = speed(&state) * 3.6;
    println!("60 mph in {:.2} s, top speed {top:.0} km/h", to_60_mph.unwrap());
    assert!(to_60_mph.unwrap() < 3.0 && to_60_mph.unwrap() > 1.8, "{to_60_mph:?}");
    assert!((225.0..=250.0).contains(&top), "{top:.0} km/h");
}

/// A 10 kW kart, without the thrust of any fans, tops out at about 100 km/h.
#[test]
fn the_electric_kart_is_quick_off_the_line_and_runs_out_near_100() {
    let car = kart(KART_EV, |_| ());
    let mut state = State::default();
    let mut to_50 = None;
    for step in 0..(40.0 / DT) as u32 {
        state = car.step(&state, &Inputs { throttle: 1.0, gear: 1, ..Inputs::default() }, DT);
        if to_50.is_none() && speed(&state) > 50.0 / 3.6 {
            to_50 = Some(f64::from(step) * DT);
        }
    }
    let top = speed(&state) * 3.6;
    println!("50 km/h in {:.2} s, top speed {top:.0} km/h", to_50.unwrap());
    assert!(to_50.unwrap() < 3.0, "{to_50:?}");
    assert!((90.0..=110.0).contains(&top), "{top:.0} km/h");
}

#[test]
fn a_kart_stops_dead_and_stays_there() {
    for json in [KART_EV, KART_CV] {
        let car = kart(json, |_| ());
        let mut state = rolling(20.0, car.spec().tyres.radius);
        for _ in 0..(8.0 / DT) as u32 {
            state = car.step(&state, &Inputs { brake: 0.6, steer: 0.1, ..Inputs::default() }, DT);
        }
        assert_eq!((speed(&state), state.yaw_rate), (0.0, 0.0));
        let still = car.step(&state, &Inputs::default(), DT);
        assert_eq!((still.position, still.heading), (state.position, state.heading));
    }
}

#[test]
fn a_kart_slide_can_be_caught_by_letting_go() {
    for json in [KART_EV, KART_CV] {
        let car = kart(json, |_| ());
        let mut state = rolling(14.0, car.spec().tyres.radius);
        // The tail is out by 15 degrees and still going.
        state.heading = 0.26;
        state.yaw_rate = 0.6;
        for _ in 0..(3.0 / DT) as u32 {
            // At rest the hands let the front wheels follow the way it moves.
            let travel = libm::atan2(state.velocity[1], state.velocity[0]);
            let steer = (travel - state.heading) / car.spec().steering.max_angle;
            state = car.step(&state, &Inputs { steer, gear: 3, ..Inputs::default() }, DT);
        }
        let travel = libm::atan2(state.velocity[1], state.velocity[0]);
        assert!((travel - state.heading).abs() < 0.03 && state.yaw_rate.abs() < 0.1, "{state:?}");
    }
}
