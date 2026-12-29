# Lumen Field

Lumen Field is a plain HTML, CSS and JavaScript tool for exploring how one to four idealized lamps illuminate a selected horizontal work surface, floor, or inside wall face. It is a concept estimator, not lighting-design or compliance software.

![Lumen Field calculator screenshot](./lumen-field.png)

## Run it

There is no build step, backend, package install or runtime dependency. Serve the repository root with any static web server, then open the local address:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. The same static files can be hosted from the repository root on GitHub Pages.

## How to use

1. Set the room and work-surface size and position, then choose a source model and give each lamp its own name, flux, beam angle, transmission, power, dimming, colour temperature and on/off state. The mixed colour temperature is an approximate lumen-weighted average.
2. Add or edit lamp positions, heights and aim in the number inputs or drag lamps on the room plan. X and Y coordinates are measured from the surface centre; tilt is from straight down. A tapped map point shows each lamp's lux and share.
3. Optionally choose a labelled typical example preset. Preset values are editable and are not product specifications or required lighting levels.
4. Enter a target illuminance to see the sampled area meeting it. Use **Suggest a height** to compare common heights, then choose whether to apply the suggestion.
5. Move a pointer, tap, or focus the heat map and use the arrow keys to inspect a point. Add meter readings to compare measured and estimated lux.
6. Save named designs in this browser, compare them, or use JSON export/import and a share link. The link encodes design values in its URL hash; it does not upload or store them on a server.
7. Export CSV or PNG, or print a one-page design report. See [How it works](./how-it-works.html) for the formulas and limitations.

## Tests

Run all calculation tests with Node.js:

```sh
node --test
```

The GitHub Actions workflow runs the same command on every push and pull request. The tests cover the lighting model, narrow-beam lumen integration, target coverage, suggested heights and meter-error calculations.

## What it estimates

- Centre, minimum, maximum and average lux, sampled uniformity, estimated surface lumens, transmitted-flux percentage and useful lm/W.
- A colour-blind-conscious heat map with fixed/automatic scale, interpolated labelled target contour, lamp markers, zoom, pan and a centre cross-section.
- Target-area coverage and point illuminance, including each active lamp's share.
- A sampled height suggestion, meter-reading comparisons, browser-local saved designs, share links, JSON, CSV, PNG and a printable report.
- A measured-versus-estimated scatter chart and optional simple reading-based scale calibration, with the original and calibrated values kept separate. The print report includes the current map and lamp settings.
- Editable examples for ambient light, reading, drawing and detail work; coarse footprint/count helpers; an annual energy-cost estimate from the entered rate and hours.
- Side-by-side comparison of two to four saved designs.
- Centimetre/metre inputs, a three-step beginner guide, undo/redo and browser-local autosave.

## Limitations

The model uses simplified source shapes and a cosine-power spotlight distribution. It includes direct light only: no reflections, furniture, occlusion, shadows, daylight or measured fixture photometry. Room faces can be selected individually; they are not a complete multi-surface lighting solution. Lux maps and target coverage are sampled; the separate angular lumen estimate is also numerical and can be approximate near surface boundaries. Height suggestions use a coarse search and grid. Presets are editable examples, not standards or product claims.

Do not use this app in place of measurements, fixture-specific IES/LDT files, professional lighting analysis, or a compliance or safety calculation. See [the model guide](./how-it-works.html) for details.

## Roadmap

- Read measured IES/LDT photometric files.
- Model reflections, occlusion and more detailed room or fixture geometry.
- Add optional sample resolution controls and visualizations for measurement differences.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the lightweight development and issue-reporting guide. Bug reports and feature requests can use the templates under `.github/ISSUE_TEMPLATE`.

## License

MIT. See [LICENSE](./LICENSE).
