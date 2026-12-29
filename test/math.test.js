import test from "node:test";
import assert from "node:assert/strict";
import { calculateGrid, distributionExponent, illuminanceAtPoint, integrateReceivedLumens, lampIlluminanceAtPoint, summarizeGrid, validateDesign } from "../math.js";

const baseDesign = {
  flux: 800,
  beamAngle: 120,
  transmission: 100,
  power: 8,
  surface: { width: 1.2, depth: 0.8 },
  lamps: [{ x: 0, y: 0, height: 1, tilt: 0, direction: 0 }],
};

test("800 lm, 120 degree beam at 1 m gives about 254.6 lux directly below", () => {
  assert.ok(Math.abs(illuminanceAtPoint(baseDesign, 0, 0) - 254.6479) < 0.01);
  assert.ok(Math.abs(distributionExponent(120) - 1) < 1e-12);
});

test("a centered lamp produces symmetric illuminance on opposite sides", () => {
  const left = illuminanceAtPoint(baseDesign, -0.3, 0.2);
  const right = illuminanceAtPoint(baseDesign, 0.3, 0.2);
  assert.ok(Math.abs(left - right) < 1e-10);
});

test("illuminance from multiple lamps sums their individual contributions", () => {
  const twoLamps = { ...baseDesign, lamps: [...baseDesign.lamps, { ...baseDesign.lamps[0] }] };
  assert.equal(illuminanceAtPoint(twoLamps, 0, 0), 2 * lampIlluminanceAtPoint(baseDesign, baseDesign.lamps[0], 0, 0));
});

test("light outside the forward hemisphere of a lamp is zero", () => {
  const aimedLamp = { ...baseDesign, lamps: [{ ...baseDesign.lamps[0], tilt: 45 }] };
  assert.equal(illuminanceAtPoint(aimedLamp, -10, 0), 0);
});

test("invalid inputs are reported and rejected by calculations", () => {
  assert.match(validateDesign({ ...baseDesign, beamAngle: 0 })[0], /beam angle/);
  assert.match(validateDesign({ ...baseDesign, flux: -1 })[0], /flux/);
  assert.throws(() => illuminanceAtPoint({ ...baseDesign, transmission: 101 }, 0, 0), /Transmission/);
  assert.throws(() => distributionExponent(180), /beam angle/);
});

test("grid summary reports surface area light and uniformity", () => {
  const grid = calculateGrid(baseDesign, 10, 8);
  const summary = summarizeGrid(baseDesign, grid);
  assert.equal(grid.cells.length, 80);
  assert.ok(summary.maximum >= summary.average);
  assert.ok(summary.average >= summary.minimum);
  assert.ok(summary.reachedLumens > 0);
  assert.ok(summary.uniformity >= 0 && summary.uniformity <= 1);
  const twoLamps = { ...baseDesign, lamps: [...baseDesign.lamps, { ...baseDesign.lamps[0] }] };
  assert.ok(Math.abs(summarizeGrid(twoLamps, calculateGrid(twoLamps, 10, 8)).lumensPerWatt - summary.lumensPerWatt) < 1e-10);
});

test("narrow beams integrate accurately over a 3 by 3 metre surface", () => {
  for (const beamAngle of [1, 3, 5]) {
    const design = {
      ...baseDesign,
      beamAngle,
      surface: { width: 3, depth: 3 },
      lamps: [{ ...baseDesign.lamps[0], height: 1 }],
    };
    const grid = calculateGrid(design);
    const summary = summarizeGrid(design, grid);
    assert.ok(summary.fluxPercent <= 100.5, `${beamAngle}° beam reports ${summary.fluxPercent}%`);
    assert.ok(Math.abs(integrateReceivedLumens(design) - design.flux) <= design.flux * 0.005);
  }
});
