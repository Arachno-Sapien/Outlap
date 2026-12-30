# Outlap plan

## What makes it different

Cone-racing games and Formula Student mods for existing simulators already exist. Outlap's difference is that you bring your own CAD model and your own track, set real specs, and send someone a link they can open and drive with no install. When choosing what to build, favour that and the quality of the physics.

## Decisions

| Decision | Reason |
|---|---|
| Browser game, not Godot or Bevy | No install, a shared car is just a URL, and CAD files can be processed on the page. The tracks are flat, so a scene editor adds little. |
| Physics in Rust, compiled to WASM | Fast and deterministic. The same code can re-run a lap on a server to check leaderboard times. |
| Custom vehicle model, no physics engine | Tyres, weight transfer and drivetrain are the whole game. A general rigid-body engine doesn't help with them. |
| The uploaded model is visual only | Physics can't be read from a mesh, apart from where the wheels are and how big they are. The player enters the wheelbase and the weight. Collisions use a simple box. |
| GLB first, STEP later | SolidWorks can export GLB. STEP can be added in the browser with an OpenCascade WASM build. |
| Players' cars stay in their own browser | Decided in December 2026. No storage to pay for or look after, and a team's design never leaves their computer. The price is that a link can't carry a 3D model, so that goes as a file. Online storage can still be added for sharing alone. |
| Published on Cloudflare Pages, by hand | The game is nothing but files, which are free there however many people play. Pages gives each project an address of its own. Its successor, Workers, puts one name for the whole account in every address. From `web`, `npm run build` and then `npx wrangler pages deploy --branch main` publishes an update. |
| A link carries the set-up, the colours and the track | It is all in the part after the #, which never reaches a server. The player's name is left out. |
| The wheels are found by their shape | CAD files say nothing about which way is up, what the units are or what is a wheel. A point on a tread that stands on the ground fits one wheel only, so all of them vote. One click puts a missed wheel right. |
| Tyre grip coefficient falls as load rises | Without this, adding weight does nothing in corners and most build choices stop mattering. |
| Battery size limits power as well as adding weight | Otherwise the smallest battery always wins. |
| No fuel tank choice until Endurance exists | A few kilograms of fuel makes almost no difference in short events. |
| Made-up names for parts | Real exhaust and tyre brands are trademarks. |
| Every `CarSpec` value is adjustable in a settings page from Phase 1 | Handling is tuned by driving, so changing a value has to be quick. The reference car is the default, reset goes back to it, and named setups are saved in the browser. |
| Front roll stiffness and differential lock are part of `CarSpec` | They largely decide whether the car pushes wide or spins. In a trial model each moved the skidpad lap by 0.3 to 0.5 s. |
| `gear` is the gear wanted, not "up" or "down" | Input is read less often than the physics steps, so a repeated "up" could shift twice. |
| Steering keys and sticks ask for a slip angle, not a wheel angle | Full lock on a key press just ploughs on. A held key or a full stick turns the front wheels to where they grip best, and at rest they follow the way the car is moving, which catches slides. Keys also ease off the pedals when a tyre slides, but gamepad triggers don't. All of this happens before `step()`, so a replay only needs the controls. |
| A steering wheel gets no steering help | The driver's hands do that job. Every wheel numbers its controls differently, so the player moves each one once. There is no force feedback because browsers have no standard way to drive the motor. |
| Real circuits are measured, not drawn by eye | `tracks/kari.json` follows both painted edges of Kari Motor Speedway on satellite imagery, every 2 m. It comes to 2220 m against the FIA's 2.2 km. OpenStreetMap still has the layout from before the 2020 rebuild. |
| The kart tracks are two real ones | The plan was one. Meco Kartopia and Aruani Grid were both clear enough on satellite imagery to measure like Kari, and they drive differently: long straights and hairpins against wide, flowing bends. Their corners match a published description and a published map, and tests hold them to it. |
| What a circuit needs is all in its file | The pit lane, the grid, the size of the land and the colours of the kerbs were written into the code for Kari. Now another circuit is one more JSON file. |
| Barriers and grass sit beside `step()`, not inside it | The contract stays as agreed. `step()` moves the car as if it were alone, then `Car::collide` takes it back out of a wall. Grass is the same car with less grip, by how many wheels are on it, so it doesn't pull to one side. |
| The steering wheel is one design for every car | It takes after the wheels in Formula 1, with made-up labels and no team's or maker's marks, like the other parts. Cars that players bring borrow it, so its screen works there too. Where the buttons are is written down once, for both the model and the letters printed on it. |
| Keys, gamepad and thumbs ask for the same actions | One list says which key or button does what, and the player can change it. A key can only do one thing, so moving it says what lost it. |
| Thumbs get the same help as keys | The buttons on the screen count as keys that are held, so they get the same help with steering and pedals and need no code of their own in the car. A thumb that wanders off a button keeps pressing it, because nobody looks at their thumbs. |
| Menus are panels that float, and step aside while driving | Everything at once left no room for the view. Each can be pinned, moved or closed, and H hides them all. |
| The game is four pages: Home, Car, Track, Race | Starting on the track left people to find everything else in menus. Each page does one job, with Back and Next, and the page is in the address so the browser's Back button works. They share one 3D view, so nothing loads in between. |
| Engines are described by type and size, and only set `CarSpec` values | Same reason as the made-up names. An engine brings its torque curve, gearbox and weight. The number of cylinders is only used for the sound, so it stays out of the contract. |
| Sound is made from the physics, not from recordings | Pitch comes from wheel speed and gearing, and tyre noise from slip and load, so any car a player sets up sounds like itself. There are no files to download or license. |
| Karts use the same spec, with a class of their own | `CarSpec` had a class for karts from the start. In the physics it means one solid rear axle, no springs but the frame, and steering that lifts the inside rear wheel. The lifting is checked against a published model of a gearbox kart, set up as evenly as that one: every wheel load is within 4 kg. Our own karts are stiffer at the front, because on a keyboard they would spin. |
| The karts are original designs | They take after an angular electric road-kart and a 250 cc superkart, without the makers' names, badges or exact shapes. Those are trademarks, like the parts. |
| Kart sounds are made too, not recorded | A recording belongs to whoever made it. A two-stroke fires on every turn, rings in its exhaust pipe and stumbles off the throttle. The electric kart has a chirping inverter and fans that take a while to spin up. |
| The sky and the ground are photographs | Drawn by code they looked like a toy. The picture of the sky also lights everything, so things look as if they stood under it. They are from Poly Haven under CC0, which allows a public repo, and come to under 2 MB. Without them the game still works, under a plain sky. |
| Patterns on the cars are worked out while drawing | Carbon weave, cloth and worn tyres follow from the place on the car. The models stay small, need no pictures, and players can still repaint them. |
| Three graphics settings, chosen by a test | Camera effects need a proper graphics card. A short sum at the start tells a strong chip from a weak one, phones start in the middle, and the game steps down by itself when it is slow. |
| Cones and timing stay outside the physics | A cone is too light to slow the car. Runs are worked out from the car's path, so a server that re-runs the physics can re-time the lap too. |
| Runs are timed by the nose, to a fraction of a step | That is what a light gate sees. Rounding to whole steps could be 4 ms out, and times are shown to 1 ms. |
| Players bring their own tracks, drawn in the game or from a cone file | Drawing needs no other software. Driverless teams already have cone files. |
| A drawn track is stored as its corners | They are rounded into straights and bends, so it is laid out, timed and checked like the built-in tracks. The list is short enough to fit in a share link later, with no server. |
| Cone files are the CSV that FSDS and EUFS share | It is the closest thing to a standard. The file has no route in it, so the game follows the gaps between blue cones on the left and yellow on the right. |
| The game's own car is an original design, built by a script | There was no CAD file to use, and a real team's car would bring its sponsors' logos with it. A script can be read and changed like the rest of the code. It writes a GLB, so the game loads it the way it will load a player's. |
| A model is stretched to fit the spec | The physics decides where the wheels are, so they go there and the body is fitted in between. A box car takes over if a model can't be loaded. |
| No reverse gear for formula cars and karts, a reset key instead | The rules ban reversing, and a reset gets a spun car going faster. Road cars have one, because their spec has a ratio for it. |
| Road cars are original designs | Asked for in December 2026, after the cars in a well-known racing game. Its models belong to its makers and the real cars' names and shapes to theirs, so ours only share the kinds of car: a light roadster, a race-bred V8 coupe and a mid-engined V10. |
| A road car may have 110,000 triangles and take 3.5 MB | Decided in December 2026, up from 60,000 and 2 MB, so that lamps, windows and cabins can look real. Cars that players bring may have 120,000. A model is only downloaded when its car is chosen. |
| The door mirrors show the road, drawn a second time | Only from the driver's seat, small, and every other frame, so it costs next to nothing. On light they reflect the sky. |
| Players read "NOS", the code says `nitro` | The owner's choice. NOS is also a company's brand, so it is only in the texts, where it is easy to change. |
| Road cars come fully tuned, at one level | Levels of upgrades would be a game of their own. The settings page can still change every value. |
| Links and saved set-ups say which of our cars they are for | Class and motor or engine were enough for three cars. They can't tell three road cars apart, and every measurement can be changed. |
| The nitro bottle fills up again by itself | A real one has to be changed. It takes 25 s, and only once the button is let go. This is the one thing in the physics that is there for the fun of it. |
| The automatic gearbox sits before `step()`, like the steering help | It only picks which gear to ask for, so the physics and replays don't need to know about it. |

