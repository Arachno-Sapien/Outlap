//! The car: a flat body on four spinning wheels.
//!
//! The body moves along the ground and turns, but has no suspension. Its pitch
//! and roll appear only as load moving between the wheels. Flat ground only.
//!
//! A kart differs in three ways. Its rear wheels sit on one solid axle, so they
//! always turn together. Its frame is the only spring it has. And its steering
//! tilts the front wheels so far that turning them lifts the inside rear wheel,
//! which is what lets a solid axle go round a corner at all.
//!
//! A road car is the same as a formula car, only bigger: heavier wheels, and
//! softer springs that take longer to lean on. It can also have a reverse gear
//! and nitro.
//!
//! Left out for now: engine braking, the inertia of the motor or engine,
//! suspension travel, and tipping over.

use crate::powertrain::SHIFT_TIME;
use crate::spec::{CarSpec, Class, SpecError};
use crate::tyre::Tyre;

/// The fixed timestep, s. Drawing is interpolated between steps.
pub const DT: f64 = 1.0 / 240.0;

/// Each step is split into this many. One already gives the right lap times, but
/// four let the car creep at 1 m/s instead of 4 before `slip_floor_rate` blurs
/// the tyres.
const SUBSTEPS: u32 = 4;

const GRAVITY: f64 = 9.81;
/// kg/m^3, on a warm day at sea level.
const AIR_DENSITY: f64 = 1.2;
/// One wheel with its tyre and brake disc, kg m^2. Formula Student wheels are
/// quoted at 0.14 to 0.24.
const WHEEL_INERTIA: f64 = 0.2;
/// A kart's wheel, with its share of the axle: about 3 kg, mostly in a tyre with
/// a radius of 0.13 m, so 0.7 m r^2.
const KART_WHEEL_INERTIA: f64 = 0.035;
/// A road car's wheel, with its tyre and disc: about 20 kg with a radius of
/// 0.33 m, so 0.7 m r^2.
const ROAD_WHEEL_INERTIA: f64 = 1.5;
/// Rolling resistance force divided by load.
const ROLLING_RESISTANCE: f64 = 0.015;
/// How long the body takes to lean, s. Published figures are 0.06 to 0.1.
const LOAD_TRANSFER_LAG: f64 = 0.07;
/// A kart has only its frame and tyres to lean on, which give way much less.
const KART_LOAD_TRANSFER_LAG: f64 = 0.025;
/// A road car is higher and softer than a formula car, even one set up to race.
const ROAD_LOAD_TRANSFER_LAG: f64 = 0.12;
/// Going in or out of reverse has to wait until the car is slower than this, m/s.
const REVERSE_SPEED: f64 = 1.0;
/// Time for an empty nitro bottle to fill up again, s. A real one has to be
/// changed. This is the one thing here that is there for the fun of it.
pub const NITRO_REFILL: f64 = 25.0;
/// How far steering lifts a kart's inside rear wheel: the difference it makes
/// between the loads on the two rear wheels for each radian of steering, as a
/// share of the weight. Half of it comes off the inside wheel and goes onto the
/// outside one. The front axle does the same the other way. From a published
/// model of a 170 kg kart, where the difference is 20 kg in a corner of 15 m,
/// which takes about 0.07 rad.
const KART_LIFT: f64 = 1.7;

/// What the driver is doing.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Inputs {
    /// 0 to 1.
    pub throttle: f64,
    /// 0 to 1.
    pub brake: f64,
    /// -1 to 1. Positive steers left.
    pub steer: f64,
    /// The gear wanted, counted from 1, or below 0 for reverse. The nearest real
    /// gear is used, which for 0 and for a car without reverse is first.
    pub gear: i8,
    /// Whether the nitro button is held. It only does something on the throttle.
    pub nitro: bool,
}

