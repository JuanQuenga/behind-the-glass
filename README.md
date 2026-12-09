# Behind the Glass

A long pane of frosted glass printed with type; a hand behind it presses the glass along one
screen at a time. Three.js on WebGL2 (needs `EXT_color_buffer_float`).

```sh
npm install
npm run dev -- --host     # http://localhost:5173 (and your LAN address)
npm run build             # static site in dist/
```

URL flags: `?gui=0` hide controls (`h` toggles) · `?mode=stain` fingerprints and smears ·
`?seed=N` repeatable motion · `?wave=0` skip the hello wave on load · `?probe` on-screen glitch
counter · `?msaa=0` no multisampling.

Input: wheel / trackpad gesture, swipe (36px), arrows, Page Up/Down, Space (Shift+Space back).
One input = one pane; one more is queued while moving, extra ones are dropped.

Layout: `src/hand/` (glTF reader + Loop subdivision, rig, behaviour), `src/render/` (layered blur,
composite, stain tiles), `src/sections.js` (the six spreads), `tools/` (headless checks:
`tools/shoot.mjs`, `tools/glitch-probe.mjs`).

Hand model: `generic-hand` left from WebXR Input Profiles (@webxr-input-profiles/assets, MIT).

## Credits

- Concept, motion timing and look follow the "Move by Hand" / 曇りガラスの手 experiment by
  nagasawa_item ([demo](https://glass-hand.item-demo-466.pages.dev/experiments/glass-hand/),
  [video](https://x.com/nagasawa_item/status/2129172036773900725)). This is an independent
  reimplementation; the code, copy and layouts here are new.
- Hand model: WebXR Input Profiles `generic-hand` (MIT).
