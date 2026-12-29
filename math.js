const radians = (degrees) => (degrees * Math.PI) / 180;

export function validateDesign(design) {
  const errors = [];
  if (!design || typeof design !== "object") return ["Design is required."];

  if (design.flux !== undefined && (!Number.isFinite(design.flux) || design.flux <= 0)) errors.push("Luminous flux must be greater than 0 lm.");
  if (design.beamAngle !== undefined && (!Number.isFinite(design.beamAngle) || design.beamAngle < 1 || design.beamAngle > 170)) {
    errors.push("Full beam angle must be between 1 and 170 degrees.");
  }
  if (design.transmission !== undefined && (!Number.isFinite(design.transmission) || design.transmission < 0 || design.transmission > 100)) {
    errors.push("Transmission must be between 0 and 100 percent.");
  }
  if (design.targetLux !== undefined && (!Number.isFinite(design.targetLux) || design.targetLux <= 0)) {
    errors.push("Target illuminance must be greater than 0 lux.");
  }
  if (design.power !== undefined && (!Number.isFinite(design.power) || design.power <= 0)) errors.push("Electrical power must be greater than 0 W.");
  if (!design.surface || !Number.isFinite(design.surface.width) || design.surface.width <= 0
    || !Number.isFinite(design.surface.depth) || design.surface.depth <= 0) {
    errors.push("Surface width and depth must be greater than 0 m.");
  }
  if (design.surface && ["x", "y", "height"].some((key) => design.surface[key] !== undefined
    && !Number.isFinite(design.surface[key]))) {
    errors.push("Work surface position and height must be finite values.");
  }
  if (design.room !== undefined) {
    const { width, length, ceilingHeight } = design.room ?? {};
    if (![width, length, ceilingHeight].every((value) => Number.isFinite(value) && value > 0)) {
      errors.push("Room width, length and ceiling height must be greater than 0 m.");
    } else if (design.surface && Number.isFinite(design.surface.width) && Number.isFinite(design.surface.depth)) {
      const surfaceX = design.surface.x ?? 0;
      const surfaceY = design.surface.y ?? 0;
      const surfaceHeight = design.surface.height ?? 0;
      const orientation = design.surface.orientation ?? "horizontal";
      if (!["horizontal", "floor", "wall-north", "wall-south", "wall-east", "wall-west"].includes(orientation)) {
        errors.push("Choose a supported work surface or room face.");
      } else if (orientation === "wall-north" || orientation === "wall-south") {
        if (Math.abs(surfaceX) + design.surface.width / 2 > width / 2
          || surfaceHeight - design.surface.depth / 2 < 0
          || surfaceHeight + design.surface.depth / 2 > ceilingHeight) {
          errors.push("The work surface must fit inside the room and below its ceiling.");
        }
      } else if (orientation === "wall-east" || orientation === "wall-west") {
        if (Math.abs(surfaceY) + design.surface.width / 2 > length / 2
          || surfaceHeight - design.surface.depth / 2 < 0
          || surfaceHeight + design.surface.depth / 2 > ceilingHeight) {
          errors.push("The work surface must fit inside the room and below its ceiling.");
        }
      } else if (Math.abs(surfaceX) + design.surface.width / 2 > width / 2
        || Math.abs(surfaceY) + design.surface.depth / 2 > length / 2
        || (orientation === "horizontal" && (surfaceHeight < 0 || surfaceHeight >= ceilingHeight))) {
        errors.push("The work surface must fit inside the room and below its ceiling.");
      }
    }
  }
  if (!Array.isArray(design.lamps) || design.lamps.length < 1 || design.lamps.length > 4) {
    errors.push("A design must contain between 1 and 4 lamps.");
  } else {
    design.lamps.forEach((lamp, index) => {
      if (!lamp || ![lamp.x, lamp.y, lamp.height, lamp.tilt, lamp.direction].every(Number.isFinite)
        || lamp.height <= 0 || lamp.tilt < 0 || lamp.tilt > 89) {
        errors.push(`Lamp ${index + 1} has invalid position or aim values.`);
      }
      if (lamp) {
        const specification = lampSpecification(design, lamp);
        if (!Number.isFinite(specification.flux) || specification.flux <= 0
          || !Number.isFinite(specification.beamAngle) || specification.beamAngle < 1 || specification.beamAngle > 170
          || !Number.isFinite(specification.transmission) || specification.transmission < 0 || specification.transmission > 100
          || !Number.isFinite(specification.power) || specification.power <= 0
          || !["spotlight", "bare-bulb", "flat-panel", "led-strip", "tube"].includes(specification.sourceType)
          || !Number.isFinite(specification.dimming) || specification.dimming < 0 || specification.dimming > 100
          || !Number.isFinite(specification.colorTemperature) || specification.colorTemperature < 1800 || specification.colorTemperature > 10000
          || !Number.isFinite(specification.sourceLength) || specification.sourceLength <= 0
          || !Number.isFinite(specification.sourceWidth) || specification.sourceWidth <= 0
          || (lamp.name !== undefined && typeof lamp.name !== "string")
          || (lamp.enabled !== undefined && typeof lamp.enabled !== "boolean")) {
          errors.push(`Lamp ${index + 1} has invalid specification values.`);
        }
        if (design.room && Number.isFinite(design.room.width) && Number.isFinite(design.room.length)
          && Number.isFinite(design.room.ceilingHeight) && design.surface
          && [lamp.x, lamp.y, lamp.height].every(Number.isFinite)) {
          const worldX = (design.surface.x ?? 0) + lamp.x;
          const worldY = (design.surface.y ?? 0) + lamp.y;
          const surfaceHeight = design.surface.height ?? 0;
          if (Math.abs(worldX) > design.room.width / 2 || Math.abs(worldY) > design.room.length / 2
            || surfaceHeight + lamp.height > design.room.ceilingHeight) {
            errors.push(`Lamp ${index + 1} must stay inside the room.`);
          }
        }
      }
    });
  }
  return errors;
}

