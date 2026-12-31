// app.js
/* ============================================================
   IoT Water Tank Dashboard
   - Tank depth: 150 cm
   - Firebase value = distance from sensor (10cm, 20cm...)
   - waterLevel = 150 - firebaseValue
   - Motor run logging: estimates motor runs from Tank 1 level decreases
   ============================================================ */

const TANK_DEPTH = 150;          // cm
const MAX_POINTS = 40;           // points shown on each chart
const MOTOR_STORAGE_KEY = "motorLog_v1";

/* ---------- DOM refs ---------- */
const el = {
  conn: document.getElementById("connStatus"),
  t1Cur: document.getElementById("tank1Current"),
  t1Pct: document.getElementById("tank1Percent"),
  t2Cur: document.getElementById("tank2Current"),
  t2Pct: document.getElementById("tank2Percent"),
  motorStatus: document.getElementById("motorStatus"),
  motorToday: document.getElementById("motorTotalToday"),
  logBody: document.getElementById("motorLogBody"),
  clearBtn: document.getElementById("clearLogBtn"),
  tank1Fill: document.getElementById("tank1Fill"),
  tank2Fill: document.getElementById("tank2Fill"),
  liveDate: document.getElementById("liveDate"),
};

/* ---------- Chart setup ---------- */
function makeChart(canvasId, color) {
  const ctx = document.getElementById(canvasId).getContext("2d");
  return new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [{
        label: "Water Level (cm)",
        data: [],
        borderColor: color,
        backgroundColor: color + "22",
        fill: true,
        tension: 0.35,
        pointRadius: 2.5,
        pointHoverRadius: 5,
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      scales: {
        y: {
          min: 0,
          max: TANK_DEPTH,
          title: { display: false },
          border: { display: false },
          grid: { color: "#edeaed", drawTicks: false },
          ticks: { color: "#8a8790", padding: 8, font: { size: 10 } },
        },
        x: {
          title: { display: false },
          border: { display: false },
          grid: { color: "#f5f3f5", drawTicks: false },
          ticks: { color: "#9a979d", maxRotation: 0, autoSkip: true, maxTicksLimit: 6, font: { size: 10 } },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) => ` ${c.parsed.y.toFixed(1)} cm`,
          },
        },
      },
    },
  });
}

const tank1Chart = makeChart("tank1Chart", "#6f1d73");
const tank2Chart = makeChart("tank2Chart", "#777981");

