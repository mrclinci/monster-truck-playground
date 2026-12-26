# Monster Truck Playground

A calm, colourful, open-world monster truck sandbox for children (including autistic children).
There is no way to lose: no timers, scores, lives, fuel, missions or failure messages.
Crash, jump, flip and smash things — the truck recovers itself and everything regenerates.

Built with **Three.js**, **cannon-es** and **Vite**. All graphics and sounds are procedural:
no downloaded assets, no API keys, no accounts, no backend.

## Run it

```bash
npm install
npm run dev
```

Open the printed URL (also works from a tablet on the same Wi-Fi via the "Network" address).

## Build a static site

```bash
npm run build
```

Upload the `dist/` folder to any static host (GitHub Pages, Netlify, an S3 bucket, a USB stick with a local server…).
Paths are relative, so it also works from a sub-folder.

## Controls

| Action | Keyboard | Touch | Gamepad |
| --- | --- | --- | --- |
| Drive / reverse | W / S or ↑ / ↓ | green / red pedals | RT / LT |
| Steer | A / D or ← / → | big ◀ ▶ buttons (or tilt) | left stick |
| Brake | Space | red pedal | LT |
| Turbo (unlimited) | Shift | ⚡ | X / RB |
| Super jump | J | ⬆ | A |
| Horn | H (hold) | 📢 | B |
| Recover truck | R | ✔ | Y |
| Change camera | C | 📷 | Back |
| Change truck | T | 🚚 | — |
| Menu | Esc / P | 🏠 | Start |

Multiple touches work at the same time (steer and accelerate together).

## Accessibility

* **Easy Mode** – the truck drives itself, the child only steers (auto-drive, steering + braking helpers, simple buttons, gentler top speed).
* Automatic driving, steering helper, braking helper, adjustable top speed and steering strength.
* Fewer effects, calm camera (slower, level horizon, no zoom kicks), simple buttons.
* Volume, engine sound on/off, mute all. Audio runs through a compressor so nothing is sudden or loud.
* No flashing lights, no shaking camera, no motion blur, no negative feedback.

Settings and the chosen truck are saved in `localStorage`.

## Performance

* Graphics presets Low / Medium / High (Auto picks Medium on phones and tablets) — applied on reload.
* Automatic render-resolution scaling keeps the frame rate smooth on slower devices.
* Instanced meshes for trees, rocks, grass, flowers, crates, barrels and fences; merged static geometry.
* Fixed 60 Hz physics with interpolation, SAP broadphase, sleeping props.

## Project layout

```
src/
  main.js              bootstrap, game loop, wiring
  settings.js          persistent settings + Easy Mode
  physics.js           cannon-es world, collision groups, convex helpers
  input.js             keyboard, multi-touch, tilt, gamepad
  camera.js            chase / wide / driver / menu cameras
  audio.js             procedural Web Audio engine, effects, ambience
  textures.js          canvas textures (liveries, crates, tyres…)
  vehicle/truck.js     arcade raycast-suspension truck, assists, auto-recovery
  vehicle/truckModels.js  six procedural monster trucks
  world/terrain.js     heightmap: arena, hills, mountain trail, river, pond, mud
  world/structures.js  ramps, loop-the-loop, bridges, tunnel, giant playground
  world/destructibles.js crates, fences, barrels, pins, balls, crushable cars
  world/nature.js      trees, rocks, bushes, grass, flowers
  world/water.js       river, pond, mud surfaces
  fx/particles.js      pooled particles + debris
  ui/                  menus, HUD, icons
```
