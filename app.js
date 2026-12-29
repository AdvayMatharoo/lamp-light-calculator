import {
  calculateGrid, calibrateMeasurements, coverageStats, estimateAnnualEnergyCost, estimateMixedColorTemperature, illuminanceAtPoint, lampContributionsAtPoint, summarizeGrid, suggestHeight, suggestLampCount, suggestLampSpacing, validateDesign,
} from "./math.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#design-form");
const lampList = $("#lamp-list");
const HEAT_COLORS = ["#00204c", "#143b6b", "#3b5f6c", "#6d7f65", "#a99a60", "#f3e79b"];
const STORAGE_KEY = "lumen-field-designs";
let currentDesign = null;
let currentGrid = null;
let currentSummary = null;
let suggestedHeight = null;
let heatmapPoint = null;
let draggedLampIndex = null;
let heatmapZoom = 1;
let heatmapPan = { x: 0, y: 0 };
let heatmapPanning = false;
let heatmapPanStart = null;
let lastCommittedDesign = null;
const undoStack = [];
const redoStack = [];
let autosaveTimer = null;

function unitScale() {
  return $("#unit-system")?.value === "cm" ? 100 : 1;
}

function readMetres(input) {
  return Number(input.value) / unitScale();
}

function writeMetres(input, value) {
  input.value = value * unitScale();
}

function recordDesignChange() {
  const next = readDesign();
  if (lastCommittedDesign && JSON.stringify(next) !== JSON.stringify(lastCommittedDesign)) {
    undoStack.push(lastCommittedDesign);
    if (undoStack.length > 50) undoStack.shift();
    redoStack.length = 0;
  }
  lastCommittedDesign = JSON.parse(JSON.stringify(next));
  $("#undo-change").disabled = undoStack.length === 0;
  $("#redo-change").disabled = redoStack.length === 0;
}

function refreshHistoryButtons() {
  $("#undo-change").disabled = undoStack.length === 0;
  $("#redo-change").disabled = redoStack.length === 0;
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try {
      localStorage.setItem("lumen-field-autosave-v1", JSON.stringify(currentDesign));
      $("#autosave-message").textContent = "Current design autosaved in this browser.";
    } catch (error) {
      $("#autosave-message").textContent = `Could not autosave this design: ${error.message}`;
    }
  }, 300);
}

function createLamp(lamp = {}) {
  const index = lampList.children.length;
  const existingX = [...lampList.querySelectorAll('input[data-lamp="x"]')].map(readMetres);
  const firstX = existingX[0] ?? 0;
  const width = readMetres($("#surface-width")) || 1;
  let newX = lamp.x ?? 0;
  if (lamp.x === undefined && index > 0) {
    let step = 1;
    while (existingX.some((x) => Math.abs(x - (firstX + (width * step) / 4)) < 1e-9)) step += 1;
    newX = firstX + (width * step) / 4;
  }
  const card = document.createElement("section");
  card.className = "lamp-card";
  card.innerHTML = `
    <div class="lamp-card-head"><span>Lamp ${index + 1}</span><label class="lamp-enabled">On <input type="checkbox" data-lamp="enabled" ${lamp.enabled === false ? "" : "checked"}></label><button class="duplicate-lamp" type="button" data-index="${index}" ${lampList.children.length >= 4 ? "disabled" : ""}>Duplicate</button>${index ? '<button class="remove-lamp" type="button">Remove</button>' : ""}</div>
    <label>Name<input type="text" data-lamp="name" maxlength="40"></label>
    <label>Light source<select data-lamp="sourceType">
      <option value="spotlight">Spotlight · cosine-power beam</option>
      <option value="bare-bulb">Bare bulb · isotropic</option>
      <option value="flat-panel">Flat panel · Lambertian elements</option>
      <option value="led-strip">LED strip · segmented Lambertian</option>
      <option value="tube">Tube · segmented isotropic</option>
    </select></label>
    <div class="field-grid">
      ${lampField("Luminous flux", "flux", lamp.flux ?? 800)}
      ${lampField("Beam angle", "beamAngle", lamp.beamAngle ?? 120)}
      ${lampField("Transmission", "transmission", lamp.transmission ?? 100)}
      ${lampField("Power", "power", lamp.power ?? 8)}
      <label>Dimming <span>%</span><input type="range" data-lamp="dimming" min="0" max="100" step="1" value="${lamp.dimming ?? 100}"></label>
      ${lampField("Dimming", "dimming", lamp.dimming ?? 100)}
      ${lampField("Colour temperature", "colorTemperature", lamp.colorTemperature ?? 4000)}
      ${lampField("Source length", "sourceLength", lamp.sourceLength ?? 1)}
      ${lampField("Source width", "sourceWidth", lamp.sourceWidth ?? 0.3)}
      ${lampField("X position", "x", newX)}
      ${lampField("Y position", "y", lamp.y ?? 0)}
      ${lampField("Height", "height", lamp.height ?? 0.6)}
      ${lampField("Tilt", "tilt", lamp.tilt ?? 0)}
      ${lampField("Direction", "direction", lamp.direction ?? 0)}
    </div>`;
  card.querySelector('[data-lamp="name"]').value = lamp.name || `Lamp ${index + 1}`;
  card.querySelector('[data-lamp="sourceType"]').value = lamp.sourceType ?? "spotlight";
  lampList.append(card);
  card.querySelector(".remove-lamp")?.addEventListener("click", () => {
    card.remove();
    updateLampLabels();
    recordDesignChange();
    update();
  });
  card.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      if (input.dataset.lamp === "dimming" && input.type === "range") {
        card.querySelector('input[type="number"][data-lamp="dimming"]').value = input.value;
      } else if (input.dataset.lamp === "dimming" && input.type === "number") {
        card.querySelector('input[type="range"][data-lamp="dimming"]').value = input.value;
      }
      recordDesignChange();
      update();
    });
    input.addEventListener("change", update);
  });
  card.querySelector('[data-lamp="sourceType"]').addEventListener("change", update);
}

function lampField(label, key, value) {
  const units = {
    flux: "lm", beamAngle: "°", transmission: "%", power: "W",
    dimming: "%", colorTemperature: "K", sourceLength: unitScale() === 100 ? "cm" : "m",
    sourceWidth: unitScale() === 100 ? "cm" : "m",
    x: unitScale() === 100 ? "cm" : "m", y: unitScale() === 100 ? "cm" : "m",
    height: unitScale() === 100 ? "cm" : "m", tilt: "°", direction: "°",
  };
  const meterField = ["x", "y", "height", "sourceLength", "sourceWidth"].includes(key);
  const constraints = key === "height" ? `min="${0.1 * unitScale()}" data-min-m="0.1"` : key === "tilt" ? 'min="0" max="89"' : "";
  return `<label>${label}<span>${units[key]}</span><input type="number" ${meterField ? 'data-unit="m"' : ""} data-lamp="${key}" value="${meterField ? value * unitScale() : value}" step="any" ${constraints} required></label>`;
}

function updateLampLabels() {
  [...lampList.children].forEach((card, index) => {
    card.querySelector(".lamp-card-head span").textContent = `Lamp ${index + 1}`;
    card.querySelector(".duplicate-lamp").dataset.index = index;
    const remove = card.querySelector(".remove-lamp");
    if (!index && remove) remove.remove();
    if (index && !remove) {
      const button = document.createElement("button");
      button.className = "remove-lamp";
      button.type = "button";
      button.textContent = "Remove";
      button.addEventListener("click", () => {
        card.remove();
        updateLampLabels();
        recordDesignChange();
        update();
      });
      card.querySelector(".lamp-card-head").append(button);
    }
  });
  $("#add-lamp").disabled = lampList.children.length >= 4;
  $("#add-lamp").textContent = lampList.children.length >= 4 ? "Maximum 4 lamps" : "＋ Add lamp";
  lampList.querySelectorAll(".duplicate-lamp").forEach((button) => { button.disabled = lampList.children.length >= 4; });
}

