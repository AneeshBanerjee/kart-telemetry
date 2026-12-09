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
   - consistency figures and plain-language recommendations.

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