/// One wheel, for the debug panel. Wheels are always in the order front left,
/// front right, rear left, rear right.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Wheel {
    /// Force pressing the tyre onto the road, N.
    pub load: f64,
    /// Slip along the wheel: positive when it spins faster than the road.
    pub slip_ratio: f64,
    /// Sideways sliding compared with rolling, as an angle, rad. For a wheel
    /// that rolls freely this is the angle between where it points and where it
    /// goes. It reads less than that in wheelspin and below about 1 m/s.
    /// Positive when the wheel slides to its right, which pushes the car left.
    pub slip_angle: f64,
}

/// Everything that changes from step to step. Axes follow ISO 8855: x forward,
/// y left, angles anticlockwise seen from above.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct State {
    /// Centre of gravity on the ground plane, m.
    pub position: [f64; 2],
    /// Direction the car points, rad. Zero is along x.
    pub heading: f64,
    /// Velocity along the ground axes, not the car's own axes, m/s.
    pub velocity: [f64; 2],
    /// Turning speed, rad/s.
    pub yaw_rate: f64,
    /// Spin of each wheel, rad/s.
    pub wheel_speeds: [f64; 4],
    /// Moment shifting load from the front axle to the rear, N m. Lags behind
    /// the tyre forces because the body takes time to pitch.
    pub pitch_moment: f64,
    /// Moment shifting load from the left wheels to the right, N m.
    pub roll_moment: f64,
    /// Gear engaged, counted from 1. Reverse is -1.
    pub gear: i8,
    /// Time left until the gear change is finished, s.
    pub shift_timer: f64,
    /// Forward and leftward acceleration in the car's own axes, m/s^2.
    pub acceleration: [f64; 2],
    pub wheels: [Wheel; 4],
    /// What is left in the nitro bottle, 0 to 1. Stays at 1 in a car without.
    pub nitro: f64,
}

impl Default for State {
    /// Standing still at the origin in first gear.
    fn default() -> Self {
        Self {
            position: [0.0; 2],
            heading: 0.0,
            velocity: [0.0; 2],
            yaw_rate: 0.0,
            wheel_speeds: [0.0; 4],
            pitch_moment: 0.0,
            roll_moment: 0.0,
            gear: 1,
            shift_timer: 0.0,
            acceleration: [0.0; 2],
            wheels: [Wheel::default(); 4],
            nitro: 1.0,
        }
    }
}

impl State {
    /// Every number in the state, in the order the fields are declared. For each
    /// wheel that is load, slip ratio and slip angle.
    pub fn to_numbers(&self) -> Vec<f64> {
        let mut numbers = vec![
            self.position[0],
            self.position[1],
            self.heading,
            self.velocity[0],
            self.velocity[1],
            self.yaw_rate,
        ];
        numbers.extend(self.wheel_speeds);
        numbers.extend([
            self.pitch_moment,
            self.roll_moment,
            f64::from(self.gear),
            self.shift_timer,
            self.acceleration[0],
            self.acceleration[1],
        ]);
        for wheel in &self.wheels {
            numbers.extend([wheel.load, wheel.slip_ratio, wheel.slip_angle]);
        }
        numbers.push(self.nitro);
        numbers
    }
}

/// A car whose spec has been checked, with the parts worked out once.
#[derive(Clone, Debug)]
pub struct Car {
    spec: CarSpec,
    tyre: Tyre,
    yaw_inertia: f64,
    /// Where each wheel touches the road, m forward and left of the centre of
    /// gravity.
    wheel_positions: [[f64; 2]; 4],
    /// See `slip_floor`. Multiplied by the substep to get a speed.
    slip_floor_rate: f64,
    /// One wheel, kg m^2.
    wheel_inertia: f64,
    load_transfer_lag: f64,
}