## The contract

Agreed in December 2026. Change either only after asking.

**`CarSpec`**: versioned JSON (`"version": 1`), SI units.

- identity: name, class (`formula`, `kart` or `road`)
- chassis: total mass including driver, wheelbase, front and rear track width, centre of gravity height, front weight fraction, yaw inertia (estimated if not given), front share of roll stiffness
- tyres: compound, radius, width, peak friction at 750 N, load sensitivity (share of grip lost for each extra 750 N). Compound and width are labels for now: the physics doesn't read them.
- aero: drag area, downforce area, front downforce fraction
- brakes: maximum force, front bias
- steering: maximum angle
- differential: lock (share of drive torque that can move to the slower rear wheel, 0 is open)
- powertrain, one of:
  - `cv`: engine torque curve, gear ratios, final drive, efficiency, and a reverse ratio if it can reverse
  - `ev`: motor torque curve, battery power limit, gear ratio, efficiency
- nitro, only for cars that have it: extra torque as a share of the engine's own, and how long a bottle lasts

The `road` class, the reverse ratio and nitro were added in December 2026, when road cars were asked for. Files and links from before mean the same as they did.

**`car.step(state, inputs, dt) -> state`**: `Car::new(spec)` checks the spec first. Inputs are throttle and brake (0 to 1), steer (-1 to 1, positive is left), the gear wanted (-1 is reverse) and whether the nitro button is held. Fixed timestep of 1/240 s, with rendering interpolated between steps.