lampList.addEventListener("click", (event) => {
  const button = event.target.closest(".duplicate-lamp");
  if (!button || lampList.children.length >= 4) return;
  const source = lampList.children[Number(button.dataset.index)];
  if (!source) return;
  const duplicate = Object.fromEntries([...source.querySelectorAll("input[data-lamp], select[data-lamp]")].map((input) => [
    input.dataset.lamp,
    input.type === "checkbox" ? input.checked : (input.type === "number" || input.type === "range" ? Number(input.value) : input.value),
  ]));
  ["x", "y", "height", "sourceLength", "sourceWidth"].forEach((key) => {
    duplicate[key] = Number(duplicate[key]) / unitScale();
  });
  duplicate.name = `${duplicate.name} copy`;
  createLamp(duplicate);
  updateLampLabels();
  recordDesignChange();
  update();
});

function readDesign() {
  const lamps = [...lampList.children].map((card) => Object.fromEntries(
    [...card.querySelectorAll("input[data-lamp]")].map((input) => [
      input.dataset.lamp,
      input.type === "checkbox" ? input.checked
        : (input.dataset.unit === "m" ? readMetres(input)
          : (input.type === "number" ? Number(input.value) : input.value)),
    ]),
  ));
  const first = lamps[0] ?? {};
  return {
    flux: first.flux,
    beamAngle: first.beamAngle,
    transmission: first.transmission,
    power: first.power,
    targetLux: Number($("#target-lux").value),
    room: {
      width: readMetres($("#room-width")),
      length: readMetres($("#room-length")),
      ceilingHeight: readMetres($("#ceiling-height")),
    },
    surface: {
      width: readMetres($("#surface-width")),
      depth: readMetres($("#surface-depth")),
      x: readMetres($("#surface-x")),
      y: readMetres($("#surface-y")),
      height: readMetres($("#surface-height")),
      orientation: $("#surface-orientation").value,
    },
    lamps,
  };
}

function roomForDesign(design) {
  if (design.room) return design.room;
  const surfaceX = design.surface.x ?? 0;
  const surfaceY = design.surface.y ?? 0;
  const extentX = Math.max(
    Math.abs(surfaceX) + design.surface.width / 2,
    ...design.lamps.map((lamp) => Math.abs(surfaceX + lamp.x)),
  );
  const extentY = Math.max(
    Math.abs(surfaceY) + design.surface.depth / 2,
    ...design.lamps.map((lamp) => Math.abs(surfaceY + lamp.y)),
  );
  return {
    width: Math.max(4, 2 * (extentX + 0.25)),
    length: Math.max(4, 2 * (extentY + 0.25)),
    ceilingHeight: Math.max(3, ...design.lamps.map((lamp) => (design.surface.height ?? 0) + lamp.height + 0.25)),
  };
}

function keepLampsInsideRoom() {
  const width = readMetres($("#room-width"));
  const length = readMetres($("#room-length"));
  const ceilingHeight = readMetres($("#ceiling-height"));
  const surfaceX = readMetres($("#surface-x"));
  const surfaceY = readMetres($("#surface-y"));
  const surfaceHeight = readMetres($("#surface-height"));
  if (![width, length, ceilingHeight, surfaceX, surfaceY, surfaceHeight].every(Number.isFinite)
    || width <= 0 || length <= 0 || ceilingHeight <= surfaceHeight) return;
  lampList.querySelectorAll(".lamp-card").forEach((card) => {
    const x = card.querySelector('[data-lamp="x"]');
    const y = card.querySelector('[data-lamp="y"]');
    const height = card.querySelector('[data-lamp="height"]');
    if (Number.isFinite(Number(x.value))) {
      writeMetres(x, Math.max(-width / 2 - surfaceX, Math.min(width / 2 - surfaceX, readMetres(x))));
    }
    if (Number.isFinite(Number(y.value))) {
      writeMetres(y, Math.max(-length / 2 - surfaceY, Math.min(length / 2 - surfaceY, readMetres(y))));
    }
    if (Number.isFinite(Number(height.value))) {
      writeMetres(height, Math.max(0.1, Math.min(ceilingHeight - surfaceHeight, readMetres(height))));
    }
  });
}

function format(value, digits = 1) {
  return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : "—";
}

function colorFor(value, maximum) {
  const t = maximum > 0 ? Math.min(1, value / maximum) : 0;
  const scaled = t * (HEAT_COLORS.length - 1);
  const index = Math.min(Math.floor(scaled), HEAT_COLORS.length - 2);
  const fraction = scaled - index;
  const hex = (color) => [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  const a = hex(HEAT_COLORS[index]);
  const b = hex(HEAT_COLORS[index + 1]);
  return `rgb(${a.map((channel, i) => Math.round(channel + (b[i] - channel) * fraction)).join(",")})`;
}

function drawHeatmap(canvas, grid, scaleMaximum, targetLux) {
  const maximum = scaleMaximum ?? Math.max(...grid.cells.map((cell) => cell.lux));
  const image = document.createElement("canvas");
  image.width = grid.columns;
  image.height = grid.rows;
  const imageContext = image.getContext("2d");
  const pixels = imageContext.createImageData(grid.columns, grid.rows);
  grid.cells.forEach((cell, index) => {
    const color = colorFor(cell.lux, maximum).match(/\d+/g).map(Number);
    pixels.data.set([...color, 255], index * 4);
  });
  imageContext.putImageData(pixels, 0, 0);
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  const interactive = canvas.id === "heatmap";
  context.save();
  if (interactive) {
    context.translate(heatmapPan.x, heatmapPan.y);
    context.scale(heatmapZoom, heatmapZoom);
  }
  context.imageSmoothingEnabled = true;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  drawTargetContour(context, grid, targetLux, canvas.width, canvas.height);
  if (interactive) drawLampMarkers(context, currentDesign, canvas.width, canvas.height);
  context.restore();
  return maximum;
}

function drawTargetContour(context, grid, targetLux, width, height) {
  if (!Number.isFinite(targetLux) || targetLux <= 0) return;
  const { columns, rows, cells } = grid;
  const edges = [
    [0, 1], [1, 2], [3, 2], [0, 3],
  ];
  const point = (column, row) => ({
    x: (column / (columns - 1)) * width,
    y: (row / (rows - 1)) * height,
  });
  let firstCrossing = null;
  const crossing = (a, b) => {
    const fraction = Math.max(0, Math.min(1, (targetLux - a.value) / (b.value - a.value)));
    return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
  };
  context.save();
  context.beginPath();
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const topLeft = { ...point(column, row), value: cells[row * columns + column].lux };
      const topRight = { ...point(column + 1, row), value: cells[row * columns + column + 1].lux };
      const bottomLeft = { ...point(column, row + 1), value: cells[(row + 1) * columns + column].lux };
      const bottomRight = { ...point(column + 1, row + 1), value: cells[(row + 1) * columns + column + 1].lux };
      const corners = [topLeft, topRight, bottomRight, bottomLeft];
      const crossed = edges
        .map(([start, end]) => corners[start].value < targetLux !== (corners[end].value < targetLux)
          ? crossing(corners[start], corners[end])
          : null)
        .filter(Boolean);
      firstCrossing ??= crossed[0] ?? null;
      if (crossed.length === 2) {
        context.moveTo(crossed[0].x, crossed[0].y);
        context.lineTo(crossed[1].x, crossed[1].y);
      } else if (crossed.length === 4) {
        const centerAbove = corners.reduce((sum, corner) => sum + corner.value, 0) / 4 >= targetLux;
        const pairings = centerAbove
          ? [[0, 1], [2, 3]]
          : [[0, 3], [1, 2]];
        pairings.forEach(([a, b]) => {
          context.moveTo(crossed[a].x, crossed[a].y);
          context.lineTo(crossed[b].x, crossed[b].y);
        });
      }
    }
  }
  context.strokeStyle = "rgba(25, 34, 38, .85)";
  context.lineWidth = 3;
  context.stroke();
  context.strokeStyle = "rgba(255, 255, 255, .95)";
  context.lineWidth = 1.5;
  context.stroke();
  if (firstCrossing) {
    const label = `${format(targetLux)} lx`;
    context.font = "bold 12px sans-serif";
    context.textAlign = "left";
    context.textBaseline = "bottom";
    context.lineWidth = 3;
    context.strokeStyle = "rgba(20, 28, 30, .9)";
    context.strokeText(label, firstCrossing.x + 5, firstCrossing.y - 4);
    context.fillStyle = "#fff";
    context.fillText(label, firstCrossing.x + 5, firstCrossing.y - 4);
  }
  context.restore();
}