export function estimateMixedColorTemperature(design) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  let weightedTemperature = 0;
  let emittedLumens = 0;
  design.lamps.forEach((lamp) => {
    if (lamp.enabled === false) return;
    const specification = lampSpecification(design, lamp);
    const contribution = specification.flux * (specification.transmission / 100) * (specification.dimming / 100);
    weightedTemperature += specification.colorTemperature * contribution;
    emittedLumens += contribution;
  });
  return emittedLumens > 0 ? weightedTemperature / emittedLumens : null;
}

export function estimateAnnualEnergyCost(design, pricePerKwh, hoursPerDay) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Number.isFinite(pricePerKwh) || pricePerKwh < 0
    || !Number.isFinite(hoursPerDay) || hoursPerDay < 0 || hoursPerDay > 24) {
    throw new RangeError("Energy price must be 0 or greater and daily hours must be between 0 and 24.");
  }
  const powerWatts = design.lamps.reduce((total, lamp) => {
    if (lamp.enabled === false) return total;
    const specification = lampSpecification(design, lamp);
    return total + specification.power * (specification.dimming / 100);
  }, 0);
  const annualEnergyKwh = (powerWatts / 1000) * hoursPerDay * 365;
  return { powerWatts, annualEnergyKwh, annualCost: annualEnergyKwh * pricePerKwh };
}

export function suggestLampSpacing(design) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  const diameters = design.lamps
    .filter((lamp) => lamp.enabled !== false && lampSpecification(design, lamp).sourceType === "spotlight")
    .map((lamp) => {
      const specification = lampSpecification(design, lamp);
      return 2 * lamp.height * Math.tan(radians(specification.beamAngle / 2));
    });
  return diameters.length ? diameters.reduce((sum, diameter) => sum + diameter, 0) / diameters.length : null;
}

export function suggestLampCount(design, targetLux) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Number.isFinite(targetLux) || targetLux <= 0) {
    throw new RangeError("Target illuminance must be greater than 0 lux.");
  }
  const activeLamps = design.lamps.filter((lamp) => lamp.enabled !== false);
  if (!activeLamps.length) return { currentCount: 0, suggestedCount: 1, averageLux: 0 };
  const sampleDesign = { ...design, lamps: activeLamps };
  const grid = calculateGrid(sampleDesign, 25, 17);
  const averageLux = grid.cells.reduce((sum, cell) => sum + cell.lux, 0) / grid.cells.length;
  const suggestedCount = averageLux > 0 ? Math.max(activeLamps.length, Math.ceil(activeLamps.length * targetLux / averageLux)) : activeLamps.length;
  return { currentCount: activeLamps.length, suggestedCount, averageLux };
}