impl Car {
    pub fn new(spec: CarSpec) -> Result<Self, SpecError> {
        spec.check()?;
        let tyre = Tyre::new(&spec.tyres);
        let yaw_inertia = spec.chassis.yaw_inertia_or_estimate();
        let (front, rear) = (spec.chassis.cg_to_front(), -spec.chassis.cg_to_rear());
        let (half_front, half_rear) =
            (spec.chassis.track_front / 2.0, spec.chassis.track_rear / 2.0);
        let wheel_positions =
            [[front, half_front], [front, -half_front], [rear, half_rear], [rear, -half_rear]];
        let (wheel_inertia, load_transfer_lag) = match spec.class {
            Class::Formula => (WHEEL_INERTIA, LOAD_TRANSFER_LAG),
            Class::Kart => (KART_WHEEL_INERTIA, KART_LOAD_TRANSFER_LAG),
            Class::Road => (ROAD_WHEEL_INERTIA, ROAD_LOAD_TRANSFER_LAG),
        };
        let mut car = Self {
            spec,
            tyre,
            yaw_inertia,
            wheel_positions,
            slip_floor_rate: 0.0,
            wheel_inertia,
            load_transfer_lag,
        };
        car.slip_floor_rate = car.slip_floor_rate();
        Ok(car)
    }

    pub fn from_json(json: &str) -> Result<Self, SpecError> {
        Self::new(CarSpec::from_json(json)?)
    }

    pub fn spec(&self) -> &CarSpec {
        &self.spec
    }

    pub fn yaw_inertia(&self) -> f64 {
        self.yaw_inertia
    }

    /// Moves the car on by `dt` seconds. Always the same result for the same
    /// arguments, on every platform. Use `DT`.
    pub fn step(&self, state: &State, inputs: &Inputs, dt: f64) -> State {
        let inputs = inputs.made_safe();
        let mut next = *state;

        next.shift_timer = (next.shift_timer - dt).max(0.0);
        let wanted = self.spec.powertrain.real_gear(inputs.gear);
        // Cogs that turn opposite ways can't be put together.
        let turns_round = (wanted < 0) != (next.gear < 0);
        let is_locked_out =
            turns_round && length(next.velocity[0], next.velocity[1]) > REVERSE_SPEED;
        if wanted != next.gear && next.shift_timer == 0.0 && !is_locked_out {
            next.gear = wanted;
            next.shift_timer = SHIFT_TIME;
        }
        let boost = self.use_nitro(&mut next, &inputs, dt);

        let h = dt / f64::from(SUBSTEPS);
        for _ in 0..SUBSTEPS {
            self.substep(&mut next, &inputs, boost, h);
        }
        next
    }

    /// Takes this step's share out of the nitro bottle, or puts some back.
    /// Returns what the engine's torque is multiplied by.
    fn use_nitro(&self, state: &mut State, inputs: &Inputs, dt: f64) -> f64 {
        let Some(nitro) = &self.spec.nitro else { return 1.0 };
        if !inputs.nitro {
            state.nitro = (state.nitro + dt / NITRO_REFILL).min(1.0);
            return 1.0;
        }
        // An empty bottle only fills once the button is let go. Otherwise it
        // would cut in and out with every drop.
        let is_driving = inputs.throttle > 0.0 && state.gear > 0 && state.shift_timer == 0.0;
        if state.nitro == 0.0 || !is_driving {
            return 1.0;
        }
        state.nitro = (state.nitro - dt / nitro.duration).max(0.0);
        1.0 + nitro.boost
    }