function drawLampMarkers(context, design, width, height) {
  if (!design) return;
  const colors = ["#344f79", "#9d714a", "#7d62a0", "#277ebc"];
  design.lamps.forEach((lamp, index) => {
    const x = ((lamp.x / design.surface.width) + 0.5) * width;
    const y = ((lamp.y / design.surface.depth) + 0.5) * height;
    context.globalAlpha = lamp.enabled === false ? 0.45 : 1;
    context.fillStyle = colors[index];
    context.beginPath();
    context.arc(x, y, 7, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#fff";
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = "#fff";
    context.font = "bold 9px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(index + 1), x, y);
  });
  context.globalAlpha = 1;
}

function redrawHeatmap() {
  if (!currentDesign || !currentGrid) return;
  const mode = $("#heatmap-scale").value;
  const fixedMaximum = Number($("#heatmap-fixed-max").value);
  const scaleMaximum = mode === "fixed" && Number.isFinite(fixedMaximum) && fixedMaximum > 0
    ? fixedMaximum
    : undefined;
  drawHeatmap($("#heatmap"), currentGrid, scaleMaximum, Number($("#target-lux").value));
  $("#legend-range").textContent = `0 – ${format(scaleMaximum ?? Math.max(...currentGrid.cells.map((cell) => cell.lux)))} lux`;
}

function drawCrossSection(canvas, design, grid) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const row = Math.floor(grid.rows / 2);
  const values = grid.cells.slice(row * grid.columns, (row + 1) * grid.columns).map((cell) => cell.lux);
  const maximum = Math.max(...values, 1);
  const pad = 28;
  ctx.strokeStyle = "#738184";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, pad);
  ctx.stroke();
  ctx.strokeStyle = "#3b5f6c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = pad + (index / (values.length - 1)) * (width - 2 * pad);
    const y = height - pad - (value / maximum) * (height - 2 * pad);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = "#68777b";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`Lux · peak ${format(maximum)}`, pad, 16);
  ctx.textAlign = "right";
  ctx.fillText(`X cross-section at Y = 0 m`, width - pad, height - 6);
}

function drawSideView(canvas, design) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const pad = 40;
  const scale = Math.min((width - pad * 2) / design.surface.width, (height - 35) / Math.max(...design.lamps.map((lamp) => lamp.height), 0.7));
  const originX = width / 2;
  const groundY = height - 24;
  ctx.strokeStyle = "#aab5b3";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, groundY);
  ctx.lineTo(width - pad, groundY);
  ctx.stroke();
  const colors = ["#536c1d", "#577f9b", "#9d714a", "#7d62a0"];
  design.lamps.forEach((lamp, index) => {
    const x = originX + lamp.x * scale;
    const y = groundY - lamp.height * scale;
    const projectedAngle = Math.atan2(Math.sin(lamp.tilt * Math.PI / 180) * Math.cos(lamp.direction * Math.PI / 180), Math.cos(lamp.tilt * Math.PI / 180));
    const half = ((lamp.beamAngle ?? design.beamAngle) * Math.PI) / 360;
    ctx.strokeStyle = `${colors[index]}55`;
    ctx.fillStyle = `${colors[index]}15`;
    const point = (angle) => ({ x: x + Math.sin(angle) * lamp.height * scale / Math.max(Math.cos(angle), 0.1), y: groundY });
    const left = point(projectedAngle - half);
    const right = point(projectedAngle + half);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(left.x, left.y);
    ctx.lineTo(right.x, right.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = colors[index];
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(right.x, right.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colors[index];
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#68777b";
    ctx.font = "11px sans-serif";
    ctx.fillText(`L${index + 1}`, x + 8, y - 8);
  });
}

function drawRoomPlan(canvas, design) {
  const { width, length } = design.room;
  canvas.width = 720;
  canvas.height = Math.max(240, Math.round(720 * length / width));
  canvas.style.aspectRatio = `${width} / ${length}`;
  const ctx = canvas.getContext("2d");
  const pad = 28;
  const scale = Math.min((canvas.width - pad * 2) / width, (canvas.height - pad * 2) / length);
  const originX = canvas.width / 2;
  const originY = canvas.height / 2;
  const toCanvas = (x, y) => ({ x: originX + x * scale, y: originY - y * scale });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--surface");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#738184";
  ctx.lineWidth = 2;
  ctx.strokeRect(originX - width * scale / 2, originY - length * scale / 2, width * scale, length * scale);
  ctx.fillStyle = "rgba(212, 243, 82, .22)";
  ctx.strokeStyle = "#90a923";
  const orientation = design.surface.orientation ?? "horizontal";
  if (orientation === "wall-north" || orientation === "wall-south") {
    const wallY = orientation === "wall-north" ? length / 2 : -length / 2;
    const start = toCanvas((design.surface.x ?? 0) - design.surface.width / 2, wallY);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(start.x + design.surface.width * scale, start.y);
    ctx.stroke();
  } else if (orientation === "wall-east" || orientation === "wall-west") {
    const wallX = orientation === "wall-east" ? width / 2 : -width / 2;
    const start = toCanvas(wallX, (design.surface.y ?? 0) - design.surface.width / 2);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(start.x, start.y - design.surface.width * scale);
    ctx.stroke();
  } else {
    const topLeft = toCanvas(
      (design.surface.x ?? 0) - design.surface.width / 2,
      (design.surface.y ?? 0) + design.surface.depth / 2,
    );
    ctx.fillRect(topLeft.x, topLeft.y, design.surface.width * scale, design.surface.depth * scale);
    ctx.strokeRect(topLeft.x, topLeft.y, design.surface.width * scale, design.surface.depth * scale);
  }
  design.lamps.forEach((lamp, index) => {
    const position = toCanvas((design.surface.x ?? 0) + lamp.x, (design.surface.y ?? 0) + lamp.y);
    ctx.globalAlpha = lamp.enabled === false ? 0.35 : 1;
    ctx.fillStyle = ["#344f79", "#9d714a", "#7d62a0", "#277ebc"][index];
    ctx.beginPath();
    ctx.arc(position.x, position.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(index + 1), position.x, position.y);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#202c30";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(lamp.name || `Lamp ${index + 1}`, position.x + 17, position.y - 7);
  });
}

function roomPlanPoint(event) {
  const canvas = $("#room-plan");
  const bounds = canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) * (canvas.width / bounds.width);
  const y = (event.clientY - bounds.top) * (canvas.height / bounds.height);
  const { width, length } = currentDesign.room;
  const pad = 28;
  const scale = Math.min((canvas.width - pad * 2) / width, (canvas.height - pad * 2) / length);
  return {
    x: (x - canvas.width / 2) / scale,
    y: (canvas.height / 2 - y) / scale,
    scale,
  };
}