export function distributionExponent(beamAngle) {
  if (!Number.isFinite(beamAngle) || beamAngle < 1 || beamAngle > 170) {
    throw new RangeError("Full beam angle must be between 1 and 170 degrees.");
  }
  const halfAngle = radians(beamAngle / 2);
  return -Math.LN2 / Math.log(Math.cos(halfAngle));
}

function lampSpecification(design, lamp) {
  return {
    flux: lamp.flux ?? design.flux,
    beamAngle: lamp.beamAngle ?? design.beamAngle,
    transmission: lamp.transmission ?? design.transmission,
    power: lamp.power ?? design.power,
    sourceType: lamp.sourceType ?? "spotlight",
    dimming: lamp.dimming ?? 100,
    colorTemperature: lamp.colorTemperature ?? 4000,
    sourceLength: lamp.sourceLength ?? 1,
    sourceWidth: lamp.sourceWidth ?? 0.3,
  };
}

function aimVector(lamp) {
  const tilt = radians(lamp.tilt);
  const direction = radians(lamp.direction);
  return {
    x: Math.sin(tilt) * Math.cos(direction),
    y: Math.sin(tilt) * Math.sin(direction),
    z: -Math.cos(tilt),
  };
}

function surfacePoint(design, x, y) {
  const { surface, room } = design;
  const centerX = surface.x ?? 0;
  const centerY = surface.y ?? 0;
  const height = surface.height ?? 0;
  switch (surface.orientation ?? "horizontal") {
    case "floor":
      return { x: centerX + x, y: centerY + y, z: 0, normal: { x: 0, y: 0, z: 1 } };
    case "wall-north":
      return { x: centerX + x, y: room.length / 2, z: height + y, normal: { x: 0, y: -1, z: 0 } };
    case "wall-south":
      return { x: centerX + x, y: -room.length / 2, z: height + y, normal: { x: 0, y: 1, z: 0 } };
    case "wall-east":
      return { x: room.width / 2, y: centerY + x, z: height + y, normal: { x: -1, y: 0, z: 0 } };
    case "wall-west":
      return { x: -room.width / 2, y: centerY + x, z: height + y, normal: { x: 1, y: 0, z: 0 } };
    default:
      return { x: centerX + x, y: centerY + y, z: height, normal: { x: 0, y: 0, z: 1 } };
  }
}

function lampPoint(design, lamp, offsetX = 0, offsetY = 0) {
  return {
    x: (design.surface.x ?? 0) + lamp.x + offsetX,
    y: (design.surface.y ?? 0) + lamp.y + offsetY,
    z: (design.surface.height ?? 0) + lamp.height,
  };
}

function pointIlluminanceFromSource(design, lamp, source, point, normal, sourceType, flux, sourceAim) {
  const dx = point.x - source.x;
  const dy = point.y - source.y;
  const dz = point.z - source.z;
  const distanceSquared = dx * dx + dy * dy + dz * dz;
  const distance = Math.sqrt(distanceSquared);
  if (distance === 0) return 0;
  const receiverCosine = (normal.x * -dx + normal.y * -dy + normal.z * -dz) / distance;
  if (receiverCosine <= 0) return 0;
  if (sourceType === "bare-bulb" || sourceType === "tube") {
    return (flux / (4 * Math.PI)) * receiverCosine / distanceSquared;
  }
  const sourceCosine = (sourceAim.x * dx + sourceAim.y * dy + sourceAim.z * dz) / distance;
  if (sourceCosine <= 0) return 0;
  if (sourceType === "flat-panel" || sourceType === "led-strip") {
    return (flux / Math.PI) * sourceCosine * receiverCosine / distanceSquared;
  }
  const cosineTheta = sourceCosine;
  const exponent = distributionExponent(lampSpecification(design, lamp).beamAngle);
  const intensity = ((exponent + 1) * flux) / (2 * Math.PI) * cosineTheta ** exponent;
  return intensity * receiverCosine / distanceSquared;
}