    fn substep(&self, state: &mut State, inputs: &Inputs, boost: f64, h: f64) {
        let chassis = &self.spec.chassis;
        let (sin, cos) = libm::sincos(state.heading);
        let forward = cos * state.velocity[0] + sin * state.velocity[1];
        let left = cos * state.velocity[1] - sin * state.velocity[0];

        let steer = inputs.steer * self.spec.steering.max_angle;
        let loads = self.wheel_loads(forward, state.pitch_moment, state.roll_moment, steer);
        let contacts = self.contacts(state, steer, forward, left);
        let floor = self.slip_floor_rate * h;
        state.wheel_speeds = self.wheel_speeds_after(state, inputs, boost, &contacts, &loads, h);

        // Add up what the tyres do to the car, using the new wheel speeds.
        let (mut force_x, mut force_y, mut yaw_moment) = (0.0, 0.0, 0.0);
        for i in 0..4 {
            let contact = &contacts[i];
            let slip = contact.slip(self.tyre.radius * state.wheel_speeds[i], floor);
            let drag = self.tyre.drag_per_speed(loads[i], slip.speed(), slip.rolling);
            let (along, across) = (drag * slip.along, drag * slip.across);

            // From the wheel's axes back to the car's.
            let x = contact.cos * along - contact.sin * across;
            let y = contact.sin * along + contact.cos * across;
            let [arm_x, arm_y] = self.wheel_positions[i];
            force_x += x;
            force_y += y;
            yaw_moment += arm_x * y - arm_y * x;

            state.wheels[i] = Wheel {
                load: loads[i],
                slip_ratio: slip.along / slip.rolling,
                slip_angle: libm::atan(slip.across / slip.rolling),
            };
        }

        // Load moves because the tyre forces act at the ground and the mass sits
        // above it. Tyre forces, not mass times acceleration: drag acts at about
        // the height of the centre of gravity and so tips nothing.
        // The body needs a moment to lean, so the moments follow with a lag.
        let follow = h / (self.load_transfer_lag + h);
        state.pitch_moment += (force_x * chassis.cg_height - state.pitch_moment) * follow;
        state.roll_moment += (force_y * chassis.cg_height - state.roll_moment) * follow;

        // Drag = 1/2 rho CdA v^2, against the direction of travel.
        let drag = 0.5 * AIR_DENSITY * self.spec.aero.drag_area * length(forward, left);
        let forward_acceleration = (force_x - drag * forward) / chassis.mass;
        let left_acceleration = (force_y - drag * left) / chassis.mass;
        state.acceleration = [forward_acceleration, left_acceleration];

        // Speeds first, then positions from the new speeds, which is steadier
        // than the other way round. Velocity is kept along the ground axes so
        // that turning the car doesn't have to rotate it, which would add a
        // little speed from nowhere at every step.
        state.velocity[0] += h * (cos * forward_acceleration - sin * left_acceleration);
        state.velocity[1] += h * (sin * forward_acceleration + cos * left_acceleration);
        state.yaw_rate += h * yaw_moment / self.yaw_inertia;
        for speed in state.velocity.iter_mut().chain([&mut state.yaw_rate]) {
            *speed = settle(*speed);
        }
        state.position[0] += h * state.velocity[0];
        state.position[1] += h * state.velocity[1];
        state.heading += h * state.yaw_rate;
    }

    /// Force on each tyre, N. Always adds up to weight plus downforce. `steer` is
    /// the angle of the front wheels, rad.
    fn wheel_loads(
        &self,
        forward: f64,
        pitch_moment: f64,
        roll_moment: f64,
        steer: f64,
    ) -> [f64; 4] {
        let (chassis, aero) = (&self.spec.chassis, &self.spec.aero);
        let weight = chassis.mass * GRAVITY;
        // Downforce = 1/2 rho ClA v^2, from the air coming from ahead.
        let downforce = 0.5 * AIR_DENSITY * aero.downforce_area * forward * forward;
        let total = weight + downforce;

        let front = weight * chassis.front_weight + downforce * aero.front_downforce
            - pitch_moment / chassis.wheelbase;
        let front = front.clamp(0.0, total);
        let rear = total - front;

        // Each axle carries its share of the roll moment as a load difference of
        // moment / track. An axle can carry no more than it takes to lift its
        // inside wheel, and then the stiff chassis hands the rest to the other.
        let most_front = front * chassis.track_front / 2.0;
        let most_rear = rear * chassis.track_rear / 2.0;
        let mut front_share = roll_moment * chassis.front_roll_stiffness;
        if self.spec.class == Class::Kart {
            // Steering left pushes the left front wheel down and lifts the right
            // one. The stiff frame passes that on to the rear the other way round.
            front_share -= KART_LIFT * weight * steer * chassis.track_rear / 2.0;
        }
        let rear_share = roll_moment - front_share;
        let front_moment =
            (front_share + excess(rear_share, most_rear)).clamp(-most_front, most_front);
        let rear_moment =
            (rear_share + excess(front_share, most_front)).clamp(-most_rear, most_rear);

        let front_shift = front_moment / chassis.track_front;
        let rear_shift = rear_moment / chassis.track_rear;
        [
            front / 2.0 - front_shift,
            front / 2.0 + front_shift,
            rear / 2.0 - rear_shift,
            rear / 2.0 + rear_shift,
        ]
        // Rounding can leave a lifted wheel a hair below zero.
        .map(|load| load.max(0.0))
    }