function moveLampFromPlan(event) {
  if (draggedLampIndex === null || !currentDesign) return;
  const point = roomPlanPoint(event);
  const lamp = lampList.children[draggedLampIndex];
  if (!lamp) return;
  const surfaceX = readMetres($("#surface-x"));
  const surfaceY = readMetres($("#surface-y"));
  writeMetres(lamp.querySelector('[data-lamp="x"]'), Math.max(
    -currentDesign.room.width / 2 - surfaceX,
    Math.min(currentDesign.room.width / 2 - surfaceX, point.x - surfaceX),
  ));
  writeMetres(lamp.querySelector('[data-lamp="y"]'), Math.max(
    -currentDesign.room.length / 2 - surfaceY,
    Math.min(currentDesign.room.length / 2 - surfaceY, point.y - surfaceY),
  ));
  update();
}

function showError(message = "") {
  $("#error-message").textContent = message;
}

function update() {
  suggestedHeight = null;
  heatmapPoint = null;
  $("#apply-height").disabled = true;
  $("#suggestion-message").textContent = "";
  $("#layout-suggestion").textContent = "";
  $("#planning-estimate").textContent = "";
  $("#share-link").value = "";
  $("#copy-share-link").disabled = true;
  $("#share-message").textContent = "";
  const design = readDesign();
  const errors = validateDesign(design);
  const targetLux = Number($("#target-lux").value);
  const validTarget = Number.isFinite(targetLux) && targetLux > 0;
  const price = Number($("#energy-price").value);
  const hours = Number($("#operating-hours").value);
  $("#suggest-height").disabled = !validTarget || errors.length > 0;
  $("#suggest-spacing").disabled = errors.length > 0;
  $("#suggest-count").disabled = !validTarget || errors.length > 0;
  $("#export-json").disabled = errors.length > 0;
  $("#create-share-link").disabled = errors.length > 0;
  $("#print-report-button").disabled = errors.length > 0;
  if (errors.length) {
    currentDesign = null;
    currentGrid = null;
    currentSummary = null;
    $("#export-csv").disabled = true;
    $("#export-png").disabled = true;
    ["center", "maximum", "minimum", "average", "uniformity", "lumens", "efficacy", "mixed-temperature"].forEach((metric) => {
      $(`#metric-${metric}`).textContent = "—";
    });
    $("#metric-flux-percent").textContent = "of emitted flux";
    $("#planning-estimate").textContent = "Energy estimate is unavailable until the design inputs are valid.";
    $("#legend-range").textContent = "";
    $("#target-summary").textContent = validTarget ? "Target coverage is unavailable until the design inputs are valid." : "Enter a target above 0 lux.";
    $("#point-readout").textContent = "Point illuminance is unavailable until the design inputs are valid.";
    $("#measurement-results").replaceChildren();
    $("#measurement-message").textContent = "Measurement estimates are unavailable until the design inputs are valid.";
    $("#heatmap").getContext("2d").clearRect(0, 0, $("#heatmap").width, $("#heatmap").height);
    $("#cross-section").getContext("2d").clearRect(0, 0, $("#cross-section").width, $("#cross-section").height);
    $("#side-view").getContext("2d").clearRect(0, 0, $("#side-view").width, $("#side-view").height);
    $("#room-plan").getContext("2d").clearRect(0, 0, $("#room-plan").width, $("#room-plan").height);
    showError(errors[0]);
    return;
  }
  currentDesign = design;
  if (!lastCommittedDesign) lastCommittedDesign = JSON.parse(JSON.stringify(design));
  refreshHistoryButtons();
  currentGrid = calculateGrid(design);
  const stats = summarizeGrid(design, currentGrid);
  const mixedTemperature = estimateMixedColorTemperature(design);
  if (!$("#energy-price").value.trim() || !$("#operating-hours").value.trim()) {
    $("#planning-estimate").textContent = "Enter your electricity price and expected daily hours to estimate yearly energy cost.";
  } else {
    try {
      const energy = estimateAnnualEnergyCost(design, price, hours);
      $("#planning-estimate").textContent = `${format(energy.annualEnergyKwh)} kWh/year · ${format(energy.annualCost, 2)} per year at the entered price and hours.`;
    } catch (error) {
      $("#planning-estimate").textContent = `Energy estimate unavailable: ${error.message}`;
    }
  }
  currentSummary = stats;
  $("#export-csv").disabled = false;
  $("#export-png").disabled = false;
  const coverage = validTarget ? coverageStats(currentGrid, targetLux) : null;
  const scaleMode = $("#heatmap-scale").value;
  const fixedMaximum = Number($("#heatmap-fixed-max").value);
  const scaleMaximum = scaleMode === "fixed" && Number.isFinite(fixedMaximum) && fixedMaximum > 0
    ? fixedMaximum
    : undefined;
  const maximum = drawHeatmap($("#heatmap"), currentGrid, scaleMaximum, validTarget ? targetLux : undefined);
  $("#heatmap").style.aspectRatio = `${design.surface.width} / ${design.surface.depth}`;
  drawRoomPlan($("#room-plan"), design);
  drawSideView($("#side-view"), design);
  drawCrossSection($("#cross-section"), design, currentGrid);
  $("#legend-range").textContent = `0 – ${format(maximum)} lux`;
  $("#axis-depth").innerHTML = `−Y<br><b>${format(design.surface.depth)} m</b><br>+Y`;
  $("#axis-depth").setAttribute("aria-label", `Surface depth ${format(design.surface.depth)} metres; negative Y at top, positive Y at bottom.`);
  $("#axis-x-start").textContent = `−${format(design.surface.width / 2)} m`;
  $("#axis-width").textContent = `Width ${format(design.surface.width)} m`;
  $("#axis-x-end").textContent = `+${format(design.surface.width / 2)} m`;
  $("#target-summary").textContent = coverage
    ? `${coverage.coveragePercent.toFixed(1)}% of sampled surface area meets the ${format(targetLux)} lx target (${coverage.cellsMeetingTarget} of ${coverage.totalCells} cells). The contour marks the target boundary.`
    : "Enter a target above 0 lux to show target coverage.";
  $("#point-readout").textContent = "Move a cursor or tap the map to inspect lux at a point.";
  $("#metric-center").textContent = format(stats.center);
  $("#metric-maximum").textContent = format(stats.maximum);
  $("#metric-minimum").textContent = format(stats.minimum);
  $("#metric-average").textContent = format(stats.average);
  $("#metric-uniformity").textContent = format(stats.uniformity, 2);
  $("#metric-lumens").textContent = `${format(stats.reachedLumens)} lm`;
  $("#metric-flux-percent").textContent = `${format(stats.fluxPercent)}% of emitted flux`;
  $("#metric-efficacy").textContent = format(stats.lumensPerWatt);
  $("#metric-mixed-temperature").textContent = mixedTemperature === null ? "—" : format(mixedTemperature, 0);
  $("#heatmap").setAttribute("aria-label", `Illuminance heat map: centre ${format(stats.center)} lux, minimum ${format(stats.minimum)} lux, maximum ${format(stats.maximum)} lux.`);
  $("#heatmap").setAttribute("aria-description", `${format(design.surface.width)} metres wide by ${format(design.surface.depth)} metres deep.`);
  renderMeasurements();
  scheduleAutosave();
  showError();
}