export function lampIlluminanceAtPoint(design, lamp, x, y) {
  if (lamp.enabled === false) return 0;
  const specification = lampSpecification(design, lamp);
  const totalFlux = specification.flux * (specification.transmission / 100) * (specification.dimming / 100);
  if (totalFlux <= 0) return 0;
  const point = surfacePoint(design, x, y);
  const sourceType = specification.sourceType;
  if (sourceType === "spotlight" || sourceType === "bare-bulb") {
    return pointIlluminanceFromSource(
      design, lamp, lampPoint(design, lamp), point, point.normal, sourceType, totalFlux, aimVector(lamp),
    );
  }
  const segmentCount = sourceType === "flat-panel" ? 9 : 8;
  const sourceAim = aimVector(lamp);
  const sourceDirection = radians(lamp.direction);
  const along = { x: Math.cos(sourceDirection), y: Math.sin(sourceDirection) };
  const across = { x: -Math.sin(sourceDirection), y: Math.cos(sourceDirection) };
  const panelSide = sourceType === "flat-panel" ? 3 : segmentCount;
  let total = 0;
  for (let index = 0; index < segmentCount; index += 1) {
    const row = sourceType === "flat-panel" ? Math.floor(index / panelSide) : 0;
    const column = sourceType === "flat-panel" ? index % panelSide : index;
    const alongOffset = sourceType === "flat-panel"
      ? ((column + 0.5) / panelSide - 0.5) * specification.sourceLength
      : ((index + 0.5) / segmentCount - 0.5) * specification.sourceLength;
    const acrossOffset = sourceType === "flat-panel"
      ? ((row + 0.5) / panelSide - 0.5) * specification.sourceWidth
      : 0;
    const source = lampPoint(design, lamp,
      along.x * alongOffset + across.x * acrossOffset,
      along.y * alongOffset + across.y * acrossOffset);
    const segmentType = sourceType === "tube" ? "tube" : "flat-panel";
    total += pointIlluminanceFromSource(
      design, lamp, source, point, point.normal, segmentType, totalFlux / segmentCount, sourceAim,
    );
  }
  return total;
}

export function lampContributionsAtPoint(design, x, y) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  const contributions = design.lamps.map((lamp, index) => ({
    name: lamp.name?.trim() || `Lamp ${index + 1}`,
    lux: lampIlluminanceAtPoint(design, lamp, x, y),
  }));
  const total = contributions.reduce((sum, contribution) => sum + contribution.lux, 0);
  return contributions.map((contribution) => ({
    ...contribution,
    sharePercent: total > 0 ? (contribution.lux / total) * 100 : 0,
  }));
}

export function illuminanceAtPoint(design, x, y) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  return design.lamps.reduce((total, lamp) => total + lampIlluminanceAtPoint(design, lamp, x, y), 0);
}

export function calculateGrid(design, columns = 240, rows = 160) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Number.isInteger(columns) || columns < 1 || !Number.isInteger(rows) || rows < 1) {
    throw new RangeError("Grid dimensions must be positive integers.");
  }

  const cells = [];
  const cellWidth = design.surface.width / columns;
  const cellDepth = design.surface.depth / rows;
  for (let row = 0; row < rows; row += 1) {
    const y = -design.surface.depth / 2 + (row + 0.5) * cellDepth;
    for (let column = 0; column < columns; column += 1) {
      const x = -design.surface.width / 2 + (column + 0.5) * cellWidth;
      cells.push({ x, y, lux: illuminanceAtPoint(design, x, y) });
    }
  }
  return { columns, rows, cellWidth, cellDepth, cells };
}

