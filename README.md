<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/outlap-road-dark.svg">
    <img src="assets/brand/outlap-road-light.svg" alt="Outlap" width="320">
  </picture>
</h1>

[![CI](https://github.com/Arachno-Sapien/Outlap/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Arachno-Sapien/Outlap/actions/workflows/ci.yml)

Outlap is a browser racing game for Formula Student cars, go-karts and road cars. Bring the 3D model of your own car, set its specs and drive it. The specs change how the car handles.

**[Play it at outlap-game.pages.dev](https://outlap-game.pages.dev)**. There is nothing to install, and it runs on computers, tablets and phones.

**What works today:** an original Formula Student car, two karts and three road cars on Kari Motor Speedway and two kart tracks in India, and on a timed skidpad, acceleration run and autocross, driven with a keyboard, gamepad, steering wheel or touch screen, from behind the car or from the driver's seat. You can also draw your own track or load one from a cone file. Change gear yourself or leave it to the automatic. Choose from four motors and thirteen engines, paint the car, change every value in its spec, and save your own setups in the browser. Or bring your own car as a GLB file. A link shares a set-up and a track with a friend.

**What is only planned:** a desktop version. [PLAN.md](PLAN.md) has the roadmap and the reasons behind each decision.

![A red car with a tall rear wing at 117 km/h on the start straight of a sunny circuit, past a row of yellow garages. The tarmac is worn and marked by tyres, and blurs towards the edges. A timer shows the lap and a map shows where the car is.](docs/driving.jpg)

## Run it

You need [Rust through rustup](https://rustup.rs), [Node](https://nodejs.org) 22.18 or newer, and a browser with WebGL. Then, once:

```sh
cargo install wasm-bindgen-cli --version 0.2.130 --locked
```

That version has to match the one in `crates/wasm/Cargo.toml`. From the top folder of the repo:

```sh
cd web
npm install
npm run dev
```

Open http://localhost:5173. The first start takes longer because it compiles the physics to WASM.

## Controls

| | Keyboard | Gamepad | Phone or tablet |
|---|---|---|---|
| Throttle | Up or W | Right trigger | Up, on the left |
| Brake | Down or S | Left trigger | Down, on the left |
| Steer | Left and Right, or A and D | Left stick | Left and right, on the right |
| Gear up, gear down | E, Q | Right bumper, left bumper | G+, G− |
| Automatic or manual gears | G | B | "Automatic gears" under Controls |
| Reverse, road cars only | Stop, then keep holding the brake | The same | The same |
| NOS, road cars only | Hold Space or N | Hold A | Hold NOS |
| Reset the car | R | Y (the top button) | R |
| Driver's view | C | X | "Driver's view" at the top |
| Hide the menus | H | | "Hide all" at the top |
| Sound off and on | M | | |

The default car is electric and has one gear, so G+ and G− are greyed out. Pick an engine on the Car page to use the gearbox.

The car changes gear by itself to begin with. Changing gear by hand switches to manual, and the letter by the gear says which it is, A or M. In manual, reverse is one gear down from first, once the car has almost stopped.

**Change them:** press "Change controls" under Controls in a race. Every key and gamepad button can be moved, and on a touch screen you can swap the sides or make the buttons bigger. What you choose stays in your browser.

On a touch screen the buttons come up by themselves, and "Buttons" at the top turns them off for a gamepad. A thumb can slide from one to the next, and in manual from the throttle up to G+, to change gear without letting go. Tap anywhere else to bring the menus back.

Holding a steering key turns the front wheels to the angle where they grip best. Letting go points them the way the car is moving, which helps to catch a slide. Sticks work the same way.

For a steering wheel, press "Steering wheel" under Controls and move each control once. A wheel gets no steering help and has no force feedback. So far this has only been tried with a simulated wheel, not a real one.

## The screen

The game goes Home, Car, Track, Race, with Back and Next on the way. The browser's own Back button works too. Your name goes next to your best times and never leaves your browser. Drag the car to turn it round.

In a race, menus make way once you set off, and come back when you stop or move the mouse. **Pin** keeps one on screen while you drive. Drag a panel by its title to move it, open and close them from the bar at the top, and press H to hide everything. Graphics can be set to full, medium or light. The game tests the graphics chip to choose one, and goes down a step by itself if it runs below 40 frames a second. It leaves a setting that you have chosen yourself alone. Full adds what a camera and an eye would: shade in the corners, glare, and blur from speed. If your system is set to reduce motion, the picture doesn't shake or blur.

### The driver's view

![The view from the seat of a red race car on the start straight. Hands in red racing gloves hold a carbon steering wheel, with coloured buttons and dials round a screen that shows the speed, the gear, the lap time and four tyres. Yellow springs lie across the nose, and the start straight blurs past.](docs/driver-view.jpg)

The steering wheel turns with the front wheels, and the driver's arms go with it. Its screen is live:

- **Along the top:** shift lights that fill up as the revs rise, then this lap's time and the last one.
- **In the middle:** speed, revs and gear, and a block for each tyre. Grey is resting, green is working, yellow is close to the limit and red is sliding.
- **Along the bottom:** the brake to the left and the throttle to the right.

The buttons and dials are only for show. The wheel is our own design, made in [steering-wheel.ts](web/tools/steering-wheel.ts).

In your own car the game works out where the driver sits and puts the same wheel in. If the model has one of its own, that stays still, because the game can't tell it from the rest.

## Sound

There are no recordings. [sound.ts](web/src/sound.ts) makes every sound from what the physics is doing: the motor's pitch from wheel speed and gearing, tyre squeal from slip and load, wind from the square of the speed. A combustion car idles, revs and drops with each change up. A kart's two-stroke fires twice as often, rasps once its exhaust pipe starts to help, and stumbles when you lift off. The volume is under Controls.

## The circuits

**Kari Motor Speedway** is the circuit near Coimbatore as it has been since its 2020 rebuild. [kari.json](tracks/kari.json) holds its shape, measured from satellite imagery (Esri World Imagery) by following both painted edge lines all the way round. It comes to 2220 m, and the FIA's list of circuits says 2.2 km. The kerbs, runoffs, pit lane, grid, barriers and buildings were read off the same picture.

![Two pictures side by side: a blue superkart going into a hairpin with a black and white kerb, and an amber electric kart turning in past a yellow and white kerb, with walls of black and yellow tyres ahead.](docs/kart-tracks.jpg)

**Meco Kartopia** and **Aruani Grid** are kart tracks in Bengaluru, measured the same way.

| | Middle of the track | The circuit says | Width | Corners |
|---|---|---|---|---|
| [Meco Kartopia](tracks/meco.json) | 1143 m | 1.2 km | 7.2 m | 12, with hairpins at 2, 4, 5, 9 and 10 |
| [Aruani Grid](tracks/aruani.json) | 896 m | 1 km | 9 m | 14, 5 to the right and 9 to the left |

The order of the corners was checked against a lap of Meco described by its record holder, and against the map Aruani publishes. Both circuits give a longer lap than the middle of the track, and neither says how it was measured.

None of the three is exact in every way. The ground is flat, while the real ones rise and fall, and the heights of walls and buildings are guesses. At the kart tracks, the painted edges are right to within about a metre, but some of the tyre walls and floodlights are our own guess. This project has no connection with the circuits or their owners.

## The karts

![An amber electric kart with an angular nose, next to a blue superkart with full bodywork and a rear wing. The sky is reflected in the paint of both.](docs/karts.jpg)

The **electric kart** has a choice of motors from 4.8 to 20 kW. The **superkart** runs on two-strokes, from 60 cc up to a 250 cc twin that reaches 230 km/h. Both are our own designs, built by [make-karts.ts](web/tools/make-karts.ts). After changing it, run `npm run karts` from `web`.

A kart isn't a small car. It has no differential, so both rear wheels turn together and it would rather go straight on. What makes it turn is the steering, which lifts the inside rear wheel off the road. In the game that means a gentle push does little at low speed, and a firm one bites. The tests in [kart.rs](crates/physics/tests/kart.rs) check how that moves the load between the wheels against a published kart model, to within 4 kg on each wheel, and the speeds against the real things. The karts in the game are stiffer at the front than that model, so that they don't spin on a keyboard, and lift the inside rear wheel a little less.

## The road cars

![Three original cars on a sunny circuit: a coral open roadster with a cream stripe, a dark green race coupe with wide arches, a big wing and the number 47, and a very low teal supercar with crescent-shaped head lamps.](docs/road-cars.jpg)

| | What it is | Power | Weight | 0 to 100 km/h | Top speed |
|---|---|---|---|---|---|
| **Tarn** | A light open roadster with a turbocharged four | 228 kW | 900 kg | 3.2 s | 272 km/h |
| **Bulwark GT** | A coupe built to race, with a V8 in front | 400 kW | 1250 kg | 3.2 s | 305 km/h |
| **Perigee** | A very low supercar with a V10 in the middle | 478 kW | 1380 kg | 3.0 s | 316 km/h |

The times are for a perfect launch without NOS. All three are our own designs, with made-up names, and come fully tuned. They are built by [make-tarn.ts](web/tools/make-tarn.ts), [make-bulwark.ts](web/tools/make-bulwark.ts) and [make-perigee.ts](web/tools/make-perigee.ts). After changing one, run `npm run road-cars` from `web`.

A bottle of NOS (nitrous oxide) lasts five seconds and gives the engine 30 to 40% more torque. It fills up again by itself in 25 seconds, once the button is let go. A real one has to be changed, but that would be less fun. The cars suit Kari best, because the cone tracks and kart tracks are narrow.

## Bring your own car

![The page for fitting a car. The wheels of a red car are marked in yellow, and an arrow on the ground points out of its nose. Beside it are buttons to turn it, and boxes for its name, wheelbase and weight.](docs/fitting.jpg)

On the Car page, press "Bring your own car" and choose a GLB file. Blender and many CAD programs can save one. The game turns the car the right way up, finds its wheels and works out the units, whichever way it was drawn. Check that the wheels are yellow and that the arrow points out of the nose, fill in the wheelbase and the weight, and drive.

Heavy models are thinned out to 120,000 triangles at most, finest detail first. Files can be up to 200 MB and 6 million triangles, without compression.

**Your car stays in your browser.** It is never uploaded. That also means clearing the browser's data deletes it, so press "Save to file" to keep a copy. The file has the set-up inside, opens in Blender, and is how you give your car to a friend.

How the wheels are found is explained in [find-wheels.ts](web/src/find-wheels.ts).

## Share a set-up or a track

"Copy a link" on the Car and Track pages puts the set-up, its colours and the track into the link itself. There is no server behind it, and your name isn't in it. Whoever opens the link is asked before anything of theirs changes.

## Bring your own track

**Draw it.** On the Track page, press "Draw a track" and click from corner to corner. The game rounds the corners, puts out the cones, and says what a real event wouldn't allow. Click the first corner again to make a loop, or click a straight to put a slalom on it.

**Load a cone file.** Press "Load cone file" and choose a CSV from the FSDS or EUFS driverless simulators, or write one yourself. Positions are in metres:

```text
tag,x,y,direction
car_start,0,0,0
big_orange,6,2
big_orange,6,-2
blue,10,2
yellow,10,-2
```

Blue cones go on the left, yellow on the right, and big orange ones at the start line. The file has no route in it, so the game follows the gaps between the blue and yellow cones. Tracks that cross themselves can't be loaded.

## The car

![The Car page. On the left are paint colours and a list of engines, with the 600 cc four chosen. On the right is the car in blue, parked in front of the pits.](docs/garage.jpg)

The engines are typical of what teams use, from a 390 cc single to a 700 cc twin, breathing through the 20 mm restrictor the rules ask for. They have no brand names, and their numbers are estimates, not measurements. Each brings its own gearbox and weight. They are listed in [engines.ts](web/src/engines.ts).

![The car from the front: a glossy deep red body with white slashes, a wide front wing, yellow springs across the nose, lettered tyres and a driver in a yellow helmet.](docs/car.jpg)

The car is our own design, not a copy of a real one. [make-car.ts](web/tools/make-car.ts) builds it from code and writes [outlap-one.glb](assets/cars/outlap-one.glb), which opens in Blender and other 3D tools. After changing the script, run `npm run car` from `web`.

Only the looks come from the model. The physics uses the car's spec, and the model is stretched to fit it.

The file has no pictures in it. [finish.ts](web/src/finish.ts) works out the carbon weave, the lacquer, the cloth and the worn tyres as they are drawn. The gloves are described by their bones, and [glove.ts](web/tools/glove.ts) pulls a skin over them.

## How the physics works

The car is a rigid body on flat ground, with four wheels that each spin on their own, apart from a kart's rear two, which share a solid axle. It is written from scratch in Rust, without a physics engine.

**Tyres.** Force rises with slip to a peak, then falls to 80% of it in a long slide. The curve is a simplified Magic Formula:

```text
F = μ(N) · N · sin(C · atan(B · s / 0.13))

μ(N) = 1.4 · (1 − 0.12) ^ ((N − 750) / 750)
```

`N` is the load on the tyre in newtons and `s` is its slip: sliding speed divided by rolling speed. The peak is at 13% wheelspin or a slip angle of 7.4°. `B` and `C` set the shape of the curve. The 1.4 and 0.12 are the default car's values.

Slip along the wheel and across it are combined first, and the force points straight against the sliding. Braking in a corner therefore uses up cornering grip.

**Why grip falls with load.** Pressing rubber harder onto the road doesn't increase the real contact area in proportion, so each extra newton of load adds less grip. Two tyres carrying 750 N each can give 2100 N of force. Move 500 N from one to the other, as a corner does, and the pair gives 1988 N, about 5% less. This is why mass, track width and centre of gravity height matter in corners.

**Weight transfer.** Load moves to the rear under power, to the front under braking and to the outside in corners, with a short lag. Front roll stiffness sets each axle's share of the sideways part, which decides whether the car pushes wide or slides at the rear. There is no suspension travel.

**Air.** Drag and downforce grow with the square of speed. Downforce loads the tyres without adding mass.

**Drivetrain.** An electric motor follows a torque curve up to the battery's power limit. An engine has a torque curve and a gearbox. Both drive the rear wheels, through a differential that can move a set share of the torque from the faster wheel to the slower one. A kart has a solid axle instead.

**Barriers and grass.** A step moves the car as if it were alone. After it, a car that has gone into a barrier is pushed back out with the knock of a rigid body hit at one point. On grass the tyres keep 55% of their grip.

**Same inputs, same result.** The physics always moves in steps of 1/240 s, whatever the frame rate. It reads no clock and uses no random numbers. Trig and powers come from the `libm` crate, because the standard library versions can differ between platforms. [A test](web/test/same-bits.test.ts) drives for 30 s in native Rust and in WASM, and checks once a second that the whole state matches bit for bit. CI runs it on x86 and ARM. This is what will let a server re-run a lap to check its time later on.

Camber, tyre temperature, tyre wear and engine braking are left out for now. The tyre numbers are generic ones for a small slick, not measured data.

## How it measures up

| Test | Target | Result | Difference |
|---|---|---|---|
| 75 m from a standing start | about 3.8 s | 3.90 s | +2.5% |
| One skidpad lap, 9.125 m radius | about 5.15 s | 5.42 s | +5.2% |

The targets come from a rough hand model, not from a real car, so they are only a sanity check. Both results are a little slow because the hand model leaves out the inertia of the wheels and the drag of steered tyres. The 75 m time holds the throttle at the best slip. Flat out, the wheels spin and it takes 4.13 s.

The frame rate has been measured on one laptop. Its built-in Intel UHD graphics draw the light setting at 70 to 85 frames a second at 1280x800, and medium at 20 to 40. Its NVIDIA RTX 3050 Ti takes 8.5 ms for a frame of the full setting at 1920x1080, which is more than 100 a second.

## Find your way around

- `crates/physics`: the car, in plain Rust. Start with [car.rs](crates/physics/src/car.rs) and [tyre.rs](crates/physics/src/tyre.rs).
- `crates/wasm`: a thin layer that lets the browser call the physics.
- `web`: drawing, input, tracks, timing and the pages, in TypeScript and Three.js. Start with [main.ts](web/src/main.ts).
- `tracks`: circuits measured from real ones.
- `cars`: the specs of the default cars and karts, electric and combustion.
- `assets`: the logo, the 3D models and the photographed sky and surfaces.

To test the physics, from the top folder:

```sh
cargo test --workspace
```

To test the web side, from `web`. Build first, because the tests load the built WASM:

```sh
npm run build
npm test
```

## Credits

The sky, tarmac, earth, grass, concrete and metal are photographs from [Poly Haven](https://polyhaven.com), by Greg Zaal, Jarod Guest, Dimitrios Savva, Rob Tuytel, Amal Kumar, Dario Barresi and Charlotte Baglioni. They are given away under CC0. [shrink-materials.py](web/tools/shrink-materials.py) lists each one and makes it small enough for the web. Everything else you see is made by code in this repo.