## Physics targets

These come from a rough hand model, so treat them as sanity checks. Replace them with measured data from a real car when there is some.

Reference car: 300 kg with driver, 80 kW, 90% drivetrain efficiency, wheelbase 1.55 m, track 1.2 m, centre of gravity 0.30 m high, 55% of weight on the rear, rear-wheel drive, drag area 1.2 m², downforce area 2.0 m², air density 1.2 kg/m³. Tyre friction 1.4 at 750 N per tyre, falling 12% for each extra 750 N.

| Test | Target |
|---|---|
| 75 m from standstill, timed after 0.3 m of rollout | about 3.8 s, within 8% |
| Steady circle of 9.125 m radius (the skidpad driving line) | about 5.15 s a lap, within 8% |
| Same car with 30 kg more | slower at both |
| Same power, less mass | never slower in a straight line |
| Same inputs twice | identical state, bit for bit |
| Car at rest, no inputs | stays at rest with no jitter |

Where the physics stands: 75 m in 3.90 s (+2.5%) with the throttle held at the best slip, and 5.42 s a skidpad lap (+5.2%). Both are on the slow side because the hand model leaves out the inertia of the wheels and the drag of steered tyres. Flat out from the line, the wheels spin and 75 m takes about 4.13 s.

Watch out for low speed: slip ratio and slip angle divide by speed, so they need careful handling near zero.

