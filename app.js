import { calculateGrid, illuminanceAtPoint, summarizeGrid, validateDesign } from "./math.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#design-form");
const lampList = $("#lamp-list");
const HEAT_COLORS = ["#263e8d", "#277ebc", "#42b9bd", "#9bcc70", "#f3d44a", "#e9693e"];
const STORAGE_KEY = "lumen-field-designs";
let currentDesign = null;
let currentGrid = null;

function createLamp(lamp = {}) {
  const index = lampList.children.length;
  const existingX = [...lampList.querySelectorAll('input[data-lamp="x"]')].map((input) => Number(input.value));
  const firstX = existingX[0] ?? 0;
  const width = Number($("#surface-width").value) || 1;
  let newX = lamp.x ?? 0;
  if (lamp.x === undefined && index > 0) {
    let step = 1;
    while (existingX.some((x) => Math.abs(x - (firstX + (width * step) / 4)) < 1e-9)) step += 1;
    newX = firstX + (width * step) / 4;
  }
  const card = document.createElement("section");
  card.className = "lamp-card";
  card.innerHTML = `
    <div class="lamp-card-head"><span>Lamp ${index + 1}</span>${index ? '<button class="remove-lamp" type="button">Remove</button>' : ""}</div>
    <div class="field-grid">
      ${lampField("X position", "x", newX)}
      ${lampField("Y position", "y", lamp.y ?? 0)}
      ${lampField("Height", "height", lamp.height ?? 0.6)}
      ${lampField("Tilt", "tilt", lamp.tilt ?? 0)}
      ${lampField("Direction", "direction", lamp.direction ?? 0)}
    </div>`;
  lampList.append(card);
  card.querySelector(".remove-lamp")?.addEventListener("click", () => {
    card.remove();
    updateLampLabels();
    update();
  });
  card.querySelectorAll("input").forEach((input) => input.addEventListener("input", update));
}

function lampField(label, key, value) {
  const units = { x: "m", y: "m", height: "m", tilt: "°", direction: "°" };
  const constraints = key === "height" ? 'min="0.1"' : key === "tilt" ? 'min="0" max="89"' : "";
  return `<label>${label}<span>${units[key]}</span><input type="number" data-lamp="${key}" value="${value}" step="any" ${constraints} required></label>`;
}

function updateLampLabels() {
  [...lampList.children].forEach((card, index) => {
    card.querySelector(".lamp-card-head span").textContent = `Lamp ${index + 1}`;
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
        update();
      });
      card.querySelector(".lamp-card-head").append(button);
    }
  });
  $("#add-lamp").disabled = lampList.children.length >= 4;
  $("#add-lamp").textContent = lampList.children.length >= 4 ? "Maximum 4 lamps" : "＋ Add lamp";
}

function readDesign() {
  return {
    flux: Number($("#flux").value),
    beamAngle: Number($("#beam-angle").value),
    transmission: Number($("#transmission").value),
    power: Number($("#power").value),
    surface: { width: Number($("#surface-width").value), depth: Number($("#surface-depth").value) },
    lamps: [...lampList.children].map((card) => Object.fromEntries(
      [...card.querySelectorAll("input")].map((input) => [input.dataset.lamp, Number(input.value)]),
    )),
  };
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

function drawHeatmap(canvas, grid, scaleMaximum) {
  const context = canvas.getContext("2d");
  const maximum = scaleMaximum ?? Math.max(...grid.cells.map((cell) => cell.lux));
  const cellWidth = canvas.width / grid.columns;
  const cellHeight = canvas.height / grid.rows;
  grid.cells.forEach((cell, index) => {
    context.fillStyle = colorFor(cell.lux, maximum);
    context.fillRect((index % grid.columns) * cellWidth, Math.floor(index / grid.columns) * cellHeight, Math.ceil(cellWidth), Math.ceil(cellHeight));
  });
  return maximum;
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
    const half = (design.beamAngle * Math.PI) / 360;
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

function showError(message = "") {
  $("#error-message").textContent = message;
}

function update() {
  const design = readDesign();
  const errors = validateDesign(design);
  if (errors.length) {
    currentDesign = null;
    currentGrid = null;
    $("#export-csv").disabled = true;
    $("#export-png").disabled = true;
    ["center", "maximum", "minimum", "average", "uniformity", "lumens", "efficacy"].forEach((metric) => {
      $(`#metric-${metric}`).textContent = "—";
    });
    $("#metric-flux-percent").textContent = "of emitted flux";
    $("#legend-range").textContent = "";
    $("#heatmap").getContext("2d").clearRect(0, 0, $("#heatmap").width, $("#heatmap").height);
    $("#side-view").getContext("2d").clearRect(0, 0, $("#side-view").width, $("#side-view").height);
    showError(errors[0]);
    return;
  }
  currentDesign = design;
  currentGrid = calculateGrid(design);
  const stats = summarizeGrid(design, currentGrid);
  $("#export-csv").disabled = false;
  $("#export-png").disabled = false;
  const maximum = drawHeatmap($("#heatmap"), currentGrid);
  drawSideView($("#side-view"), design);
  $("#legend-range").textContent = `0 – ${format(maximum)} lux`;
  $("#metric-center").textContent = format(stats.center);
  $("#metric-maximum").textContent = format(stats.maximum);
  $("#metric-minimum").textContent = format(stats.minimum);
  $("#metric-average").textContent = format(stats.average);
  $("#metric-uniformity").textContent = format(stats.uniformity, 2);
  $("#metric-lumens").textContent = `${format(stats.reachedLumens)} lm`;
  $("#metric-flux-percent").textContent = `${format(stats.fluxPercent)}% of emitted flux`;
  $("#metric-efficacy").textContent = format(stats.lumensPerWatt);
  $("#heatmap").setAttribute("aria-label", `Illuminance heat map: centre ${format(stats.center)} lux, minimum ${format(stats.minimum)} lux, maximum ${format(stats.maximum)} lux.`);
  showError();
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
  ["#compare-a", "#compare-b", "#load-design"].forEach((selector) => {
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
  const selected = [$("#compare-a").value, $("#compare-b").value].map((id) => designs.find((design) => design.id === id));
  const container = $("#comparison");
  container.replaceChildren();
  if (selected.some((design) => !design)) {
    $("#storage-message").textContent = "Choose two saved designs to compare.";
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
  $("#flux").value = design.flux;
  $("#beam-angle").value = design.beamAngle;
  $("#transmission").value = design.transmission;
  $("#power").value = design.power;
  $("#surface-width").value = design.surface.width;
  $("#surface-depth").value = design.surface.depth;
  lampList.replaceChildren();
  design.lamps.forEach(createLamp);
  updateLampLabels();
  update();
}

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", update);
$("#add-lamp").addEventListener("click", () => {
  if (lampList.children.length < 4) {
    createLamp();
    updateLampLabels();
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
update();
