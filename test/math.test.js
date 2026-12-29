import test from "node:test";
import assert from "node:assert/strict";
import { calculateGrid, calibrateMeasurements, compareMeasurements, coverageStats, distributionExponent, estimateAnnualEnergyCost, estimateMixedColorTemperature, illuminanceAtPoint, integrateReceivedLumens, lampContributionsAtPoint, lampIlluminanceAtPoint, suggestHeight, suggestLampCount, suggestLampSpacing, summarizeGrid, validateDesign } from "../math.js";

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

test("identical lamps double lux and switching one off removes its point share", () => {
  const twoLamps = {
    ...baseDesign,
    lamps: [
      { ...baseDesign.lamps[0], name: "Left" },
      { ...baseDesign.lamps[0], name: "Right" },
    ],
  };
  assert.equal(illuminanceAtPoint(twoLamps, 0, 0), 2 * illuminanceAtPoint(baseDesign, 0, 0));
  assert.deepEqual(lampContributionsAtPoint(twoLamps, 0, 0).map(({ sharePercent }) => sharePercent), [50, 50]);
  const oneLampOff = { ...twoLamps, lamps: [twoLamps.lamps[0], { ...twoLamps.lamps[1], enabled: false }] };
  assert.equal(illuminanceAtPoint(oneLampOff, 0, 0), illuminanceAtPoint(baseDesign, 0, 0));
  assert.deepEqual(lampContributionsAtPoint(oneLampOff, 0, 0).map(({ sharePercent }) => sharePercent), [100, 0]);
});

test("bare bulbs use inverse-square isotropic intensity and dimming scales output", () => {
  const bulb = {
    ...baseDesign,
    lamps: [{ ...baseDesign.lamps[0], sourceType: "bare-bulb" }],
  };
  assert.ok(Math.abs(illuminanceAtPoint(bulb, 0, 0) - 800 / (4 * Math.PI)) < 1e-10);
  const dimmed = { ...bulb, lamps: [{ ...bulb.lamps[0], dimming: 50 }] };
  assert.ok(Math.abs(illuminanceAtPoint(dimmed, 0, 0) * 2 - illuminanceAtPoint(bulb, 0, 0)) < 1e-10);
});

test("panels, LED strips and tubes produce finite segmented-source illuminance", () => {
  for (const sourceType of ["flat-panel", "led-strip", "tube"]) {
    const design = { ...baseDesign, lamps: [{ ...baseDesign.lamps[0], sourceType }] };
    const value = illuminanceAtPoint(design, 0, 0);
    assert.ok(Number.isFinite(value) && value > 0, `${sourceType} illuminance is ${value}`);
    const summary = summarizeGrid(design, calculateGrid(design, 8, 6));
    assert.ok(summary.fluxPercent <= 100);
  }
});

test("received flux sums different source models without exceeding emitted flux", () => {
  const mixed = {
    ...baseDesign,
    lamps: [
      { ...baseDesign.lamps[0] },
      { ...baseDesign.lamps[0], sourceType: "flat-panel" },
    ],
  };
  const combined = summarizeGrid(mixed, calculateGrid(mixed, 8, 6));
  const spotlight = summarizeGrid({ ...baseDesign }, calculateGrid(baseDesign, 8, 6));
  const panelDesign = { ...baseDesign, lamps: [{ ...baseDesign.lamps[0], sourceType: "flat-panel" }] };
  const panel = summarizeGrid(panelDesign, calculateGrid(panelDesign, 8, 6));
  assert.ok(combined.reachedLumens > Math.max(spotlight.reachedLumens, panel.reachedLumens));
  assert.ok(combined.reachedLumens <= combined.emittedLumens);
});

