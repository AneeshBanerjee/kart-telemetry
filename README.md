# Kart Telemetry

A static website that analyses go-kart telemetry exported from an **Alfano 6** logger (via the ADA app) entirely in the browser. Nothing is uploaded to a server.

1. **Race details** (`index.html`): track, layout, session, driver, kart setup and weather. Saved in your browser's local storage.
2. **Upload & analyse** (`analyze.html`): drop the zipped session export and get:
   - lap times and sector splits, with in/out laps and incomplete laps filtered out (more than 7% off the best);
   - corners found automatically from the speed trace of your best lap;
   - a **best-of-each-corner** theoretical lap, built from your quickest pass through every corner, compared with your actual best and with Alfano's own theoretical lap;
   - a track map coloured by time lost per corner;
   - an interactive speed trace and running time gap against any other lap;
   - per-corner minimum speed, braking point, entry/exit speed and g-forces;
   - consistency figures and plain-language recommendations;
   - a **corner deep-dive** for every corner: zoomed GPS line of any two laps over everywhere you drove, where braking started, how long the brakes were held, peak deceleration, coasting time, where acceleration resumed, a smooth throttle target, and a lap-by-lap table.
   - lap-to-lap consistency of braking point, minimum speed, line and time in every corner;
   - a friction circle (grip used under braking, cornering and combined);
   - engine and gearing: RPM at each corner and at the end of each straight, rev-limiter detection, gearing advice;
   - theoretical best laps compared: best sectors, Alfano's `lap_theorique.csv`, best of each corner, ideal;
   - session trends (pace, corner speed, grip, top speed) with the recorded weather;
   - temperatures, when water/exhaust sensors are fitted.
   - a **driver's-eye replay** of any lap against a ghost of another, with live speed, RPM, inferred brake/gas, time gap and a mini-map; the track is rebuilt from the GPS (average line, ~8 m wide), so it is schematic.
3. **Compare sessions** (`compare.html`): every analysed session is saved in the browser; compare pace and corner times across sessions at the same track. Export/import as JSON to move between devices.

Brake and throttle are **inferred**: the Alfano 6 has no pedal sensors. Braking is deceleration above 0.3 g (accelerometer plus change in GPS speed). Throttle is acceleration compared with the hardest acceleration seen at that speed in the session, adjusted for cornering load.

## Expected zip contents

Whatever the Alfano app exports for one session, for example:

- `LAP_1_….csv`, `LAP_2_….csv`, … (10 Hz samples: RPM, GPS speed, lateral/longitudinal g, heading, lat/lon) **required**
- the session summary `SN…csv` (lap and sector times) recommended
- `lap_theorique.csv`, `meteo.txt`, `projection_orthogonale….csv` used when present

## Running locally

It is plain HTML/JS with ES modules, so serve the folder with any static server:

```
python3 -m http.server
```

then open http://localhost:8000. JSZip is vendored in `vendor/`.