## Track and class rules

Checked in December 2026 against the Formula Bharat 2027 rules V1.4 (25 November 2026) and the Formula Student 2026 rules. Check again when a newer version comes out.

- CV: four-stroke, 710 cc maximum
- EV: 80 kW maximum
- Acceleration: 75 m straight, with the car staged 0.30 m behind the start line
- Skidpad: inner circles 15.25 m across, outer circles 21.25 m, centres 18.25 m apart
- Autocross: under 1.5 km, at least 3 m wide, straights up to 80 m, slalom cones 7.5 to 12 m apart
- Turning circle: the car must be able to turn round inside 9 m, which sets the least steering lock
- Skidpad run: two laps of the right circle, then two of the left. The second lap of each is timed, and the run is their average
- Penalties: a cone knocked over or moved costs 0.2 s on the skidpad and 2 s elsewhere. All four wheels off the track costs 10 s in autocross and ends the run in the other two. So does missing a slalom gate, once for each slalom

The run order and penalties come from the Formula Student 2027 rules v1.0, chapters D 4 to D 6 and D 10. They haven't been compared with Formula Bharat's.

## Phases

### Phase 1: a box car that is good to drive

- [x] Repo, workspace, linting, CI that runs the tests on every push
- [x] `CarSpec` and `step()` agreed
- [x] Tests for the targets above
- [x] Physics: four wheels, load-sensitive tyres with combined slip, weight transfer, drag, downforce, rear-wheel drive
- [x] Box car on a flat plane with skidpad cones, chase camera, keyboard and gamepad
- [x] Small debug panel: speed, lateral g, load and slip at each wheel
- [x] Settings page: every `CarSpec` value adjustable, reset to the defaults, save named setups

Done when the tests pass, it holds 60 fps on a weak laptop, and the car is predictable: it slides when pushed too hard and the slide can be caught.

Where it stands: the tests pass, and the car was driven by hand and judged good in December 2026. It runs at 144 fps on Intel UHD integrated graphics, but hasn't been tried on a weaker laptop. CI passes on x86 and ARM, so native Rust and WASM give the same bits on both.

### Phase 2: a real car

- [x] Load a Formula Student car GLB in place of the box, with wheels that spin and steer. It is our own design for now, not a real car's CAD
- [x] Lap timer, cone hits and penalties, with the best run at each event kept in the browser
- [x] Acceleration and autocross tracks. The autocross is our own 456 m layout
- [x] Kari Motor Speedway, Coimbatore, as it has been since 2020: road, kerbs, runoffs, pit lane, grid, barriers and buildings. Flat, because there is no height survey good enough. Laps follow on from each other
- [x] Barriers round every track that the car can hit, and grass with less grip
- [x] Sky, clouds, sun, shadows and reflections, with a lighter setting for weak laptops. The clouds stopped drifting when the sky became a photograph, in Phase 6
- [x] Own tracks: draw one from corner to corner, or load a cone file. Kept in the browser. Tried on 24 real simulator maps: 21 can be driven, and the others are refused with a reason (a skidpad, a 20 m circle and one with 0.8 m lanes)
- [x] Steering wheel and pedals: a setup screen learns each control, and the wheel sets the front wheels' angle directly. No force feedback. Only tried with a simulated wheel so far
- [x] Screen layout: a bar with floating panels to pin, move and hide, a map and a dash
- [x] Sound: motor or engine, tyres, wind, grass, cones and barriers, made in the browser with no sound files. Measured for pitch, loudness and clipping, but still to be judged by ear
- [x] Pages: Home, Car, Track and Race, with Back and Next. The Car page has a 3D preview, colours, and five engines brought forward from Phase 4
- [x] Driver's view, with a steering wheel and arms that turn. C, or a button at the top
- [x] A steering wheel like those in single-seaters, with a live screen and shift lights
- [x] Controls the player can change: every key and gamepad button, and the side and size of the buttons on the screen. Gamepad only tried with a simulated one
- [x] Buttons on the screen for phones and tablets: pedals on the left, steering on the right, reset above it. Tried with simulated fingers at six screen sizes, not yet on a real phone
- [x] Put it online, on Cloudflare: https://outlap-game.pages.dev. Held back until players could bring their own cars

