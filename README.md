# Lumen Field

Lumen Field is a browser-based lamp-light calculator for industrial design students. Explore approximate illuminance over a horizontal surface, inspect a heat map and side view, compare saved concepts, and export the sampled results.

## Run it

Serve the repository root with any static web server (for example, run `python3 -m http.server` and open `http://localhost:8000`). The app uses plain HTML, CSS and JavaScript ES modules, has no build step, backend, API keys or runtime dependencies, and can be hosted from the repository root on GitHub Pages.

Run the calculation tests with Node.js:

```sh
node --test
```

## What it does

- Estimates a horizontal work plane using 1–4 lamps, with per-lamp position, height, tilt and direction.
- Sets shared per-lamp luminous flux, full beam angle, shade transmission and electrical power, plus surface width and depth.
- Shows center, minimum, maximum and average illuminance, uniformity (minimum / average), estimated lumens reaching the surface, captured-flux percentage and useful lm/W.
- Renders a heat map with a lux scale and a projected side view of the lamps and beam edges.
- Saves named concepts to local browser storage, loads them, and compares two concepts side by side.
- Exports sampled X/Y/lux values as CSV and the heat map as PNG; supports light/dark themes and responsive layouts.

## Model and formulas

For full beam angle \(\beta\), the half-angle is \(\beta/2\), and the cosine-power exponent is:

\[
m = \frac{-\ln(2)}{\ln(\cos(\beta/2))}
\]

The intensity in the lamp's aim direction at angle \(\theta\) is:

\[
I(\theta) = \frac{(m+1)\Phi T}{2\pi}\cos^m(\theta)
\]

where \(\Phi\) is luminous flux and \(T\) is shade transmission as a fraction. Intensity is zero beyond 90° from the aim vector. For a point on the horizontal surface, each lamp contributes:

\[
E = \frac{I(\theta)\cos(\alpha)}{r^2}
\]

where \(r\) is the distance to that point and \(\alpha\) is the angle of incidence from the surface normal. Contributions from all lamps are summed. The displayed surface lumens are a numerical area integration of illuminance samples across the selected rectangle; flux percentage uses transmitted source lumens from all lamps. Useful lm/W divides those received lumens by the combined electrical power of all lamps.

## Assumptions and limitations

This is an estimate using ideal point sources and a cosine-power intensity distribution. It models direct light only: there are no reflections, inter-reflections, occlusion, finite fixture size, lens details, photometric files, or measured material properties. Surface integration and heat maps are sampled numerical estimates. It is not a replacement for measurement, a lighting simulation, or fixture photometric files; do not use it as a compliance or safety calculation.

## Roadmap

- Photometric-file (IES/LDT) input and fixture-specific intensity distributions.
- Reflections, occlusion and material response.
- More detailed fixture and room geometry.
- Save/share design files beyond the current browser.

## License

MIT. See [LICENSE](./LICENSE).