export function integrateReceivedLumens(design, radialSamples = 128, azimuthSamples = 720) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Number.isInteger(radialSamples) || radialSamples < 1
    || !Number.isInteger(azimuthSamples) || azimuthSamples < 1) {
    throw new RangeError("Integration sample counts must be positive integers.");
  }

  const { width, depth } = design.surface;
  const minX = -width / 2;
  const maxX = width / 2;
  const minY = -depth / 2;
  const maxY = depth / 2;
  const azimuthDirections = Array.from({ length: azimuthSamples }, (_, index) => {
    const angle = (2 * Math.PI * (index + 0.5)) / azimuthSamples;
    return [Math.cos(angle), Math.sin(angle)];
  });
  let reachedLumens = 0;

  for (const lamp of design.lamps) {
    if (lamp.enabled === false) continue;
    const specification = lampSpecification(design, lamp);
    const sourceLumens = specification.flux * (specification.transmission / 100) * (specification.dimming / 100);
    if (specification.sourceType !== "spotlight" || design.surface.orientation?.startsWith("wall-")) {
      const samples = 80;
      const cellArea = (width * depth) / (samples * samples);
      let lampReachedLumens = 0;
      for (let row = 0; row < samples; row += 1) {
        const y = minY + ((row + 0.5) / samples) * depth;
        for (let column = 0; column < samples; column += 1) {
          const x = minX + ((column + 0.5) / samples) * width;
          lampReachedLumens += lampIlluminanceAtPoint(design, lamp, x, y) * cellArea;
        }
      }
      reachedLumens += Math.min(lampReachedLumens, sourceLumens);
      continue;
    }
    const exponent = distributionExponent(specification.beamAngle);
    const tilt = radians(lamp.tilt);
    const direction = radians(lamp.direction);
    const aim = {
      x: Math.sin(tilt) * Math.cos(direction),
      y: Math.sin(tilt) * Math.sin(direction),
      z: -Math.cos(tilt),
    };
    const basisA = {
      x: Math.cos(tilt) * Math.cos(direction),
      y: Math.cos(tilt) * Math.sin(direction),
      z: Math.sin(tilt),
    };
    const basisB = { x: -Math.sin(direction), y: Math.cos(direction), z: 0 };
    let raysInside = 0;

    for (let radial = 0; radial < radialSamples; radial += 1) {
      const fluxQuantile = (radial + 0.5) / radialSamples;
      const cosine = (1 - fluxQuantile) ** (1 / (exponent + 1));
      const sine = Math.sqrt(1 - cosine * cosine);
      for (const [cosAngle, sinAngle] of azimuthDirections) {
        const rayX = aim.x * cosine + sine * (basisA.x * cosAngle + basisB.x * sinAngle);
        const rayY = aim.y * cosine + sine * (basisA.y * cosAngle + basisB.y * sinAngle);
        const rayZ = aim.z * cosine + sine * (basisA.z * cosAngle + basisB.z * sinAngle);
        if (rayZ >= 0) continue;
        const distanceToSurface = lamp.height / -rayZ;
        const x = lamp.x + rayX * distanceToSurface;
        const y = lamp.y + rayY * distanceToSurface;
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) raysInside += 1;
      }
    }

    reachedLumens += Math.min(sourceLumens, sourceLumens * raysInside / (radialSamples * azimuthSamples));
  }

  return reachedLumens;
}

export function summarizeGrid(design, grid) {
  const values = grid.cells.map((cell) => cell.lux);
  const sum = values.reduce((total, value) => total + value, 0);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const average = sum / values.length;
  const activeLamps = design.lamps.filter((lamp) => lamp.enabled !== false);
  const sourceLumens = activeLamps.reduce((total, lamp) => {
    const specification = lampSpecification(design, lamp);
    return total + specification.flux * (specification.transmission / 100) * (specification.dimming / 100);
  }, 0);
  const reachedLumens = Math.min(sourceLumens, integrateReceivedLumens(design));
  const power = activeLamps.reduce((total, lamp) => total + lampSpecification(design, lamp).power
    * (lampSpecification(design, lamp).dimming / 100), 0);
  return {
    center: illuminanceAtPoint(design, 0, 0),
    minimum,
    maximum,
    average,
    uniformity: average > 0 ? minimum / average : 0,
    emittedLumens: sourceLumens,
    reachedLumens,
    fluxPercent: sourceLumens > 0 ? (reachedLumens / sourceLumens) * 100 : 0,
    lumensPerWatt: power > 0 ? reachedLumens / power : 0,
  };
}