function createMeasurementRow() {
  const row = document.createElement("div");
  row.className = "measurement-row";
  row.innerHTML = `
    <label>X position <span>${unitScale() === 100 ? "cm" : "m"}</span><input type="number" data-reading="x" data-unit="m" step="any" value="0"></label>
    <label>Y position <span>${unitScale() === 100 ? "cm" : "m"}</span><input type="number" data-reading="y" data-unit="m" step="any" value="0"></label>
    <label>Meter reading <span>lux</span><input type="number" data-reading="measuredLux" min="0" step="any" placeholder="Enter lux"></label>
    <button class="button button-outline remove-reading" type="button">Remove point</button>`;
  row.querySelector(".remove-reading").addEventListener("click", () => {
    row.remove();
    renderMeasurements();
  });
  $("#measurement-list").append(row);
  renderMeasurements();
}

function renderMeasurements() {
  const resultBody = $("#measurement-results");
  resultBody.replaceChildren();
  $("#measurement-message").textContent = "";
  $("#calibration-message").textContent = "";
  $("#measurement-chart").getContext("2d").clearRect(0, 0, $("#measurement-chart").width, $("#measurement-chart").height);
  if (!currentDesign) return;
  const rows = [...$("#measurement-list").children];
  const completed = rows.filter((row) => row.querySelector('[data-reading="measuredLux"]').value.trim() !== "");
  if (!completed.length) return;
  const readings = [];
  for (const [index, row] of completed.entries()) {
    const inputs = Object.fromEntries([...row.querySelectorAll("[data-reading]")].map((input) => [input.dataset.reading, input.value]));
    if (!inputs.x.trim() || !inputs.y.trim() || !inputs.measuredLux.trim()
      || !Object.values(inputs).every((value) => Number.isFinite(Number(value)))) {
      $("#measurement-message").textContent = `Complete X, Y, and meter lux for measurement ${index + 1}.`;
      return;
    }
    const xInput = row.querySelector('[data-reading="x"]');
    const yInput = row.querySelector('[data-reading="y"]');
    readings.push({ x: readMetres(xInput), y: readMetres(yInput), measuredLux: Number(inputs.measuredLux) });
  }
  try {
    const calibration = calibrateMeasurements(currentDesign, readings);
    const calibrationEnabled = $("#calibration-enabled").checked;
    $("#calibration-message").textContent = !calibrationEnabled
      ? "Calibration is off; estimated values remain unchanged."
      : (calibration.factor === null
        ? "Calibration needs at least one nonzero meter reading and estimate."
        : `Approximate reading-based scale factor: ${format(calibration.factor, 3)}. Original estimates remain visible; calibrated values are a separate comparison.`);
    calibration.readings.forEach((reading) => {
      const resultRow = document.createElement("tr");
      [
        `(${format(reading.x)}, ${format(reading.y)}) m`,
        `${format(reading.measuredLux)} lx`,
        `${format(reading.originalLux)} lx`,
        calibrationEnabled && reading.calibratedLux !== null ? `${format(reading.calibratedLux)} lx` : "—",
        reading.errorPercent === null ? "— (zero meter reading)" : `${format(reading.errorPercent)}%`,
      ].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        resultRow.append(cell);
      });
      resultBody.append(resultRow);
    });
    drawMeasurementChart($("#measurement-chart"), calibration.readings, calibrationEnabled);
  } catch (error) {
    $("#measurement-message").textContent = `Could not compare readings: ${error.message}`;
  }
}

function drawMeasurementChart(canvas, readings, calibrationEnabled) {
  const ctx = canvas.getContext("2d");
  canvas.width = 720;
  canvas.height = 300;
  const pad = 42;
  const maximum = Math.max(1, ...readings.flatMap((reading) => [
    reading.measuredLux, reading.originalLux, ...(calibrationEnabled && reading.calibratedLux !== null ? [reading.calibratedLux] : []),
  ]));
  const scaleX = (canvas.width - 2 * pad) / maximum;
  const scaleY = (canvas.height - 2 * pad) / maximum;
  const plotBottom = canvas.height - pad;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#738184";
  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, plotBottom);
  ctx.lineTo(canvas.width - pad, plotBottom);
  ctx.stroke();
  ctx.strokeStyle = "#97a1a1";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(pad, plotBottom);
  ctx.lineTo(canvas.width - pad, pad);
  ctx.stroke();
  ctx.setLineDash([]);
  readings.forEach((reading) => {
    const drawPoint = (value, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pad + reading.measuredLux * scaleX, plotBottom - value * scaleY, 5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawPoint(reading.originalLux, "#143b6b");
    if (calibrationEnabled && reading.calibratedLux !== null) drawPoint(reading.calibratedLux, "#a85d21");
  });
  ctx.fillStyle = "#68777b";
  ctx.font = "12px sans-serif";
  ctx.fillText("Estimated lux", 8, 18);
  ctx.textAlign = "right";
  ctx.fillText("Meter lux", canvas.width - pad, canvas.height - 8);
  ctx.textAlign = "left";
  ctx.fillStyle = "#143b6b";
  ctx.fillText("Original", pad + 8, 18);
  if (calibrationEnabled) {
    ctx.fillStyle = "#a85d21";
    ctx.fillText("Calibrated", pad + 78, 18);
  }
}

function updatePointReadout(event) {
  if (!currentDesign) return;
  const canvas = $("#heatmap");
  const bounds = canvas.getBoundingClientRect();
  if (heatmapPanStart) {
    heatmapPan = {
      x: heatmapPanStart.panX + (event.clientX - heatmapPanStart.clientX) * (canvas.width / bounds.width),
      y: heatmapPanStart.panY + (event.clientY - heatmapPanStart.clientY) * (canvas.height / bounds.height),
    };
    redrawHeatmap();
    return;
  }
  const canvasX = (event.clientX - bounds.left) * (canvas.width / bounds.width);
  const canvasY = (event.clientY - bounds.top) * (canvas.height / bounds.height);
  const xRatio = Math.max(0, Math.min(1, (canvasX - heatmapPan.x) / (canvas.width * heatmapZoom)));
  const yRatio = Math.max(0, Math.min(1, (canvasY - heatmapPan.y) / (canvas.height * heatmapZoom)));
  const x = -currentDesign.surface.width / 2 + xRatio * currentDesign.surface.width;
  const y = -currentDesign.surface.depth / 2 + yRatio * currentDesign.surface.depth;
  heatmapPoint = { x, y };
  showPointReadout(x, y);
}

function showPointReadout(x, y) {
  const contributions = lampContributionsAtPoint(currentDesign, x, y);
  const total = contributions.reduce((sum, contribution) => sum + contribution.lux, 0);
  const breakdown = contributions.map((contribution, index) =>
    `${contribution.name}${currentDesign.lamps[index].enabled === false ? " (off)" : ""}: ${format(contribution.lux)} lx (${format(contribution.sharePercent)}%)`,
  ).join(" · ");
  $("#point-readout").textContent = `X ${format(x, 2)} m · Y ${format(y, 2)} m · Total ${format(total)} lx · ${breakdown}`;
}