    /// How the road moves under each wheel.
    fn contacts(&self, state: &State, steer: f64, forward: f64, left: f64) -> [Contact; 4] {
        // Both front wheels turn by the same angle. Real cars steer the inside
        // wheel differently, but it hardly changes the lap time.
        let (steer_sin, steer_cos) = libm::sincos(steer);
        std::array::from_fn(|i| {
            let (sin, cos) = if i < 2 { (steer_sin, steer_cos) } else { (0.0, 1.0) };
            // Velocity of a point on a turning body: v + yaw_rate x arm.
            let [arm_x, arm_y] = self.wheel_positions[i];
            let x = forward - state.yaw_rate * arm_y;
            let y = left + state.yaw_rate * arm_x;
            Contact { sin, cos, along: cos * x + sin * y, across: cos * y - sin * x }
        })
    }

    /// Spin of each wheel at the end of the substep.
    ///
    /// inertia * d(speed)/dt = drive - brake - radius * tyre force
    ///
    /// The tyre force changes so quickly with wheel speed that stepping this
    /// forwards in the obvious way makes a wheel shake below a certain road
    /// speed: about 13 m/s for this car at 240 steps a second, from equation 18
    /// of Rill, "Wheel dynamics" (DINAME 2007). Instead the tyre force is taken
    /// at the new wheel speed, k * (radius * new speed - road speed), and the
    /// equation solved for that speed. The tyre then acts like extra inertia,
    /// h * radius^2 * k, and the wheel is steady at any speed.
    fn wheel_speeds_after(
        &self,
        state: &State,
        inputs: &Inputs,
        boost: f64,
        contacts: &[Contact; 4],
        loads: &[f64; 4],
        h: f64,
    ) -> [f64; 4] {
        let radius = self.tyre.radius;
        let axle_speed = (state.wheel_speeds[2] + state.wheel_speeds[3]) / 2.0;
        // Reverse turns the wheels the other way, and that is all it does.
        let way = if state.gear < 0 { -1.0 } else { 1.0 };
        let push = if state.shift_timer > 0.0 {
            0.0
        } else {
            let torque =
                self.spec.powertrain.axle_torque(inputs.throttle, way * axle_speed, state.gear);
            boost * torque
        };
        let drive = way * push;

        // k, the tyre force for each m/s of sliding.
        let drag: [f64; 4] = std::array::from_fn(|i| {
            let slip = contacts[i].slip(radius * state.wheel_speeds[i], self.slip_floor_rate * h);
            self.tyre.drag_per_speed(loads[i], slip.speed(), slip.rolling)
        });
        let inertia = drag.map(|drag| self.wheel_inertia + h * radius * radius * drag);
        let mut speeds: [f64; 4] = std::array::from_fn(|i| {
            let drive = if i < 2 { 0.0 } else { drive / 2.0 };
            let road = radius * drag[i] * contacts[i].along;
            (self.wheel_inertia * state.wheel_speeds[i] + h * (drive + road)) / inertia[i]
        });

        // The rev limiter takes back whatever drive would turn the axle past its
        // limit, and no more than that. Cutting the torque above the limit
        // instead would switch the drive on and off all the time.
        let limit = self.spec.powertrain.axle_speed_limit(state.gear);
        let past_limit = (way * (speeds[2] + speeds[3]) / 2.0 - limit).max(0.0);
        let to_limit = 2.0 * past_limit / (1.0 / inertia[2] + 1.0 / inertia[3]);
        let taken_back = way * to_limit.min(h * push / 2.0);
        speeds[2] -= taken_back / inertia[2];
        speeds[3] -= taken_back / inertia[3];

        let is_solid = self.spec.class == Class::Kart;
        if is_solid {
            // One axle has one speed, which keeps the spin of both wheels.
            let together =
                (speeds[2] * inertia[2] + speeds[3] * inertia[3]) / (inertia[2] + inertia[3]);
            (speeds[2], speeds[3]) = (together, together);
        } else {
            // The differential is a clutch between the rear wheels. It drags them
            // towards the same speed, moving up to a set share of the drive torque
            // from the faster wheel to the slower one.
            let to_match = (speeds[2] - speeds[3]) / (1.0 / inertia[2] + 1.0 / inertia[3]);
            let most = h * self.spec.differential.lock * push;
            let moved = to_match.clamp(-most, most);
            speeds[2] -= moved / inertia[2];
            speeds[3] += moved / inertia[3];
        }

        // Brakes and rolling resistance are friction: they can stop a wheel but
        // never turn it backwards. That also covers locking up and standing still.
        let brakes = &self.spec.brakes;
        let friction: [f64; 4] = std::array::from_fn(|i| {
            let share = if i < 2 { brakes.front_bias } else { 1.0 - brakes.front_bias };
            let brake_force = inputs.brake * brakes.max_force * share / 2.0;
            radius * (brake_force + ROLLING_RESISTANCE * loads[i])
        });
        for i in 0..4 {
            let most = if is_solid && i >= 2 {
                h * (friction[2] + friction[3]) / (inertia[2] + inertia[3])
            } else {
                h * friction[i] / inertia[i]
            };
            speeds[i] = settle(speeds[i] - speeds[i].clamp(-most, most));
        }
        speeds
    }