test("mixed colour temperature is approximate and weighted by enabled emitted lumens", () => {
  const design = {
    ...baseDesign,
    lamps: [
      { ...baseDesign.lamps[0], colorTemperature: 2700 },
      { ...baseDesign.lamps[0], colorTemperature: 6500, flux: 800 },
    ],
  };
  assert.equal(estimateMixedColorTemperature(design), 4600);
  assert.equal(estimateMixedColorTemperature({ ...design, lamps: [{ ...design.lamps[0], enabled: false }, design.lamps[1]] }), 6500);
  assert.equal(estimateMixedColorTemperature({ ...design, lamps: design.lamps.map((lamp) => ({ ...lamp, enabled: false })) }), null);
});

test("annual energy cost uses active dimmed power and editable operating assumptions", () => {
  const design = {
    ...baseDesign,
    lamps: [
      { ...baseDesign.lamps[0], dimming: 50 },
      { ...baseDesign.lamps[0], enabled: false },
    ],
  };
  const result = estimateAnnualEnergyCost(design, 0.2, 8);
  assert.equal(result.powerWatts, 4);
  assert.ok(Math.abs(result.annualEnergyKwh - 11.68) < 1e-12);
  assert.ok(Math.abs(result.annualCost - 2.336) < 1e-12);
  assert.throws(() => estimateAnnualEnergyCost(design, -1, 8), /Energy price/);
});

test("lamp spacing and count suggestions are coarse geometry estimates", () => {
  const spacing = suggestLampSpacing(baseDesign);
  assert.ok(Math.abs(spacing - 2 * Math.tan(Math.PI / 3)) < 1e-12);
  const count = suggestLampCount(baseDesign, 500);
  assert.ok(count.suggestedCount >= count.currentCount);
  assert.ok(count.averageLux > 0);
  assert.equal(suggestLampSpacing({ ...baseDesign, lamps: [{ ...baseDesign.lamps[0], sourceType: "tube" }] }), null);
});

test("surface flux statistics never report more than emitted light", () => {
  const twoLamps = { ...baseDesign, lamps: [...baseDesign.lamps, { ...baseDesign.lamps[0] }] };
  const summary = summarizeGrid(twoLamps, calculateGrid(twoLamps, 20, 12));
  assert.ok(summary.reachedLumens <= summary.emittedLumens);
  assert.ok(summary.fluxPercent <= 100);
});

test("light outside the forward hemisphere of a lamp is zero", () => {
  const aimedLamp = { ...baseDesign, lamps: [{ ...baseDesign.lamps[0], tilt: 45 }] };
  assert.equal(illuminanceAtPoint(aimedLamp, -10, 0), 0);
});

test("invalid inputs are reported and rejected by calculations", () => {
  assert.match(validateDesign({ ...baseDesign, beamAngle: 0 })[0], /beam angle/);
  assert.match(validateDesign({ ...baseDesign, flux: -1 })[0], /flux/);
  assert.match(validateDesign({ ...baseDesign, targetLux: 0 })[0], /Target illuminance/);
  assert.throws(() => illuminanceAtPoint({ ...baseDesign, transmission: 101 }, 0, 0), /Transmission/);
  assert.throws(() => distributionExponent(180), /beam angle/);
});

test("room geometry rejects an outside surface or lamp while legacy designs remain valid", () => {
  const design = {
    ...baseDesign,
    room: { width: 4, length: 4, ceilingHeight: 3 },
    surface: { ...baseDesign.surface, x: 0.5, y: -0.25, height: 0.75 },
    lamps: [{ ...baseDesign.lamps[0], x: 0.25, y: 0.25, height: 1.5 }],
  };
  assert.deepEqual(validateDesign(design), []);
  assert.match(validateDesign({ ...design, lamps: [{ ...design.lamps[0], x: 3 }] })[0], /inside the room/);
  assert.match(validateDesign({ ...design, surface: { ...design.surface, x: 2 } })[0], /fit inside the room/);
  assert.deepEqual(validateDesign(baseDesign), []);
});

