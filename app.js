// #region NAVIGATION BUTTONS
const contentArea = document.getElementById("pageContent");
const navButtons = document.querySelectorAll("#navbar .nav-btn");

async function loadScreen(filePath, activeButton) {
  if (!filePath) {
    contentArea.innerHTML = `
      <div class="panel">
        <p>No file path specified for this tab.</p>
      </div>
    `;
    renderStatusFields();
    initEnvelopeInCurrentTab();
    return;
  }

  navButtons.forEach((button) => {
    button.classList.toggle("actief", button === activeButton);
  });

  contentArea.innerHTML = `
    <div class="panel">
      <p>Loading...</p>
    </div>
  `;

  try {
    const response = await fetch(filePath);
    if (!response.ok) {
      throw new Error(`Could not load ${filePath} (${response.status})`);
    }

    const html = await response.text();
    contentArea.innerHTML = html;

    renderStatusFields();
    initEnvelopeInCurrentTab();
  } catch (error) {
    contentArea.innerHTML = `
      <div class="panel">
        <h2>Failed to load screen</h2>
        <p>${error.message}</p>
        <p>Check that the file exists and that the app is running via Live Server.</p>
      </div>
    `;
    renderStatusFields();
  }
}

navButtons.forEach((button) => {
  button.addEventListener("click", () => {
    loadScreen(button.dataset.pad, button);
  });
});

if (navButtons.length > 0) {
  const startIndex = navButtons.length > 2 ? 2 : 0;
  loadScreen(navButtons[startIndex].dataset.pad, navButtons[startIndex]);
}
// #endregion

// #region STATUS FIELD UPDATE
const statusState = {
  online: navigator.onLine ? "ONLINE" : "OFFLINE",
  sync: navigator.onLine ? "SYNCED" : "LOCAL"
};

function setElementTextOrValue(el, text) {
  if (!el) return;
  if ("value" in el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
    el.value = text;
  } else {
    el.textContent = text;
  }
}

function renderStatusFields() {
  setElementTextOrValue(document.getElementById("onlineStatus"), statusState.online);
  setElementTextOrValue(document.getElementById("syncStatus"), statusState.sync);
}

function setOnlineStatus(isOnline) {
  statusState.online = isOnline ? "ONLINE" : "OFFLINE";
  if (!isOnline) {
    statusState.sync = "LOCAL";
  }
  renderStatusFields();
}

function setSyncStatus(syncValue) {
  statusState.sync = syncValue;
  renderStatusFields();
}
// #endregion

// #region GOOGLE SHEET DATABASE
const RUNWAY_SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vR0OD_seYGlgxPK4uS33GJg-wiRPSwA_m934ZWjA3qgUmXqg0nL3BjlE6lmscXc_ub10_DW7R7Tx_3m/pub?gid=2107302922&single=true&output=csv";
const RUNWAY_STORAGE_KEY = "efb_runways_db_v1";
const RUNWAY_CHECK_INTERVAL_MS = 60 * 1000; // elke minuut

let runwayDatabase = {
  versionA1: null,
  headers: [],
  records: []
};

function parseCsvRows(csvText) {
  const rows = [];
  let currentRow = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"' && inQuotes && nextChar === '"') {
      currentCell += '"';
      i++;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && nextChar === "\n") i++;
      if (currentCell.length > 0 || currentRow.length > 0) {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      }
    } else {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows;
}

function buildRunwayDbFromCsv(csvText) {
  const rawRows = parseCsvRows(csvText);
  if (rawRows.length === 0) return null;

  const versionA1 = rawRows[0][0] ?? ""; // Cel A1
  const headers = rawRows[0] || [];
  const records = rawRows.slice(1).map((cells) => {
    const entry = {};
    headers.forEach((header, idx) => {
      entry[header || `col_${idx}`] = cells[idx] ?? "";
    });
    return entry;
  });

  return {
    versionA1,
    headers,
    records,
    updatedAt: new Date().toISOString()
  };
}

function saveRunwayDbLocal(db) {
  localStorage.setItem(RUNWAY_STORAGE_KEY, JSON.stringify(db));
}