    /// Slip is sliding speed divided by rolling speed, which blows up as the car
    /// stops. So rolling speed is never taken as less than this floor, and a
    /// tyre below it acts like a damper that brings the car to rest.
    ///
    /// The floor should be low, to keep slip honest, but a damper that is too
    /// strong for the substep h overshoots and shakes. With k the slope of the
    /// tyre curve per unit of load, sliding dies away at a rate of at most
    ///
    ///   k / floor * (g + sum(load * distance^2) / yaw inertia)
    ///
    /// for moving and turning together, and that must stay below 1 / h. This
    /// returns the floor divided by h.
    fn slip_floor_rate(&self) -> f64 {
        let loads = self.wheel_loads(0.0, 0.0, 0.0, 0.0);
        let turning: f64 = loads
            .iter()
            .zip(&self.wheel_positions)
            .map(|(load, [x, y])| load * (x * x + y * y) / self.yaw_inertia)
            .sum();
        let slope = loads
            .iter()
            .map(|load| self.tyre.drag_per_speed(*load, 0.0, 1.0) / load)
            .fold(0.0, f64::max);
        slope * (GRAVITY + turning)
    }
}

/// How one wheel moves over the road, in the wheel's own axes.
struct Contact {
    /// Direction the wheel points, relative to the car.
    sin: f64,
    cos: f64,
    /// Speed of the wheel centre along and across that direction, m/s.
    along: f64,
    across: f64,
}

/// How the tread slides over the road. The tyre force points the same way.
struct Slip {
    /// m/s, positive when the tread pushes the car forward or left.
    along: f64,
    across: f64,
    /// The speed that sliding is compared with, m/s.
    rolling: f64,
}

