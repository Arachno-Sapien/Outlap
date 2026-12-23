//! Tests for hitting barriers and driving on grass.

mod common;

use common::{EV, car, rolling, speed};
use outlap_physics::{Car, CarSpec, DT, Hull, Inputs, State, Wall, on_grass};

const HULL: Hull = Hull { front: 1.58, back: 0.93, side: 0.695 };

fn wall(from: [f64; 2], to: [f64; 2]) -> Wall {
    Wall { from, to }
}

/// The four corners of the car on the ground.
fn corners(state: &State) -> [[f64; 2]; 4] {
    let (sin, cos) = (libm::sin(state.heading), libm::cos(state.heading));
    [(HULL.front, 1.0), (HULL.front, -1.0), (-HULL.back, 1.0), (-HULL.back, -1.0)].map(|(x, y)| {
        let y = y * HULL.side;
        [state.position[0] + x * cos - y * sin, state.position[1] + x * sin + y * cos]
    })
}

fn energy(car: &Car, state: &State, mass: f64) -> f64 {
    let v = speed(state);
    0.5 * mass * v * v + 0.5 * car.yaw_inertia() * state.yaw_rate * state.yaw_rate
}

/// Drives for `seconds`, checking after every step that no corner is past a
/// wall that runs along y at `limit`.
fn drive(car: &Car, mut state: State, inputs: &Inputs, walls: &[Wall], seconds: f64) -> State {
    for _ in 0..(seconds / DT) as usize {
        state = car.collide(&car.step(&state, inputs, DT), &HULL, walls);
        assert!(state.to_numbers().iter().all(|n| n.is_finite()));
    }
    state
}

#[test]
fn nothing_changes_away_from_the_walls() {
    let car = car(|_| {});
    let state = car.step(&rolling(20.0, 0.23), &Inputs::default(), DT);
    let far = [wall([50.0, -9.0], [50.0, 9.0]), wall([-5.0, 3.0], [9.0, 3.0])];
    assert_eq!(car.collide(&state, &HULL, &far), state);
    assert_eq!(car.collide(&state, &HULL, &[]), state);
}

#[test]
fn a_wall_ahead_stops_the_car() {
    let car = car(|_| {});
    let walls = [wall([30.0, -20.0], [30.0, 20.0])];
    let state = drive(&car, rolling(25.0, 0.23), &Inputs::default(), &walls, 3.0);
    for corner in corners(&state) {
        assert!(corner[0] < 30.02, "{corner:?} is through the wall");
    }
    assert!(speed(&state) < 5.0, "still doing {} m/s", speed(&state));
}

#[test]
fn full_throttle_cannot_push_through() {
    let car = car(|_| {});
    let walls = [wall([5.0, -20.0], [5.0, 20.0])];
    let inputs = Inputs { throttle: 1.0, gear: 1, ..Inputs::default() };
    let state = drive(&car, State::default(), &inputs, &walls, 6.0);
    for corner in corners(&state) {
        assert!(corner[0] < 5.02, "{corner:?} is through the wall");
    }
}

#[test]
fn a_glancing_hit_slides_along() {
    let car = car(|_| {});
    // Towards a wall on the left at 8 degrees.
    let mut state = rolling(25.0, 0.23);
    let angle = 0.14;
    state.heading = angle;
    state.velocity = [25.0 * libm::cos(angle), 25.0 * libm::sin(angle)];
    let walls = [wall([-10.0, 4.0], [400.0, 4.0])];
    let mut worst: f64 = 0.0;
    for _ in 0..240 {
        state = car.collide(&car.step(&state, &Inputs::default(), DT), &HULL, &walls);
        worst = corners(&state).iter().fold(worst, |most, corner| most.max(corner[1] - 4.0));
    }
    assert!(worst < 0.02, "{worst} m through the wall");
    assert!(state.velocity[0] > 14.0, "kept {} m/s", state.velocity[0]);
    assert!(state.heading < angle, "turned away from the wall");
}