function renderPrintReport() {
  if (!currentDesign || !currentSummary) return;
  const report = $("#print-report-content");
  report.replaceChildren();
  const add = (tag, text, parent = report) => {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  add("h1", "Lighting design report");
  add("p", `Created from current app inputs · ${new Date().toLocaleDateString()}`);
  add("h2", "Design");
  add("p", `${format(currentDesign.surface.width)} m × ${format(currentDesign.surface.depth)} m surface · direct light only`);
  const mapImage = document.createElement("img");
  mapImage.src = $("#heatmap").toDataURL("image/png");
  mapImage.alt = "Current illuminance heat map with target contour and lamp markers";
  report.append(mapImage);
  const lampListReport = document.createElement("ul");
  currentDesign.lamps.forEach((lamp, index) => add("li", `${lamp.name || `Lamp ${index + 1}`} (${lamp.enabled === false ? "off" : "on"}): ${lamp.sourceType ?? "spotlight"}, ${format(lamp.flux ?? currentDesign.flux)} lm, ${format(lamp.beamAngle ?? currentDesign.beamAngle)}° beam, ${format(lamp.transmission ?? currentDesign.transmission)}% transmission, ${format(lamp.dimming ?? 100)}% dimming, ${format(lamp.colorTemperature ?? 4000)} K, ${format(lamp.power ?? currentDesign.power)} W; X ${format(lamp.x)} m, Y ${format(lamp.y)} m, height ${format(lamp.height)} m, tilt ${format(lamp.tilt)}°, direction ${format(lamp.direction)}°`, lampListReport));
  report.append(lampListReport);
  add("h2", "Estimated surface results");
  add("p", `Centre ${format(currentSummary.center)} lx · average ${format(currentSummary.average)} lx · minimum ${format(currentSummary.minimum)} lx · maximum ${format(currentSummary.maximum)} lx · uniformity ${format(currentSummary.uniformity, 2)} (minimum / average).`);
  add("p", `${format(currentSummary.reachedLumens)} lm estimated to reach the surface (${format(currentSummary.fluxPercent)}% of transmitted lamp flux).`);
  add("p", $("#target-summary").textContent);
  const measurementRows = [...$("#measurement-results").rows].slice(0, 5);
  if (measurementRows.length) {
    add("h2", "Meter checks");
    const list = document.createElement("ul");
    measurementRows.forEach((row) => add("li", [...row.cells].map((cell) => cell.textContent).join(" · "), list));
    report.append(list);
    if ($("#measurement-results").rows.length > measurementRows.length) {
      add("p", `First ${measurementRows.length} of ${$("#measurement-results").rows.length} meter checks shown to keep the report concise.`);
    }
  }
  add("p", "Estimate only: ideal point lamps and a cosine-power beam model; direct light only, sampled coverage, no reflections, occlusion, fixture photometry, or compliance check.", report).className = "report-note";
}

function getSavedDesigns() {
  const designs = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  if (!Array.isArray(designs) || designs.some((saved) =>
    !saved || typeof saved.id !== "string" || typeof saved.name !== "string" || validateDesign(saved.design).length,
  )) {
    throw new Error("Saved design data is invalid. Remove the app's saved data from this browser to continue.");
  }
  return designs;
}

function refreshSavedDesigns() {
  let designs;
  try {
    designs = getSavedDesigns();
  } catch (error) {
    $("#storage-message").textContent = `Could not read saved designs: ${error.message}`;
    return;
  }
  ["#compare-a", "#compare-b", "#compare-c", "#compare-d", "#load-design"].forEach((selector) => {
    const select = $(selector);
    const selected = select.value;
    select.replaceChildren(new Option("Choose a saved design", ""));
    designs.forEach((design) => select.add(new Option(design.name, design.id)));
    if (designs.some((design) => design.id === selected)) select.value = selected;
  });
  updateDeleteTarget(designs);
}

function updateDeleteTarget(designs) {
  try {
    const savedDesigns = designs ?? getSavedDesigns();
    const selected = savedDesigns.find((design) => design.id === $("#load-design").value);
    $("#delete-target").textContent = selected
      ? `Delete target: ${selected.name}`
      : "Delete target: choose a design in “Load a design” above.";
  } catch (error) {
    $("#delete-target").textContent = `Delete target unavailable: ${error.message}`;
  }
}

function renderComparison() {
  let designs;
  try {
    designs = getSavedDesigns();
  } catch (error) {
    $("#storage-message").textContent = `Could not read saved designs: ${error.message}`;
    return;
  }
  const selectedIds = ["#compare-a", "#compare-b", "#compare-c", "#compare-d"]
    .map((selector) => $(selector).value)
    .filter(Boolean);
  const uniqueIds = [...new Set(selectedIds)];
  const selected = uniqueIds.map((id) => designs.find((design) => design.id === id));
  const container = $("#comparison");
  container.replaceChildren();
  if (selected.length < 2 || selected.some((design) => !design)) {
    $("#storage-message").textContent = "Choose between two and four different saved designs to compare.";
    return;
  }
  const grids = selected.map((saved) => calculateGrid(saved.design, 40, 24));
  const scaleMaximum = Math.max(...grids.flatMap((grid) => grid.cells.map((cell) => cell.lux)));
  selected.forEach((saved, index) => {
    const card = document.createElement("article");
    card.className = "comparison-card";
    const title = document.createElement("h3");
    title.textContent = saved.name;
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 267;
    const statsText = document.createElement("p");
    const grid = grids[index];
    const stats = summarizeGrid(saved.design, grid);
    drawHeatmap(canvas, grid, scaleMaximum);
    statsText.textContent = `Average ${format(stats.average)} lux · Peak ${format(stats.maximum)} lux · Uniformity ${format(stats.uniformity, 2)} · Surface receives ${format(stats.reachedLumens)} lm · Shared map scale 0–${format(scaleMaximum)} lux`;
    card.append(title, canvas, statsText);
    container.append(card);
  });
  $("#storage-message").textContent = "";
}

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadDesign(design) {
  $("#target-lux").value = Number.isFinite(design.targetLux) ? design.targetLux : 300;
  const room = roomForDesign(design);
  writeMetres($("#room-width"), room.width);
  writeMetres($("#room-length"), room.length);
  writeMetres($("#ceiling-height"), room.ceilingHeight);
  writeMetres($("#surface-width"), design.surface.width);
  writeMetres($("#surface-depth"), design.surface.depth);
  writeMetres($("#surface-x"), design.surface.x ?? 0);
  writeMetres($("#surface-y"), design.surface.y ?? 0);
  writeMetres($("#surface-height"), design.surface.height ?? 0);
  $("#surface-orientation").value = design.surface.orientation ?? "horizontal";
  lampList.replaceChildren();
  design.lamps.forEach((lamp) => createLamp({
    ...lamp,
    flux: lamp.flux ?? design.flux,
    beamAngle: lamp.beamAngle ?? design.beamAngle,
    transmission: lamp.transmission ?? design.transmission,
    power: lamp.power ?? design.power,
  }));
  updateLampLabels();
  update();
}

function loadSharedDesign() {
  const encoded = new URLSearchParams(location.hash.slice(1)).get("design");
  if (!encoded) return false;
  try {
    const shared = JSON.parse(encoded);
    if (shared.version !== undefined && shared.version !== 1) throw new Error("This design link uses an unsupported version.");
    const design = shared.design ?? shared;
    const errors = validateDesign(design);
    if (errors.length) throw new Error(errors[0]);
    loadDesign(design);
    $("#share-link").value = location.href;
    $("#copy-share-link").disabled = false;
    $("#share-message").textContent = "Design loaded from the URL. Changes are local until you create a new link.";
    return true;
  } catch (error) {
    $("#share-message").textContent = `Could not load design link: ${error.message}`;
    return false;
  }
}

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", update);
form.addEventListener("change", () => {
  keepLampsInsideRoom();
  recordDesignChange();
  update();
});
$("#task-preset").addEventListener("change", (event) => {
  const presets = {
    room: { flux: 800, beamAngle: 120, power: 8, targetLux: 100 },
    reading: { flux: 800, beamAngle: 60, power: 8, targetLux: 300 },
    drawing: { flux: 1000, beamAngle: 60, power: 10, targetLux: 500 },
    desk: { flux: 1000, beamAngle: 60, power: 10, targetLux: 500 },
    detail: { flux: 1500, beamAngle: 40, power: 14, targetLux: 750 },
    ambient: { flux: 800, beamAngle: 120, power: 8, targetLux: 100 },
  };
  const preset = presets[event.target.value];
  if (!preset) return;
  lampList.querySelectorAll(".lamp-card").forEach((card) => {
    card.querySelector('[data-lamp="flux"]').value = preset.flux;
    card.querySelector('[data-lamp="beamAngle"]').value = preset.beamAngle;
    card.querySelector('[data-lamp="power"]').value = preset.power;
  });
  $("#target-lux").value = preset.targetLux;
  recordDesignChange();
  update();
});
$("#surface-orientation").addEventListener("change", (event) => {
  const orientation = event.target.value;
  const roomWidth = readMetres($("#room-width"));
  const roomLength = readMetres($("#room-length"));
  const ceilingHeight = readMetres($("#ceiling-height"));
  if (orientation === "floor") {
    writeMetres($("#surface-width"), roomWidth);
    writeMetres($("#surface-depth"), roomLength);
    writeMetres($("#surface-x"), 0);
    writeMetres($("#surface-y"), 0);
    writeMetres($("#surface-height"), 0);
  } else if (orientation === "wall-north" || orientation === "wall-south") {
    writeMetres($("#surface-width"), roomWidth);
    writeMetres($("#surface-depth"), ceilingHeight);
    writeMetres($("#surface-x"), 0);
    writeMetres($("#surface-y"), 0);
    writeMetres($("#surface-height"), ceilingHeight / 2);
  } else if (orientation === "wall-east" || orientation === "wall-west") {
    writeMetres($("#surface-width"), roomLength);
    writeMetres($("#surface-depth"), ceilingHeight);
    writeMetres($("#surface-x"), 0);
    writeMetres($("#surface-y"), 0);
    writeMetres($("#surface-height"), ceilingHeight / 2);
  }
  update();
});
$("#suggest-height").addEventListener("click", () => {
  try {
    const targetLux = Number($("#target-lux").value);
    const design = readDesign();
    const result = suggestHeight(design, targetLux);
    suggestedHeight = result.height;
    const maximumHeight = Math.min(5, design.room.ceilingHeight - design.surface.height);
    $("#suggestion-message").textContent = `Searched 0.3–${format(maximumHeight)} m in 0.1 m steps using a 25 × 17 area sample, limited by the room ceiling. Best estimated target coverage: ${format(result.coveragePercent)}%; ties prefer higher min/average uniformity (${format(result.uniformity, 2)}). Suggested common height: ${format(result.height)} m. This is an estimate, not a measured result.`;
    $("#apply-height").disabled = false;
  } catch (error) {
    $("#suggestion-message").textContent = `Could not suggest a height: ${error.message}`;
  }
});
$("#suggest-spacing").addEventListener("click", () => {
  try {
    const spacing = suggestLampSpacing(readDesign());
    $("#layout-suggestion").textContent = spacing === null
      ? "No active spotlight is available for a beam-footprint estimate."
      : `Average full-beam footprint diameter: ${format(spacing)} m. This is a geometric estimate, not a recommended fixture spacing.`;
  } catch (error) {
    $("#layout-suggestion").textContent = `Could not estimate spacing: ${error.message}`;
  }
});
$("#suggest-count").addEventListener("click", () => {
  try {
    const result = suggestLampCount(readDesign(), Number($("#target-lux").value));
    $("#layout-suggestion").textContent = `Coarse estimate: ${result.suggestedCount} lamp(s) to reach the target from current sampled average ${format(result.averageLux)} lx. Assumes approximately linear addition; it does not optimize placement.`;
  } catch (error) {
    $("#layout-suggestion").textContent = `Could not estimate lamp count: ${error.message}`;
  }
});
$("#apply-height").addEventListener("click", () => {
  if (!Number.isFinite(suggestedHeight)) return;
  const height = suggestedHeight;
  lampList.querySelectorAll('input[data-lamp="height"]').forEach((input) => writeMetres(input, height));
  recordDesignChange();
  update();
  $("#suggestion-message").textContent = `Applied ${format(height)} m to all lamps. Adjust any lamp height manually if needed.`;
});
$("#add-lamp").addEventListener("click", () => {
  if (lampList.children.length < 4) {
    createLamp();
    updateLampLabels();
    recordDesignChange();
    update();
  }
});
$("#save-design").addEventListener("click", () => {
  const design = readDesign();
  const errors = validateDesign(design);
  if (errors.length) {
    $("#save-message").textContent = errors[0];
    return;
  }
  const name = $("#design-name").value.trim();
  if (!name) {
    $("#save-message").textContent = "Add a name before saving.";
    $("#design-name").focus();
    return;
  }
  try {
    const designs = getSavedDesigns();
    designs.push({ id: crypto.randomUUID(), name, design });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(designs));
    $("#design-name").value = "";
    $("#save-message").textContent = "Design saved in this browser.";
    refreshSavedDesigns();
  } catch (error) {
    $("#save-message").textContent = `Could not save design: ${error.message}`;
  }
});
$("#compare-designs").addEventListener("click", renderComparison);
$("#load-design").addEventListener("change", (event) => {
  updateDeleteTarget();
  try {
    const saved = getSavedDesigns().find((design) => design.id === event.target.value);
    if (saved) loadDesign(saved.design);
  } catch (error) {
    $("#storage-message").textContent = `Could not load saved design: ${error.message}`;
  }
});
$("#delete-design").addEventListener("click", () => {
  const id = $("#load-design").value;
  if (!id) {
    $("#storage-message").textContent = "Choose a design in “Load a design” before deleting.";
    return;
  }
  try {
    const designs = getSavedDesigns();
    const selected = designs.find((design) => design.id === id);
    if (!selected) {
      refreshSavedDesigns();
      $("#storage-message").textContent = "That saved design is no longer available.";
      return;
    }
    if (!window.confirm(`Delete the saved design "${selected.name}"? This cannot be undone.`)) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(designs.filter((design) => design.id !== id)));
    refreshSavedDesigns();
    $("#comparison").replaceChildren();
    $("#storage-message").textContent = "Saved design deleted.";
  } catch (error) {
    $("#storage-message").textContent = `Could not delete design: ${error.message}`;
  }
});
$("#export-csv").addEventListener("click", () => {
  if (!currentGrid) return;
  const rows = ["x_m,y_m,illuminance_lux", ...currentGrid.cells.map((cell) => `${cell.x.toFixed(4)},${cell.y.toFixed(4)},${cell.lux.toFixed(4)}`)];
  download("lumen-field-illuminance.csv", rows.join("\n"), "text/csv;charset=utf-8");
});
$("#export-json").addEventListener("click", () => {
  if (!currentDesign) return;
  download("lumen-field-design.json", JSON.stringify({ version: 1, design: currentDesign }, null, 2), "application/json");
});
$("#import-json").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (imported.version !== undefined && imported.version !== 1) throw new Error("Unsupported design JSON version.");
    const design = imported.design ?? imported;
    const errors = validateDesign(design);
    if (errors.length) throw new Error(errors[0]);
    loadDesign(design);
    $("#share-message").textContent = "Design JSON imported. Review the editable inputs before using it.";
  } catch (error) {
    $("#share-message").textContent = `Could not import design JSON: ${error.message}`;
  } finally {
    event.target.value = "";
  }
});
$("#create-share-link").addEventListener("click", () => {
  if (!currentDesign) return;
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ design: JSON.stringify({ version: 1, design: currentDesign }) }).toString();
  history.replaceState(null, "", url);
  $("#share-link").value = url.href;
  $("#copy-share-link").disabled = false;
  $("#share-message").textContent = "Share link created; the design is encoded in the URL and is not uploaded.";
});
$("#copy-share-link").addEventListener("click", async () => {
  const link = $("#share-link").value;
  if (!link) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable. Select and copy the link from the field.");
    await navigator.clipboard.writeText(link);
    $("#share-message").textContent = "Design link copied to the clipboard.";
  } catch (error) {
    $("#share-link").focus();
    $("#share-link").select();
    $("#share-message").textContent = error.message;
  }
});
$("#print-report-button").addEventListener("click", () => {
  if (!currentDesign) return;
  renderPrintReport();
  window.print();
});
$("#add-measurement").addEventListener("click", createMeasurementRow);
$("#measurement-list").addEventListener("input", renderMeasurements);
$("#calibration-enabled").addEventListener("change", renderMeasurements);
$("#heatmap").addEventListener("pointermove", updatePointReadout);
$("#heatmap").addEventListener("pointerdown", (event) => {
  if (heatmapPanning) {
    const canvas = $("#heatmap");
    canvas.setPointerCapture(event.pointerId);
    heatmapPanStart = {
      clientX: event.clientX,
      clientY: event.clientY,
      panX: heatmapPan.x,
      panY: heatmapPan.y,
    };
  } else {
    updatePointReadout(event);
  }
});
$("#heatmap").addEventListener("pointerup", () => { heatmapPanStart = null; });
$("#heatmap").addEventListener("pointercancel", () => { heatmapPanStart = null; });
$("#heatmap-scale").addEventListener("change", () => {
  $("#heatmap-fixed-max").disabled = $("#heatmap-scale").value !== "fixed";
  redrawHeatmap();
});
$("#heatmap-fixed-max").addEventListener("input", redrawHeatmap);
$("#map-zoom").addEventListener("input", (event) => {
  heatmapZoom = Number(event.target.value);
  redrawHeatmap();
});
$("#map-pan-toggle").addEventListener("click", (event) => {
  heatmapPanning = !heatmapPanning;
  event.currentTarget.setAttribute("aria-pressed", String(heatmapPanning));
  event.currentTarget.textContent = heatmapPanning ? "Pan mode on" : "Pan map";
});
$("#map-reset").addEventListener("click", () => {
  heatmapZoom = 1;
  heatmapPan = { x: 0, y: 0 };
  $("#map-zoom").value = 1;
  redrawHeatmap();
});
$("#unit-system").addEventListener("change", (event) => {
  const newScale = event.target.value === "cm" ? 100 : 1;
  const oldScale = newScale === 100 ? 1 : 100;
  document.querySelectorAll('input[data-unit="m"]').forEach((input) => {
    input.value = Number(input.value) * newScale / oldScale;
    if (input.dataset.minM) input.min = Number(input.dataset.minM) * newScale;
    const unit = input.closest("label")?.querySelector("span");
    if (unit) unit.textContent = event.target.value;
  });
  update();
});
$("#beginner-mode").addEventListener("change", (event) => {
  $("#beginner-guide").hidden = !event.target.checked;
});
$("#undo-change").addEventListener("click", () => {
  if (!undoStack.length) return;
  redoStack.push(readDesign());
  const previous = undoStack.pop();
  loadDesign(previous);
  lastCommittedDesign = JSON.parse(JSON.stringify(previous));
  refreshHistoryButtons();
});
$("#redo-change").addEventListener("click", () => {
  if (!redoStack.length) return;
  undoStack.push(readDesign());
  const next = redoStack.pop();
  loadDesign(next);
  lastCommittedDesign = JSON.parse(JSON.stringify(next));
  refreshHistoryButtons();
});
$("#room-plan").addEventListener("pointerdown", (event) => {
  if (!currentDesign) return;
  const point = roomPlanPoint(event);
  const nearest = currentDesign.lamps
    .map((lamp, index) => ({
      index,
      x: (currentDesign.surface.x ?? 0) + lamp.x,
      y: (currentDesign.surface.y ?? 0) + lamp.y,
    }))
    .map((lamp) => ({ ...lamp, distance: Math.hypot(point.x - lamp.x, point.y - lamp.y) }))
    .filter((lamp) => lamp.distance * point.scale <= 22)
    .sort((a, b) => a.distance - b.distance)[0];
  if (!nearest) return;
  draggedLampIndex = nearest.index;
  $("#room-plan").setPointerCapture(event.pointerId);
  moveLampFromPlan(event);
});
$("#room-plan").addEventListener("pointermove", moveLampFromPlan);
$("#room-plan").addEventListener("pointerup", () => { draggedLampIndex = null; });
$("#room-plan").addEventListener("pointercancel", () => { draggedLampIndex = null; });
$("#heatmap").addEventListener("keydown", (event) => {
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) || !currentDesign) return;
  event.preventDefault();
  const point = heatmapPoint ?? { x: 0, y: 0 };
  const step = event.shiftKey ? 0.1 : 0.01;
  if (event.key === "ArrowLeft") point.x -= step;
  if (event.key === "ArrowRight") point.x += step;
  if (event.key === "ArrowUp") point.y -= step;
  if (event.key === "ArrowDown") point.y += step;
  const x = Math.max(-currentDesign.surface.width / 2, Math.min(currentDesign.surface.width / 2, point.x));
  const y = Math.max(-currentDesign.surface.depth / 2, Math.min(currentDesign.surface.depth / 2, point.y));
  heatmapPoint = { x, y };
  showPointReadout(x, y);
});
$("#export-png").addEventListener("click", () => {
  $("#heatmap").toBlob((blob) => {
    if (!blob) {
      showError("Could not export the heat map image.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lumen-field-heatmap.png";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
});
$("#theme-toggle").addEventListener("click", () => {
  const dark = document.body.dataset.theme !== "dark";
  document.body.dataset.theme = dark ? "dark" : "light";
  try {
    localStorage.setItem("lumen-field-theme", dark ? "dark" : "light");
  } catch (error) {
    $("#storage-message").textContent = `Theme changed, but its preference could not be saved: ${error.message}`;
  }
  $("#theme-toggle").setAttribute("aria-label", `Switch to ${dark ? "light" : "dark"} mode`);
});
try {
  const theme = localStorage.getItem("lumen-field-theme");
  document.body.dataset.theme = theme === "dark" ? "dark" : "light";
  $("#theme-toggle").setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
} catch (error) {
  $("#save-message").textContent = `Theme preference could not be loaded: ${error.message}`;
}

createLamp();
updateLampLabels();
refreshSavedDesigns();
createMeasurementRow();
if (!loadSharedDesign()) {
  try {
    const saved = localStorage.getItem("lumen-field-autosave-v1");
    if (saved) {
      const design = JSON.parse(saved);
      const errors = validateDesign(design);
      if (errors.length) throw new Error(errors[0]);
      loadDesign(design);
      $("#autosave-message").textContent = "Restored the last autosaved design from this browser.";
    } else {
      update();
    }
  } catch (error) {
    $("#storage-message").textContent = `Could not restore the autosaved design: ${error.message}`;
    update();
  }
}