test("floor and four inside wall faces receive light from their inward-facing normals", () => {
  const room = { width: 4, length: 4, ceilingHeight: 3 };
  const lamp = { ...baseDesign.lamps[0], height: 0.6 };
  const wallSurface = { width: 4, depth: 3, x: 0, y: 0, height: 1.5 };
  for (const orientation of ["wall-north", "wall-east", "wall-south", "wall-west"]) {
    const design = { ...baseDesign, room, surface: { ...wallSurface, orientation }, lamps: [lamp] };
    assert.ok(illuminanceAtPoint(design, 0, 0) > 0, `${orientation} should face into the room`);
  }
  const floor = {
    ...baseDesign,
    room,
    surface: { width: 4, depth: 4, x: 0, y: 0, height: 0, orientation: "floor" },
    lamps: [lamp],
  };
  assert.ok(illuminanceAtPoint(floor, 0, 0) > 0);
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

test("the default map samples 240 columns by 160 rows", () => {
  const grid = calculateGrid(baseDesign);
  assert.equal(grid.columns, 240);
  assert.equal(grid.rows, 160);
  assert.equal(grid.cells.length, 240 * 160);
  const coverage = coverageStats(grid, 200);
  assert.equal(coverage.totalCells, grid.cells.length);
  assert.equal(coverage.cellsMeetingTarget, grid.cells.filter((cell) => cell.lux >= 200).length);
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

test("target coverage counts sampled area at or above the selected lux", () => {
  const coverage = coverageStats({ cells: [{ lux: 99 }, { lux: 100 }, { lux: 250 }] }, 100);
  assert.equal(coverage.cellsMeetingTarget, 2);
  assert.equal(coverage.totalCells, 3);
  assert.ok(Math.abs(coverage.coveragePercent - 200 / 3) < 1e-12);
  assert.throws(() => coverageStats({ cells: [] }, 100), /non-empty/);
});

test("height suggestion searches the configured range and reports coverage and uniformity", () => {
  const result = suggestHeight(baseDesign, 200, { minHeight: 0.5, maxHeight: 1.5, step: 0.5 });
  assert.ok(result.height >= 0.5 && result.height <= 1.5);
  assert.ok(result.coveragePercent >= 0 && result.coveragePercent <= 100);
  assert.ok(result.uniformity >= 0 && result.uniformity <= 1);
  assert.throws(() => suggestHeight(baseDesign, 0), /greater than 0/);
});

test("meter readings include estimated lux and percentage error", () => {
  const rows = compareMeasurements(baseDesign, [
    { x: 0, y: 0, measuredLux: 250 },
    { x: 0.2, y: 0, measuredLux: 0 },
  ]);
  assert.ok(Math.abs(rows[0].estimatedLux - 254.6479) < 0.01);
  assert.ok(Math.abs(rows[0].errorPercent - (Math.abs(rows[0].estimatedLux - 250) / 250) * 100) < 1e-10);
  assert.equal(rows[1].errorPercent, null);
  assert.throws(() => compareMeasurements(baseDesign, [{ x: 0, y: 0, measuredLux: -1 }]), /invalid/);
  assert.throws(() => compareMeasurements(baseDesign, [{ x: 1, y: 0, measuredLux: 100 }]), /outside the surface/);
  assert.throws(() => compareMeasurements({ ...baseDesign, surface: null }, []), /Surface width and depth/);
});

test("optional reading calibration shows original estimates and a separate fitted scale", () => {
  const result = calibrateMeasurements(baseDesign, [
    { x: 0, y: 0, measuredLux: 500 },
    { x: 0.2, y: 0, measuredLux: 0 },
  ]);
  assert.ok(result.factor > 1.9 && result.factor < 2.1);
  assert.equal(result.readings[0].originalLux, result.readings[0].estimatedLux);
  assert.ok(Math.abs(result.readings[0].calibratedLux - 500) < 1e-10);
  assert.ok(Math.abs(result.readings[1].calibratedLux - result.readings[1].originalLux * result.factor) < 1e-10);
  const noScale = calibrateMeasurements(baseDesign, [{ x: 0, y: 0, measuredLux: 0 }]);
  assert.equal(noScale.factor, null);
});