impl Contact {
    /// `tread` is the speed of the tread around the wheel, m/s.
    fn slip(&self, tread: f64, floor: f64) -> Slip {
        Slip {
            along: tread - self.along,
            across: -self.across,
            // Comparing with the faster of road and tread keeps the slip ratio
            // between -1 and 1 for both wheelspin and locked brakes.
            rolling: self.along.abs().max(tread.abs()).max(floor),
        }
    }
}

impl Slip {
    fn speed(&self) -> f64 {
        length(self.along, self.across)
    }
}

impl Inputs {
    /// Inputs come from outside, so anything out of range is pulled back in and
    /// anything that isn't a number counts as not pressed.
    fn made_safe(self) -> Self {
        let within =
            |value: f64, min, max| if value.is_nan() { 0.0 } else { value.clamp(min, max) };
        Self {
            throttle: within(self.throttle, 0.0, 1.0),
            brake: within(self.brake, 0.0, 1.0),
            steer: within(self.steer, -1.0, 1.0),
            gear: self.gear,
            nitro: self.nitro,
        }
    }
}

/// The part of `value` beyond plus or minus `most`.
fn excess(value: f64, most: f64) -> f64 {
    value - value.clamp(-most, most)
}

/// A stopping car halves its speed again and again without reaching zero. Below
/// a nanometre per second, call it stopped.
fn settle(speed: f64) -> f64 {
    if speed.abs() < 1e-9 { 0.0 } else { speed }
}

fn length(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// However the load is shared out, it has to balance the whole roll moment
    /// until the car is about to tip over.
    #[test]
    fn a_lifted_wheel_hands_its_share_of_the_roll_moment_to_the_other_axle() {
        let mut spec = CarSpec::from_json(include_str!("../../../cars/reference-ev.json")).unwrap();
        spec.chassis.front_roll_stiffness = 0.8;
        let car = Car::new(spec).unwrap();
        // Tipping takes weight * half track = 1766 N m. The front axle alone
        // lifts a wheel at 795 N m, which is a moment of 993 N m at 80%.
        for roll_moment in [500.0, 990.0, 1000.0, 1400.0, 1760.0, -1400.0] {
            let [fl, fr, rl, rr] = car.wheel_loads(0.0, 0.0, roll_moment, 0.0);
            let balanced = (fr - fl + rr - rl) * 1.2 / 2.0;
            assert!((balanced - roll_moment).abs() < 1e-6, "{balanced} for {roll_moment}");
            assert_eq!(fl.min(fr) == 0.0, roll_moment.abs() > 993.0, "{roll_moment}");
        }
    }

    /// With the rear wheels off the ground, only drive and the differential act
    /// on them, so the torque on each can be read from how much it speeds up.
    #[test]
    fn differential_moves_its_share_of_the_drive_torque_to_the_slower_wheel() {
        let mut spec = CarSpec::from_json(include_str!("../../../cars/reference-ev.json")).unwrap();
        spec.differential.lock = 0.2;
        let car = Car::new(spec).unwrap();
        let state = State { wheel_speeds: [0.0, 0.0, 60.0, 20.0], ..State::default() };
        let inputs = Inputs { throttle: 0.5, ..Inputs::default() };
        let h = DT / 4.0;

        let contacts = car.contacts(&state, 0.0, 0.0, 0.0);
        let after = car.wheel_speeds_after(&state, &inputs, 1.0, &contacts, &[0.0; 4], h);
        let torque = |i: usize| (after[i] - state.wheel_speeds[i]) * WHEEL_INERTIA / h;

        let drive = car.spec.powertrain.axle_torque(0.5, 40.0, 1);
        assert!((torque(2) - 0.3 * drive).abs() < 1e-6 * drive, "faster: {}", torque(2) / drive);
        assert!((torque(3) - 0.7 * drive).abs() < 1e-6 * drive, "slower: {}", torque(3) / drive);
    }
}