/* ---------- Helpers ---------- */
function pushPoint(chart, label, value) {
  chart.data.labels.push(label);
  chart.data.datasets[0].data.push(value);
  if (chart.data.labels.length > MAX_POINTS) {
    chart.data.labels.shift();
    chart.data.datasets[0].data.shift();
  }
  chart.update("none");
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function fmtDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}h ${m}m ${sec}s`;
}

function readDistance(snap, tankName) {
  const value = snap.val();
  if (value === null || value === undefined || value === "") {
    console.warn(`${tankName} distance is missing in Firebase.`);
    return null;
  }

  const distance = Number(value);
  if (!Number.isFinite(distance) || distance < 0 || distance > TANK_DEPTH) {
    console.warn(`${tankName} distance must be a number from 0 to ${TANK_DEPTH} cm.`);
    return null;
  }
  return distance;
}

/* ============================================================
   MOTOR RUN DETECTION
   Motor is ON when Tank 1 level is DECREASING.
   - On first decreasing sample → start time
   - When Tank 1 stops decreasing (or increases / stable) → end
   ============================================================ */
const motor = {
  isOn: false,
  startTs: null,
  lastLevel1: null,
  lastChangeTs: null,
  stableTimer: null,
  log: [], // {start, end, durationMs}
};

const STABLE_THRESHOLD_MS = 6000; // 6s no decrease → motor off

function loadLog() {
  try {
    const raw = localStorage.getItem(MOTOR_STORAGE_KEY);
    motor.log = raw ? JSON.parse(raw) : [];
  } catch { motor.log = []; }
  renderLog();
}

function saveLog() {
  localStorage.setItem(MOTOR_STORAGE_KEY, JSON.stringify(motor.log));
  renderLog();
}

function startMotor(ts) {
  motor.isOn = true;
  motor.startTs = ts;
  el.motorStatus.textContent = "ON";
  el.motorStatus.style.color = "#b43b3b";
}

function stopMotor(ts) {
  if (!motor.isOn || !motor.startTs) return;
  const durationMs = ts - motor.startTs;
  if (durationMs > 1000) { // ignore micro blips
    motor.log.unshift({
      start: motor.startTs,
      end: ts,
      durationMs,
    });
    saveLog();
  }
  motor.isOn = false;
  motor.startTs = null;
  el.motorStatus.textContent = "OFF";
  el.motorStatus.style.color = "#777981";
}

function processTank1ForMotor(level1, ts) {
  if (motor.lastLevel1 === null) {
    motor.lastLevel1 = level1;
    return;
  }

  const diff = level1 - motor.lastLevel1; // negative => decreasing => motor ON

  if (diff < -0.15) {
    // Tank 1 decreasing → motor ON
    if (!motor.isOn) startMotor(ts);
    motor.lastChangeTs = ts;
    clearTimeout(motor.stableTimer);
    motor.stableTimer = setTimeout(() => {
      if (motor.isOn) stopMotor(Date.now());
    }, STABLE_THRESHOLD_MS);
  } else if (diff > 0.15) {
    // Tank 1 filling → motor should be OFF
    if (motor.isOn) stopMotor(ts);
    motor.lastChangeTs = ts;
  }
  // else: stable — do nothing, timer will handle stop

  motor.lastLevel1 = level1;
}

/* ---------- Render motor log table ---------- */
function renderLog() {
  const tbody = el.logBody;
  tbody.innerHTML = "";

  if (!motor.log.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty">No motor runs recorded yet…</td></tr>`;
    updateTodayTotal();
    return;
  }

  motor.log.forEach((entry, i) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${fmtTime(entry.start)}</td>
      <td>${fmtTime(entry.end)}</td>
      <td>${fmtDuration(entry.durationMs)}</td>
    `;
    tbody.appendChild(tr);
  });

  updateTodayTotal();
}

function updateTodayTotal() {
  const today = new Date().toDateString();
  let totalMs = 0;
  motor.log.forEach((e) => {
    if (new Date(e.start).toDateString() === today) totalMs += e.durationMs;
  });
  el.motorToday.textContent = `Today: ${fmtDuration(totalMs)}`;
}

/* ---------- Clear log ---------- */
el.clearBtn.addEventListener("click", () => {
  if (confirm("Clear all motor run logs?")) {
    motor.log = [];
    saveLog();
  }
});

/* ============================================================
   FIREBASE LISTENERS
   Expected structure (Realtime Database):
   {
     "tank1": 10,   // distance from sensor in cm
     "tank2": 25
   }
   If you also push history, adjust the path accordingly.
   ============================================================ */

function showFirebaseError(error) {
  console.error("Firebase listener failed:", error);
  el.conn.textContent = "Firebase error";
  el.conn.classList.remove("online");
  el.conn.classList.add("offline");
}

if (!database) {
  el.conn.textContent = "Configure Firebase";
  el.conn.classList.add("offline");
} else {
  /* ---- Both tanks ---- */
  database.ref("/").on("value", (snap) => {
    let tank1Snap = snap.child("tank1");
    let tank2Snap = snap.child("tank2");

    snap.forEach((childSnap) => {
      const key = childSnap.key ? childSnap.key.trim() : "";
      if (key === "tank1" && !tank1Snap.exists()) tank1Snap = childSnap;
      if (key === "tank2" && !tank2Snap.exists()) tank2Snap = childSnap;
    });

    const raw1 = readDistance(tank1Snap, "Tank 1");
    if (raw1 !== null) {
      const level1 = TANK_DEPTH - raw1;
      const now1 = Date.now();
      const label1 = fmtTime(now1);

      el.t1Cur.textContent = `${level1.toFixed(1)} cm`;
      el.t1Pct.textContent = `${((level1 / TANK_DEPTH) * 100).toFixed(0)} %`;
      el.tank1Fill.style.height = `${Math.max(0, Math.min(100, (level1 / TANK_DEPTH) * 100))}%`;

      pushPoint(tank1Chart, label1, level1);
      processTank1ForMotor(level1, now1);
    }

    const raw2 = readDistance(tank2Snap, "Tank 2");
    if (raw2 !== null) {
      const level2 = TANK_DEPTH - raw2;
      const now2 = Date.now();
      const label2 = fmtTime(now2);

      el.t2Cur.textContent = `${level2.toFixed(1)} cm`;
      el.t2Pct.textContent = `${((level2 / TANK_DEPTH) * 100).toFixed(0)} %`;
      el.tank2Fill.style.height = `${Math.max(0, Math.min(100, (level2 / TANK_DEPTH) * 100))}%`;

      pushPoint(tank2Chart, label2, level2);
    }
  }, showFirebaseError);

  /* ---- Tank 1 ---- */
  /*
  database.ref("/tank1").on("value", (snap) => {
    const raw = readDistance(snap, "Tank 1");
    if (raw === null) return;

    const level = TANK_DEPTH - raw;
    const now = Date.now();
    const label = fmtTime(now);

    el.t1Cur.textContent = `${level.toFixed(1)} cm`;
    el.t1Pct.textContent = `${((level / TANK_DEPTH) * 100).toFixed(0)} %`;
    el.tank1Fill.style.height = `${Math.max(0, Math.min(100, (level / TANK_DEPTH) * 100))}%`;

    pushPoint(tank1Chart, label, level);
    processTank1ForMotor(level, now);
  }, showFirebaseError);
  */

  /* ---- Tank 2 ---- */
  /*
  database.ref("/tank2").on("value", (snap) => {
    const raw = readDistance(snap, "Tank 2");
    if (raw === null) return;

    const level = TANK_DEPTH - raw;
    const now = Date.now();
    const label = fmtTime(now);

    el.t2Cur.textContent = `${level.toFixed(1)} cm`;
    el.t2Pct.textContent = `${((level / TANK_DEPTH) * 100).toFixed(0)} %`;
    el.tank2Fill.style.height = `${Math.max(0, Math.min(100, (level / TANK_DEPTH) * 100))}%`;

    pushPoint(tank2Chart, label, level);
  }, showFirebaseError);
  */

  /* ---------- Connection status ---------- */
  database.ref(".info/connected").on("value", (snap) => {
    const online = snap.val() === true;
    el.conn.textContent = online ? "● Online" : "● Offline";
    el.conn.classList.toggle("online", online);
    el.conn.classList.toggle("offline", !online);
  }, showFirebaseError);
}

/* ---------- Init ---------- */
loadLog();
el.motorStatus.textContent = "OFF";
el.liveDate.textContent = new Intl.DateTimeFormat([], {
  weekday: "short",
  day: "2-digit",
  month: "short",
}).format(new Date());

const navItems = Array.from(document.querySelectorAll(".nav-item"));

function setActiveNav(sectionId) {
  navItems.forEach((item) => {
    item.classList.toggle("active", item.dataset.section === sectionId);
  });
}

navItems.forEach((item) => {
  item.addEventListener("click", () => {
    setActiveNav(item.dataset.section);
  });
});