function loadRunwayDbLocal() {
  try {
    const raw = localStorage.getItem(RUNWAY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn("Could not read local runway database:", err);
    return null;
  }
}

async function fetchRemoteRunwayDb() {
  const sep = RUNWAY_SHEET_CSV_URL.includes("?") ? "&" : "?";
  const url = `${RUNWAY_SHEET_CSV_URL}${sep}_ts=${Date.now()}`;

  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Google Sheet fetch failed (${response.status})`);
  }

  const csvText = await response.text();
  return buildRunwayDbFromCsv(csvText);
}

async function initRunwayDatabase() {
  const localDb = loadRunwayDbLocal();
  if (localDb) {
    runwayDatabase = localDb;
  }

  if (!navigator.onLine) {
    setOnlineStatus(false);
    setSyncStatus("LOCAL");
    return;
  }

  try {
    setSyncStatus("syncing...");
    const remoteDb = await fetchRemoteRunwayDb();
    if (remoteDb) {
      runwayDatabase = remoteDb;
      saveRunwayDbLocal(remoteDb);
      console.log("Runway DB fetched and saved locally. Cell A1:", remoteDb.versionA1);
    }
    setOnlineStatus(true);
    setSyncStatus("SYNCED");
  } catch (err) {
    console.warn("Initial sheet fetch failed, using local data:", err);
    setOnlineStatus(false);
    setSyncStatus("LOCAL");
  }
}

async function checkRunwayA1AndSync() {
  if (!RUNWAY_SHEET_CSV_URL) return;

  if (!navigator.onLine) {
    setOnlineStatus(false);
    setSyncStatus("LOCAL");
    return;
  }

  try {
    const remoteDb = await fetchRemoteRunwayDb();
    if (!remoteDb) return;

    setOnlineStatus(true);

    const currentLocalA1 = runwayDatabase?.versionA1 ?? null;
    if (remoteDb.versionA1 !== currentLocalA1) {
      console.log(`Cell A1 changed (${currentLocalA1} -> ${remoteDb.versionA1}). Re-saving database.`);
      setSyncStatus("syncing...");
      runwayDatabase = remoteDb;
      saveRunwayDbLocal(remoteDb);
      setSyncStatus("SYNCED");
    } else if (statusState.sync === "LOCAL") {
      setSyncStatus("SYNCED");
    }
  } catch (err) {
    console.warn("Periodic cell A1 check skipped:", err);
    setOnlineStatus(false);
    setSyncStatus("LOCAL");
  }
}

window.addEventListener("online", () => {
  setOnlineStatus(true);
  checkRunwayA1AndSync();
});

window.addEventListener("offline", () => {
  setOnlineStatus(false);
  setSyncStatus("LOCAL");
});

function startRunwayDatabaseSync() {
  renderStatusFields();
  initRunwayDatabase();
  setInterval(checkRunwayA1AndSync, RUNWAY_CHECK_INTERVAL_MS);
}
// #endregion

// #region CG ENVELOPE CHART
const dummyCgData = {
  minMass: 500,
  mtom: 750,
  minCG: 1.72,
  maxCG: 1.92,
  maxMassAtMinCG: 620,
  minCGAtMaxMass: 1.78,
  zfm: { cg: 1.79, mass: 630 },
  tom: { cg: 1.83, mass: 705 },
  lm:  { cg: 1.82, mass: 685 }
};

let envelopeResizeObserver = null;

function drawCgEnvelope(canvas, data) {
  if (!canvas) return;
  const parent = canvas.parentElement;
  if (!parent) return;

  const rect = parent.getBoundingClientRect();
  const width = Math.floor(rect.width);
  const height = Math.floor(rect.height);
  if (width <= 10 || height <= 10) return;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const pad = { top: 18, right: 18, bottom: 32, left: 48 };
  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = Math.max(10, height - pad.top - pad.bottom);

  const cgSpan = Math.max(0.05, data.maxCG - data.minCG);
  const massSpan = Math.max(50, data.mtom - data.minMass);

  const xMin = data.minCG - cgSpan * 0.1;
  const xMax = data.maxCG + cgSpan * 0.1;
  const yMin = data.minMass - massSpan * 0.1;
  const yMax = data.mtom + massSpan * 0.1;

  const toX = (cg) => pad.left + ((cg - xMin) / (xMax - xMin)) * plotW;
  const toY = (mass) => pad.top + plotH - ((mass - yMin) / (yMax - yMin)) * plotH;

  ctx.fillStyle = "#1b1438";
  ctx.fillRect(0, 0, width, height);

  const xSteps = 10;
  const ySteps = 10;
  ctx.lineWidth = 1;
  ctx.font = "11px sans-serif";

  for (let i = 0; i <= xSteps; i++) {
    const val = xMin + (i / xSteps) * (xMax - xMin);
    const x = toX(val);
    ctx.strokeStyle = i % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.10)";
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, pad.top + plotH);
    ctx.stroke();

    if (i % 2 === 0) {
      ctx.fillStyle = "#d8d4f0";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(val.toFixed(2), x, pad.top + plotH + 6);
    }
  }

  for (let j = 0; j <= ySteps; j++) {
    const val = yMin + (j / ySteps) * (yMax - yMin);
    const y = toY(val);
    ctx.strokeStyle = j % 2 === 0 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.10)";
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotW, y);
    ctx.stroke();

    if (j % 2 === 0) {
      ctx.fillStyle = "#d8d4f0";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(Math.round(val), pad.left - 8, y);
    }
  }

  const envelopePoints = [
    { cg: data.minCG, mass: data.minMass },
    { cg: data.minCG, mass: data.maxMassAtMinCG },
    { cg: data.minCGAtMaxMass, mass: data.mtom },
    { cg: data.maxCG, mass: data.mtom },
    { cg: data.maxCG, mass: data.minMass }
  ];

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.beginPath();
  envelopePoints.forEach((pt, idx) => {
    const px = toX(pt.cg);
    const py = toY(pt.mass);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();

  const flightPoints = [
    { label: "ZFM", pt: data.zfm },
    { label: "TOM", pt: data.tom },
    { label: "LM",  pt: data.lm }
  ].filter((item) => item.pt && Number.isFinite(item.pt.cg) && Number.isFinite(item.pt.mass));

  if (flightPoints.length > 0) {
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    flightPoints.forEach((item, idx) => {
      const px = toX(item.pt.cg);
      const py = toY(item.pt.mass);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    ctx.font = "bold 11px sans-serif";
    flightPoints.forEach((item) => {
      const px = toX(item.pt.cg);
      const py = toY(item.pt.mass);
      const r = 5;

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - r, py - r);
      ctx.lineTo(px + r, py + r);
      ctx.moveTo(px + r, py - r);
      ctx.lineTo(px - r, py + r);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(item.label, px + 7, py - 3);
    });
  }
}

function initEnvelopeInCurrentTab(data = dummyCgData) {
  if (envelopeResizeObserver) {
    envelopeResizeObserver.disconnect();
    envelopeResizeObserver = null;
  }

  const box = document.getElementById("cgEnvelopeBox");
  const canvas = document.getElementById("cgEnvelopeCanvas");
  if (!box || !canvas) return;

  drawCgEnvelope(canvas, data);

  envelopeResizeObserver = new ResizeObserver(() => {
    drawCgEnvelope(canvas, data);
  });
  envelopeResizeObserver.observe(box);
}
// #endregion

// #region STARTUP
console.log("STARTUP reached. SW supported:", "serviceWorker" in navigator);

function registerEfbServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    console.warn("Service workers not supported in this browser/context.");
    return;
  }

  navigator.serviceWorker
    .register("./service-worker.js")
    .then((reg) => {
      console.log("SW registered with scope:", reg.scope);
    })
    .catch((err) => {
      console.error("SW registration error:", err);
    });
}

if (document.readyState === "complete") {
  registerEfbServiceWorker();
} else {
  window.addEventListener("load", registerEfbServiceWorker);
}

startRunwayDatabaseSync();
// #endregion