//! What is round the car: barriers and grass.
//!
//! These work beside `Car::step` and not inside it. A step moves the car as if
//! it were alone, and `Car::collide` then takes it back out of any barrier.

use crate::{Car, CarSpec, State};

/// How much of the speed into a barrier comes back out. Tyre walls and guard
/// rails are there to swallow it.
const BOUNCE: f64 = 0.15;
/// Friction between the bodywork and a barrier.
const SCRAPE: f64 = 0.35;
/// A corner further past a wall than this is on the other side for a reason,
/// such as going round its end, m.
const DEEPEST: f64 = 1.0;
/// Share of the grip that is left with all four wheels on dry grass.
const GRASS: f64 = 0.55;

/// A straight piece of barrier, seen from above. It has no thickness and works
/// from both sides.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wall {
    pub from: [f64; 2],
    pub to: [f64; 2],
}

/// The box round the car, as distances from its centre of gravity, m.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hull {
    pub front: f64,
    pub back: f64,
    pub side: f64,
}

/// Where the car touches a barrier.
struct Contact {
    /// From the centre of gravity to the place that touches, m.
    arm: [f64; 2],
    /// Straight out of the barrier, towards the car. One metre long.
    normal: [f64; 2],
    depth: f64,
}

/// The same car with this many of its wheels on grass. Grip goes down for the
/// whole car at once, so it doesn't pull to one side as a real one would.
pub fn on_grass(spec: &CarSpec, wheels: u8) -> CarSpec {
    let mut spec = spec.clone();
    let share = f64::from(wheels.min(4)) / 4.0;
    if share > 0.0 {
        // 0.1 is the least the checks allow.
        spec.tyres.friction = (spec.tyres.friction * (1.0 - share * (1.0 - GRASS))).max(0.1);
    }
    spec
}

impl Car {
    /// Takes the car back out of any wall it has gone into, with the knock that
    /// comes with it. Away from the walls the state comes back untouched.
    pub fn collide(&self, state: &State, hull: &Hull, walls: &[Wall]) -> State {
        let mut state = *state;
        let reach = {
            let long = hull.front.max(hull.back);
            (long * long + hull.side * hull.side).sqrt()
        };
        for wall in walls {
            if distance_to(wall, state.position) > reach {
                continue;
            }
            // Two corners can touch at once, and taking one out can leave the
            // other in, so look again after each.
            for _ in 0..3 {
                let Some(contact) = deepest(&state, hull, wall) else { break };
                self.knock(&mut state, &contact);
            }
        }
        state
    }

    /// Pushes the car out and changes its speed as a rigid body hit at one point.
    fn knock(&self, state: &mut State, contact: &Contact) {
        let Contact { arm, normal, depth } = contact;
        state.position[0] += normal[0] * depth;
        state.position[1] += normal[1] * depth;
        // The place that touches moves with the car and also turns round it.
        let moving = [
            state.velocity[0] - state.yaw_rate * arm[1],
            state.velocity[1] + state.yaw_rate * arm[0],
        ];
        let into = dot(moving, *normal);
        if into >= 0.0 {
            return;
        }
        let mass = self.spec().chassis.mass;
        // An impulse j along d changes the speed of that place along d by
        // j (1/m + (r x d)^2 / I), so this is how heavy the car feels there.
        let feels = |along: [f64; 2]| {
            let twist = cross(*arm, along);
            1.0 / (1.0 / mass + twist * twist / self.yaw_inertia())
        };
        let push = -(1.0 + BOUNCE) * into * feels(*normal);
        let along = [-normal[1], normal[0]];
        let sliding = dot(moving, along);
        // Friction slows the sliding, and can stop it but not turn it round.
        let drag = -(sliding * feels(along)).clamp(-SCRAPE * push, SCRAPE * push);
        for axis in 0..2 {
            state.velocity[axis] += (normal[axis] * push + along[axis] * drag) / mass;
        }
        state.yaw_rate +=
            (cross(*arm, *normal) * push + cross(*arm, along) * drag) / self.yaw_inertia();
    }
}

/// The place where the car is furthest into this wall, if it is.
fn deepest(state: &State, hull: &Hull, wall: &Wall) -> Option<Contact> {
    let (sin, cos) = (libm::sin(state.heading), libm::cos(state.heading));
    let ends = [minus(wall.from, state.position), minus(wall.to, state.position)];
    let along = minus(wall.to, wall.from);
    let length = dot(along, along).sqrt();
    if length == 0.0 {
        return None;
    }
    let along = [along[0] / length, along[1] / length];
    // Out of the wall is the side that the middle of the car is on.
    let mut normal = [-along[1], along[0]];
    if dot(ends[0], normal) > 0.0 {
        normal = [-normal[0], -normal[1]];
    }

    let mut worst: Option<Contact> = None;
    let mut keep = |contact: Contact| {
        if worst.as_ref().is_none_or(|other| contact.depth > other.depth) {
            worst = Some(contact);
        }
    };
    // A corner of the car through the wall.
    for (x, y) in [
        (hull.front, hull.side),
        (hull.front, -hull.side),
        (-hull.back, hull.side),
        (-hull.back, -hull.side),
    ] {
        let arm = [x * cos - y * sin, x * sin + y * cos];
        let from = minus(arm, ends[0]);
        let (depth, place) = (-dot(from, normal), dot(from, along));
        if depth > 0.0 && depth < DEEPEST && (0.0..=length).contains(&place) {
            keep(Contact { arm, normal, depth });
        }
    }
    // An end of the wall through the side of the car.
    for end in ends {
        let (ahead, left) = (end[0] * cos + end[1] * sin, end[1] * cos - end[0] * sin);
        // Which side of the car it is nearest to, and the way out of there.
        let (depth, out) = [
            (hull.front - ahead, [1.0, 0.0]),
            (hull.back + ahead, [-1.0, 0.0]),
            (hull.side - left, [0.0, 1.0]),
            (hull.side + left, [0.0, -1.0]),
        ]
        .into_iter()
        .fold((f64::INFINITY, [0.0, 0.0]), |best, side| if side.0 < best.0 { side } else { best });
        if depth > 0.0 {
            // The car has to move the other way.
            let normal = [-(out[0] * cos - out[1] * sin), -(out[0] * sin + out[1] * cos)];
            keep(Contact { arm: end, normal, depth });
        }
    }
    worst
}

fn distance_to(wall: &Wall, point: [f64; 2]) -> f64 {
    let (along, from) = (minus(wall.to, wall.from), minus(point, wall.from));
    let share = (dot(from, along) / dot(along, along).max(1e-12)).clamp(0.0, 1.0);
    let gap = [from[0] - along[0] * share, from[1] - along[1] * share];
    dot(gap, gap).sqrt()
}

fn minus(a: [f64; 2], b: [f64; 2]) -> [f64; 2] {
    [a[0] - b[0], a[1] - b[1]]
}

fn dot(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// How strongly a push along `b` turns something held at the end of `a`.
fn cross(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}