export function coverageStats(grid, targetLux) {
  if (!Number.isFinite(targetLux) || targetLux < 0) {
    throw new RangeError("Target illuminance must be 0 lux or greater.");
  }
  if (!grid || !Array.isArray(grid.cells) || grid.cells.length === 0) {
    throw new RangeError("A non-empty illuminance grid is required.");
  }
  const cellsMeetingTarget = grid.cells.filter((cell) => cell.lux >= targetLux).length;
  return {
    cellsMeetingTarget,
    totalCells: grid.cells.length,
    coveragePercent: (cellsMeetingTarget / grid.cells.length) * 100,
  };
}

export function suggestHeight(design, targetLux, { minHeight = 0.3, maxHeight = 5, step = 0.1 } = {}) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Number.isFinite(targetLux) || targetLux <= 0) {
    throw new RangeError("Target illuminance must be greater than 0 lux.");
  }
  if (!Number.isFinite(minHeight) || minHeight <= 0 || !Number.isFinite(maxHeight)
    || maxHeight < minHeight || !Number.isFinite(step) || step <= 0) {
    throw new RangeError("Height search range and step must be positive and ordered.");
  }
  if (design.room) {
    maxHeight = Math.min(maxHeight, design.room.ceilingHeight - (design.surface.height ?? 0));
    if (maxHeight < minHeight) throw new RangeError("The room ceiling is below the minimum suggested lamp height.");
  }
  const candidateCount = Math.floor((maxHeight - minHeight) / step) + 1;
  if (candidateCount > 200) throw new RangeError("Height search is limited to 200 candidates.");

  let best = null;
  for (let index = 0; index < candidateCount; index += 1) {
    const height = minHeight + index * step;
    const candidate = {
      ...design,
      lamps: design.lamps.map((lamp) => ({ ...lamp, height })),
    };
    const grid = calculateGrid(candidate, 25, 17);
    const coverage = coverageStats(grid, targetLux);
    const values = grid.cells.map((cell) => cell.lux);
    const average = values.reduce((total, value) => total + value, 0) / values.length;
    const minimum = Math.min(...values);
    const uniformity = average > 0 ? minimum / average : 0;
    if (!best || coverage.coveragePercent > best.coveragePercent
      || (coverage.coveragePercent === best.coveragePercent && uniformity > best.uniformity)) {
      best = { height, coveragePercent: coverage.coveragePercent, uniformity };
    }
  }
  return best;
}

export function compareMeasurements(design, measurements) {
  const errors = validateDesign(design);
  if (errors.length) throw new RangeError(errors.join(" "));
  if (!Array.isArray(measurements)) throw new RangeError("Measurement readings must be an array.");
  return measurements.map((reading, index) => {
    if (!reading || ![reading.x, reading.y, reading.measuredLux].every(Number.isFinite)
      || reading.measuredLux < 0) {
      throw new RangeError(`Measurement ${index + 1} has invalid coordinates or lux.`);
    }
    if (Math.abs(reading.x) > design.surface.width / 2 || Math.abs(reading.y) > design.surface.depth / 2) {
      throw new RangeError(`Measurement ${index + 1} coordinates are outside the surface.`);
    }
    const estimatedLux = illuminanceAtPoint(design, reading.x, reading.y);
    return {
      ...reading,
      estimatedLux,
      errorPercent: reading.measuredLux > 0
        ? (Math.abs(estimatedLux - reading.measuredLux) / reading.measuredLux) * 100
        : null,
    };
  });
}

export function calibrateMeasurements(design, measurements) {
  const comparisons = compareMeasurements(design, measurements);
  const usable = comparisons.filter((reading) => reading.measuredLux > 0 && reading.estimatedLux > 0);
  const factor = usable.length
    ? usable.reduce((sum, reading) => sum + reading.measuredLux / reading.estimatedLux, 0) / usable.length
    : null;
  return {
    factor,
    readings: comparisons.map((reading) => ({
      ...reading,
      originalLux: reading.estimatedLux,
      calibratedLux: factor === null ? null : reading.estimatedLux * factor,
    })),
  };
}