Done when five people have driven it and want another go.

### Phase 3: bring your own car (current)

- [x] Load a GLB, fix its scale and direction, reduce its triangle count in the browser
- [x] Find the four wheels, or click on them, and fill in a name, a wheelbase and a weight. The rest starts from the reference car
- [x] Cars kept in the browser, saved to a file with the set-up inside, and deleted again
- [x] Links for set-ups, colours and tracks
- [x] Limits on file size and triangle count, and checks on every file

Done when a teammate gets their own car driving in under five minutes without help.

Where it stands: tried with files made to be awkward (millimetres, z up, backwards, one single mesh, 2.2 million triangles, a car on a stand), but not yet with a real team's CAD export, or by a person who hasn't seen it before.

### Phase 4: the garage

- [ ] Motor, battery, tyres, exhaust, aero sliders. Choosing CV or EV and an engine came early, in Phase 2
- [ ] Ghost laps

Done when no single build wins every event.

### Phase 5: kart

- [x] Its own physics: solid rear axle, no suspension, inside rear wheel lifts in corners
- [x] An electric kart and a superkart to look at, and the player's own from a file
- [x] Motors of 4.8, 10 and 20 kW, and two-strokes of 60, 100, 125 and 250 cc
- [x] Sounds of their own. Listened to in December 2026, which led to one fix at the start of the electric kart
- [x] Two kart tracks: Meco Kartopia and Aruani Grid, both in Bengaluru

### Phase 6: looks

Asked for in December 2026, because the game looked like a toy. Kari's start straight was finished first, to judge the style by.

- [x] A photographed sky that lights everything, and shadows further ahead
- [x] Worn tarmac, raised kerbs, grass, garages with something in them, leafy trees and layered hills
- [x] Lacquer, carbon, panel gaps, fasteners and lettered tyres on the Formula Student car
- [x] Gloves with fingers and seams, and wrists that bend
- [x] Blur, shake, smoke and dust. No blur or shake for players who ask for less motion
- [x] The style judged by driving it, in December 2026. It turned up sleeves that came out of the gloves at full lock, which is fixed
- [x] Curved panels, joints and fasteners on the two karts
- [x] Meco and Aruani looked over all the way round
- [x] Cone tracks, players' own too, on a fenced test ground as big as the track
- [x] New pictures for the README
- [x] Reviewed as a whole. It found a car file that could crash the game, graphics memory that wasn't given back, and the builder's folder names in the compiled physics. All fixed

Done when every track and car looks as finished as Kari's start straight, and a weak laptop still holds 60 frames a second on light.

### Phase 7: road cars

Asked for in December 2026.

- [x] A third class in the physics, with a reverse gear and nitro
- [x] Three original cars: the Tarn, the Bulwark GT and the Perigee, inside and out
- [x] Four engines to choose from, with sounds of their own for a turbocharged four, a V8 and a V10. Measured for loudness and clipping, but still to be judged by ear
- [x] An automatic gearbox for every car with gears, and manual with one key
- [x] Reverse and nitro on keys, gamepad, touch and steering wheel. Only tried with a simulated gamepad and fingers so far
- [x] Set up so that a held steering key never spins them, braking or not
- [x] Driven by hand in December 2026. The handling was fine. It turned up poor mirrors, brake lights that never lit and bodies that looked like models
- [x] Brake lights on every car of ours, mirrors that work, and bodies with lamps, windows, gaps and grilles like real ones
- [ ] A deeper engine sound

Done when each of the three is fun in its own way on Kari.

### Later

A desktop version, first as the same game in a window (Tauri), then with its own renderer for DLSS and ray tracing on the same Rust physics, and force feedback for wheels. STEP import, Endurance with energy use, swappable bodywork, leaderboard with laps re-run on a server, live multiplayer.

## Open questions

- Licence for the repo.