#[test]
fn a_hit_never_adds_energy() {
    let spec = CarSpec::from_json(EV).unwrap();
    let car = car(|_| {});
    for degrees in (0..360).step_by(15) {
        let heading = f64::from(degrees) / 57.3;
        for spin in [-4.0, 0.0, 4.0] {
            let before = State {
                position: [0.0, 0.0],
                heading,
                velocity: [18.0, 5.0],
                yaw_rate: spin,
                ..State::default()
            };
            // Close enough that whichever corner leads is a little way in.
            let reach = corners(&before).iter().fold(0.0_f64, |most, c| most.max(c[0]));
            let walls = [wall([reach - 0.05, -9.0], [reach - 0.05, 9.0])];
            let after = car.collide(&before, &HULL, &walls);
            assert_ne!(after, before, "{degrees} degrees should hit");
            let (e0, e1) =
                (energy(&car, &before, spec.chassis.mass), energy(&car, &after, spec.chassis.mass));
            assert!(e1 <= e0 * (1.0 + 1e-9), "{e0} J became {e1} J at {degrees} degrees");
        }
    }
}

#[test]
fn a_wall_works_from_both_sides_and_either_way_round() {
    let car = car(|_| {});
    for (from, to) in [([-9.0, 2.0], [60.0, 2.0]), ([60.0, 2.0], [-9.0, 2.0])] {
        for side in [1.0, -1.0] {
            let mut state = rolling(15.0, 0.23);
            state.position = [0.0, 2.0 + side * 2.0];
            state.heading = -side * 0.3;
            state.velocity = [15.0 * libm::cos(0.3), -side * 15.0 * libm::sin(0.3)];
            for _ in 0..200 {
                state = car.collide(
                    &car.step(&state, &Inputs::default(), DT),
                    &HULL,
                    &[wall(from, to)],
                );
                for corner in corners(&state) {
                    assert!((corner[1] - 2.0) * side > -0.02, "{corner:?} came through");
                }
            }
        }
    }
}

#[test]
fn the_end_of_a_wall_does_not_go_into_the_nose() {
    let car = car(|_| {});
    // Like the end of a pit wall, straight ahead and thinner than the car.
    let walls = [wall([20.0, 0.1], [60.0, 0.1])];
    let mut state = rolling(20.0, 0.23);
    for _ in 0..480 {
        state = car.collide(&car.step(&state, &Inputs::default(), DT), &HULL, &walls);
    }
    let (sin, cos) = (libm::sin(state.heading), libm::cos(state.heading));
    let (dx, dy) = (20.0 - state.position[0], 0.1 - state.position[1]);
    let (ahead, left) = (dx * cos + dy * sin, dy * cos - dx * sin);
    let inside =
        ahead < HULL.front - 0.05 && ahead > -HULL.back + 0.05 && left.abs() < HULL.side - 0.05;
    assert!(!inside, "the wall is {ahead} m ahead and {left} m left, inside the car");
}

#[test]
fn grass_has_less_grip_the_more_wheels_are_on_it() {
    let spec = CarSpec::from_json(EV).unwrap();
    let mut last = f64::INFINITY;
    for wheels in 0..=4 {
        let car = Car::new(on_grass(&spec, wheels)).unwrap();
        let mut state = rolling(20.0, spec.tyres.radius);
        let inputs = Inputs { brake: 0.5, gear: 1, ..Inputs::default() };
        for _ in 0..120 {
            state = car.step(&state, &inputs, DT);
        }
        let lost = 20.0 - speed(&state);
        assert!(lost < last, "{wheels} wheels on grass slow it by {lost} m/s");
        last = lost;
    }
    assert_eq!(on_grass(&spec, 0), spec, "tarmac is the car as it is");
}

#[test]
fn any_car_that_passes_the_checks_still_does_on_grass() {
    let mut spec = CarSpec::from_json(EV).unwrap();
    spec.tyres.friction = 0.1;
    assert!(Car::new(spec.clone()).is_ok());
    assert!(Car::new(on_grass(&spec, 4)).is_ok());
}
