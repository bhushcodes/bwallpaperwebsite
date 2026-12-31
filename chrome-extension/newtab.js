// bwallpaper Chrome Extension — New Tab Controller
// All 9 widgets are dynamic, real-time synced with system events and chrome.storage.

const KEYS = {
  LAYOUT: "bw_layout",
  SETTINGS: "bw_settings",
  POMO: "bw_pomodoro",
  TODOS: "bw_todos",
  INTENTION: "bw_intention",
  SCRATCHPAD: "bw_scratchpad",
  COUNTDOWN: "bw_countdown",
  USAGE: "bw_site_usage",
  ACTIVE_SESSION: "bw_active_session"
};

const WIDGET_META = [
  { id: "clock", title: "Clock", minW: 185, minH: 96 },
  { id: "pomodoro", title: "Pomodoro", minW: 220, minH: 235 },
  { id: "todo", title: "Tasks", minW: 230, minH: 190 },
  { id: "intention", title: "Focus Intention", minW: 220, minH: 96 },
  { id: "scratchpad", title: "Scratchpad", minW: 220, minH: 165 },
  { id: "countdown", title: "Countdown", minW: 205, minH: 120 },
  { id: "breathing", title: "Breathing Pacer", minW: 195, minH: 180 },
  { id: "battery", title: "Power", minW: 180, minH: 94 },
  { id: "usage", title: "Site Usage", minW: 225, minH: 170 }
];

function defaultLayout() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cx = Math.max(40, Math.round(w / 2 - 130));
  return {
    clock:      { visible: true, x: cx, y: 42, w: 260, h: 112 },
    intention:  { visible: true, x: cx, y: 170, w: 260, h: 102 },
    pomodoro:   { visible: true, x: 40, y: 42, w: 250, h: 255 },
    todo:       { visible: true, x: 40, y: 314, w: 250, h: 245 },
    battery:    { visible: true, x: Math.max(40, w - 280), y: 42, w: 240, h: 102 },
    countdown:  { visible: true, x: Math.max(40, w - 280), y: 160, w: 240, h: 132 },
    usage:      { visible: true, x: Math.max(40, w - 280), y: 308, w: 240, h: 220 },
    breathing:  { visible: true, x: cx + 25, y: Math.max(290, h - 245), w: 210, h: 195 },
    scratchpad: { visible: true, x: 310, y: Math.max(290, h - 235), w: 250, h: 185 }
  };
}

const DEFAULT_SETTINGS = {
  preset: "ring",
  customImage: null,
  dim: 35,
  blur: 0,
  use24h: true,
  soundEnabled: true
};

const DEFAULT_POMO = {
  phase: "focus",
  isRunning: false,
  endTimeMs: null,
  remainingSec: 25 * 60,
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsBeforeLong: 4,
  completedInCycle: 0
};

const DEFAULT_COUNTDOWN = {
  title: "Milestone",
  targetIso: new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10)
};

let state = {
  layout: defaultLayout(),
  settings: { ...DEFAULT_SETTINGS },
  pomodoro: { ...DEFAULT_POMO },
  todos: [
    { id: 1, title: "Review focus plan", done: false },
    { id: 2, title: "25m deep work", done: false }
  ],
  intention: "Deep focus on one priority",
  scratchpad: "",
  countdown: { ...DEFAULT_COUNTDOWN },
  usage: {},
  activeSession: null,
  battery: { level: null, charging: false, supported: false }
};

let hideCompletedTodos = false;
let editingTodoId = null;
let editingIntention = false;
let countdownSettingsOpen = false;
let breathingActive = false;
let breathingStartMs = 0;

// ---- Storage Helpers ----
async function loadState() {
  const res = await chrome.storage.local.get(Object.values(KEYS));
  if (res[KEYS.LAYOUT]) state.layout = { ...defaultLayout(), ...res[KEYS.LAYOUT] };
  if (res[KEYS.SETTINGS]) state.settings = { ...DEFAULT_SETTINGS, ...res[KEYS.SETTINGS] };
  if (res[KEYS.POMO]) state.pomodoro = { ...DEFAULT_POMO, ...res[KEYS.POMO] };
  if (Array.isArray(res[KEYS.TODOS])) state.todos = res[KEYS.TODOS];
  if (typeof res[KEYS.INTENTION] === "string") state.intention = res[KEYS.INTENTION];
  if (typeof res[KEYS.SCRATCHPAD] === "string") state.scratchpad = res[KEYS.SCRATCHPAD];
  if (res[KEYS.COUNTDOWN]) state.countdown = { ...DEFAULT_COUNTDOWN, ...res[KEYS.COUNTDOWN] };
  if (res[KEYS.USAGE]) state.usage = res[KEYS.USAGE];
  state.activeSession = res[KEYS.ACTIVE_SESSION] || null;
}

function saveKey(key, value) {
  chrome.storage.local.set({ [key]: value });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  let needsWidgetRender = false;
  if (changes[KEYS.LAYOUT]) {
    state.layout = { ...defaultLayout(), ...changes[KEYS.LAYOUT].newValue };
    renderAllWidgets();
    renderDrawerToggles();
  }
  if (changes[KEYS.SETTINGS]) {
    state.settings = { ...DEFAULT_SETTINGS, ...changes[KEYS.SETTINGS].newValue };
    applyWallpaper();
    renderClock();
  }
  if (changes[KEYS.POMO]) {
    state.pomodoro = { ...DEFAULT_POMO, ...changes[KEYS.POMO].newValue };
    renderPomodoro();
  }
  if (changes[KEYS.TODOS]) {
    state.todos = changes[KEYS.TODOS].newValue || [];
    renderTodo();
  }
  if (changes[KEYS.INTENTION]) {
    state.intention = changes[KEYS.INTENTION].newValue || "";
    if (!editingIntention) renderIntention();
  }
  if (changes[KEYS.SCRATCHPAD]) {
    state.scratchpad = changes[KEYS.SCRATCHPAD].newValue || "";
    const ta = document.getElementById("scratch-textarea");
    if (ta && document.activeElement !== ta) renderScratchpad();
  }
  if (changes[KEYS.COUNTDOWN]) {
    state.countdown = { ...DEFAULT_COUNTDOWN, ...changes[KEYS.COUNTDOWN].newValue };
    renderCountdown();
  }
  if (changes[KEYS.USAGE]) {
    state.usage = changes[KEYS.USAGE].newValue || {};
    needsWidgetRender = true;
  }
  if (changes[KEYS.ACTIVE_SESSION]) {
    state.activeSession = changes[KEYS.ACTIVE_SESSION].newValue || null;
    needsWidgetRender = true;
  }
  if (needsWidgetRender) renderUsage();
});

// ---- Audio Chime ----
function playBeep(doubleBeep = false) {
  if (!state.settings.soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const playTone = (startAt, freq, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.08, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + dur);
    };
    const now = ctx.currentTime;
    playTone(now, 660, 0.14);
    if (doubleBeep) playTone(now + 0.18, 880, 0.22);
  } catch {
    // Ignore audio errors
  }
}

// ---- Wallpaper ----
function applyWallpaper() {
  const layer = document.getElementById("wallpaper-layer");
  const dim = document.getElementById("wallpaper-dim");
  layer.className = "wallpaper-layer";
  if (state.settings.customImage) {
    layer.style.backgroundImage = `url("${state.settings.customImage}")`;
  } else {
    layer.style.backgroundImage = "";
    layer.classList.add(`preset-${state.settings.preset || "ring"}`);
  }
  layer.style.filter = state.settings.blur > 0 ? `blur(${state.settings.blur}px)` : "none";
  dim.style.background = `rgba(0, 0, 0, ${(state.settings.dim || 0) / 100})`;

  document.querySelectorAll("#wallpaper-presets .preset-chip").forEach((btn) => {
    btn.classList.toggle("active", !state.settings.customImage && btn.dataset.preset === state.settings.preset);
  });
  document.getElementById("slider-dim").value = state.settings.dim;
  document.getElementById("slider-blur").value = state.settings.blur;
  document.getElementById("toggle-24h").checked = state.settings.use24h;
  document.getElementById("toggle-sound").checked = state.settings.soundEnabled;
}

// ---- Canvas & Widget Containers ----
function clampPosition(x, y, w, h) {
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(8, y), maxY)
  };
}

function createWidgetShell(meta) {
  const cfg = state.layout[meta.id];
  const el = document.createElement("section");
  el.className = "widget";
  el.id = `widget-${meta.id}`;
  const pos = clampPosition(cfg.x, cfg.y, cfg.w, cfg.h);
  el.style.left = `${pos.x}px`;
  el.style.top = `${pos.y}px`;
  el.style.width = `${cfg.w}px`;
  el.style.height = `${cfg.h}px`;

  const header = document.createElement("div");
  header.className = "widget-header";
  header.innerHTML = `<span class="widget-grip">≡</span><span class="widget-title" id="title-${meta.id}">${meta.title}</span>`;

  const body = document.createElement("div");
  body.className = "widget-body";
  body.id = `body-${meta.id}`;

  const resize = document.createElement("div");
  resize.className = "resize-handle";

  // Dragging
  header.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.classList.add("dragging");
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = parseFloat(el.style.left);
    const origTop = parseFloat(el.style.top);

    const onMove = (ev) => {
      const clamped = clampPosition(
        origLeft + (ev.clientX - startX),
        origTop + (ev.clientY - startY),
        el.offsetWidth,
        el.offsetHeight
      );
      el.style.left = `${clamped.x}px`;
      el.style.top = `${clamped.y}px`;
    };
    const onUp = () => {
      el.classList.remove("dragging");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      state.layout[meta.id].x = parseFloat(el.style.left);
      state.layout[meta.id].y = parseFloat(el.style.top);
      saveKey(KEYS.LAYOUT, state.layout);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  // Resizing
  resize.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = el.offsetWidth;
    const origH = el.offsetHeight;

    const onMove = (ev) => {
      const newW = Math.min(620, Math.max(meta.minW, origW + (ev.clientX - startX)));
      const newH = Math.min(640, Math.max(meta.minH, origH + (ev.clientY - startY)));
      el.style.width = `${newW}px`;
      el.style.height = `${newH}px`;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      state.layout[meta.id].w = el.offsetWidth;
      state.layout[meta.id].h = el.offsetHeight;
      saveKey(KEYS.LAYOUT, state.layout);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  el.append(header, body, resize);
  return el;
}

function renderAllWidgets() {
  const canvas = document.getElementById("canvas");
  canvas.innerHTML = "";
  for (const meta of WIDGET_META) {
    const cfg = state.layout[meta.id];
    if (!cfg || !cfg.visible) continue;
    canvas.appendChild(createWidgetShell(meta));
  }
  renderClock();
  renderPomodoro();
  renderTodo();
  renderIntention();
  renderScratchpad();
  renderCountdown();
  renderBreathing();
  renderBattery();
  renderUsage();
}

// ---- 1. Clock Widget ----
function renderClock() {
  const body = document.getElementById("body-clock");
  if (!body) return;
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: !state.settings.use24h
  });
  const dateStr = now.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
  body.innerHTML = `
    <div class="mono-big" style="font-size: 36px;">${timeStr}</div>
    <div class="subtitle">${dateStr}</div>
  `;
}

// ---- 2. Pomodoro Widget ----
function pomoPhaseDurationSec(phase) {
  const p = state.pomodoro;
  if (phase === "shortBreak") return (p.shortBreakMinutes || 5) * 60;
  if (phase === "longBreak") return (p.longBreakMinutes || 15) * 60;
  return (p.focusMinutes || 25) * 60;
}

function getPomoRemainingSec() {
  const p = state.pomodoro;
  if (p.isRunning && p.endTimeMs) {
    return Math.max(0, Math.ceil((p.endTimeMs - Date.now()) / 1000));
  }
  return Math.max(0, p.remainingSec ?? pomoPhaseDurationSec(p.phase));
}

function formatMMSS(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function updatePomodoro(next) {
  state.pomodoro = { ...state.pomodoro, ...next };
  saveKey(KEYS.POMO, state.pomodoro);
  if (state.pomodoro.isRunning && state.pomodoro.endTimeMs) {
    chrome.alarms.create("bw_pomodoro_done", { when: state.pomodoro.endTimeMs });
  } else {
    chrome.alarms.clear("bw_pomodoro_done");
  }
  renderPomodoro();
}

function renderPomodoro() {
  const body = document.getElementById("body-pomodoro");
  const titleEl = document.getElementById("title-pomodoro");
  if (!body) return;
  const p = state.pomodoro;
  const rem = getPomoRemainingSec();

  if (p.isRunning && rem <= 0) {
    playBeep(true);
    const nextCompleted = p.phase === "focus" ? (p.completedInCycle || 0) + 1 : p.completedInCycle || 0;
    const nextPhase =
      p.phase === "focus"
        ? nextCompleted >= (p.sessionsBeforeLong || 4)
          ? "longBreak"
          : "shortBreak"
        : "focus";
    updatePomodoro({
      isRunning: false,
      endTimeMs: null,
      phase: nextPhase,
      remainingSec: pomoPhaseDurationSec(nextPhase),
      completedInCycle: nextPhase === "longBreak" ? 0 : nextCompleted
    });
    return;
  }

  const phaseNames = { focus: "Focus", shortBreak: "Short Break", longBreak: "Long Break" };
  if (titleEl) titleEl.textContent = phaseNames[p.phase] || "Pomodoro";

  const total = Math.max(1, pomoPhaseDurationSec(p.phase));
  const progress = Math.min(1, Math.max(0, (total - rem) / total));
  const r = 46;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - progress);

  body.innerHTML = `
    <div class="pomo-wrap">
      <div class="pill-row">
        <button class="chip-btn ${p.phase === "focus" ? "active" : ""}" data-phase="focus">Focus</button>
        <button class="chip-btn ${p.phase === "shortBreak" ? "active" : ""}" data-phase="shortBreak">Short</button>
        <button class="chip-btn ${p.phase === "longBreak" ? "active" : ""}" data-phase="longBreak">Long</button>
      </div>
      <div class="pomo-ring-box">
        <svg viewBox="0 0 104 104">
          <circle cx="52" cy="52" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="4" />
          <circle cx="52" cy="52" r="${r}" fill="none" stroke="rgba(255,255,255,0.92)" stroke-width="4"
            stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}" />
        </svg>
        <div class="pomo-time">${formatMMSS(rem)}</div>
      </div>
      <div class="pill-row">
        <button class="primary-btn" id="pomo-toggle">${p.isRunning ? "Pause" : "Start"}</button>
        <button class="secondary-btn" id="pomo-reset">Reset</button>
        <span style="font-family:var(--mono);font-size:11px;color:var(--text-muted);">${p.completedInCycle || 0}/${p.sessionsBeforeLong || 4}</span>
      </div>
    </div>
  `;

  body.querySelectorAll("[data-phase]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const phase = btn.dataset.phase;
      updatePomodoro({
        phase,
        isRunning: false,
        endTimeMs: null,
        remainingSec: pomoPhaseDurationSec(phase)
      });
    });
  });

  body.querySelector("#pomo-toggle").addEventListener("click", () => {
    playBeep(false);
    if (p.isRunning) {
      updatePomodoro({
        isRunning: false,
        endTimeMs: null,
        remainingSec: getPomoRemainingSec()
      });
    } else {
      const sec = rem > 0 ? rem : pomoPhaseDurationSec(p.phase);
      updatePomodoro({
        isRunning: true,
        endTimeMs: Date.now() + sec * 1000,
        remainingSec: sec
      });
    }
  });

  body.querySelector("#pomo-reset").addEventListener("click", () => {
    updatePomodoro({
      isRunning: false,
      endTimeMs: null,
      remainingSec: pomoPhaseDurationSec(p.phase)
    });
  });
}

// ---- 3. To-Do List Widget ----
function renderTodo() {
  const body = document.getElementById("body-todo");
  const titleEl = document.getElementById("title-todo");
  if (!body) return;
  const pending = state.todos.filter((t) => !t.done).length;
  if (titleEl) titleEl.textContent = `Tasks · ${pending} pending`;

  const visible = hideCompletedTodos ? state.todos.filter((t) => !t.done) : state.todos;
  const hasDone = state.todos.some((t) => t.done);

  body.innerHTML = `
    <div class="todo-wrap">
      <form class="todo-add-row" id="todo-form">
        <input class="text-input" id="todo-input" placeholder="Add task..." />
        <button class="primary-btn" type="submit">+</button>
      </form>
      <div class="todo-list" id="todo-list"></div>
      ${hasDone ? `
        <div class="todo-footer">
          <button class="link-btn" id="todo-hide-done">${hideCompletedTodos ? "Show Done" : "Hide Done"}</button>
          <button class="link-btn" id="todo-clear-done">Clear Done</button>
        </div>
      ` : ""}
    </div>
  `;

  const list = body.querySelector("#todo-list");
  if (visible.length === 0) {
    list.innerHTML = `<div class="subtitle" style="margin:auto;">${state.todos.length === 0 ? "No tasks yet" : "All tasks completed"}</div>`;
  } else {
    for (const item of visible) {
      const row = document.createElement("div");
      row.className = "todo-item";
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "todo-check";
      check.checked = item.done;
      check.addEventListener("change", () => {
        item.done = check.checked;
        saveKey(KEYS.TODOS, state.todos);
        renderTodo();
      });

      if (editingTodoId === item.id) {
        const editInput = document.createElement("input");
        editInput.className = "text-input";
        editInput.value = item.title;
        editInput.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            const val = editInput.value.trim();
            if (val) item.title = val;
            editingTodoId = null;
            saveKey(KEYS.TODOS, state.todos);
            renderTodo();
          } else if (ev.key === "Escape") {
            editingTodoId = null;
            renderTodo();
          }
        });
        row.append(check, editInput);
        setTimeout(() => editInput.focus(), 0);
      } else {
        const span = document.createElement("span");
        span.className = `todo-text ${item.done ? "done" : ""}`;
        span.textContent = item.title;
        span.title = "Double-click to edit";
        span.addEventListener("dblclick", () => {
          editingTodoId = item.id;
          renderTodo();
        });
        row.append(check, span);
      }

      const del = document.createElement("button");
      del.className = "todo-del";
      del.textContent = "✕";
      del.addEventListener("click", () => {
        state.todos = state.todos.filter((t) => t.id !== item.id);
        saveKey(KEYS.TODOS, state.todos);
        renderTodo();
      });
      row.appendChild(del);
      list.appendChild(row);
    }
  }

  body.querySelector("#todo-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = body.querySelector("#todo-input");
    const title = input.value.trim();
    if (!title) return;
    state.todos.unshift({ id: Date.now(), title, done: false });
    saveKey(KEYS.TODOS, state.todos);
    renderTodo();
  });

  const hideBtn = body.querySelector("#todo-hide-done");
  if (hideBtn) {
    hideBtn.addEventListener("click", () => {
      hideCompletedTodos = !hideCompletedTodos;
      renderTodo();
    });
  }
  const clearBtn = body.querySelector("#todo-clear-done");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      state.todos = state.todos.filter((t) => !t.done);
      saveKey(KEYS.TODOS, state.todos);
      renderTodo();
    });
  }
}

// ---- 4. Focus Intention Widget ----
function renderIntention() {
  const body = document.getElementById("body-intention");
  if (!body) return;
  if (editingIntention) {
    body.innerHTML = `<input class="text-input" id="intention-input" style="text-align:center;" placeholder="Today's one priority..." />`;
    const input = body.querySelector("#intention-input");
    input.value = state.intention;
    input.focus();
    const commit = () => {
      state.intention = input.value.trim();
      editingIntention = false;
      saveKey(KEYS.INTENTION, state.intention);
      renderIntention();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") commit();
      if (e.key === "Escape") {
        editingIntention = false;
        renderIntention();
      }
    });
    input.addEventListener("blur", commit);
  } else {
    const empty = !state.intention;
    body.innerHTML = `
      <div id="intention-display" style="text-align:center;font-size:14px;font-weight:500;cursor:pointer;color:${empty ? "var(--text-dim)" : "var(--text)"};">
        ${empty ? "Click to set today's intention" : escapeHtml(state.intention)}
      </div>
    `;
    body.querySelector("#intention-display").addEventListener("click", () => {
      editingIntention = true;
      renderIntention();
    });
  }
}

// ---- 5. Scratchpad Widget ----
function renderScratchpad() {
  const body = document.getElementById("body-scratchpad");
  if (!body) return;
  body.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:6px;height:100%;">
      <textarea class="textarea-input" id="scratch-textarea" placeholder="Quick notes..."></textarea>
      <div class="scratch-footer">
        <span id="scratch-count">${state.scratchpad.length} chars</span>
        <button class="link-btn" id="scratch-clear">${state.scratchpad.length ? "Clear" : ""}</button>
      </div>
    </div>
  `;
  const ta = body.querySelector("#scratch-textarea");
  ta.value = state.scratchpad;
  ta.addEventListener("input", () => {
    state.scratchpad = ta.value;
    body.querySelector("#scratch-count").textContent = `${state.scratchpad.length} chars`;
    body.querySelector("#scratch-clear").textContent = state.scratchpad.length ? "Clear" : "";
    saveKey(KEYS.SCRATCHPAD, state.scratchpad);
  });
  body.querySelector("#scratch-clear").addEventListener("click", () => {
    state.scratchpad = "";
    saveKey(KEYS.SCRATCHPAD, "");
    renderScratchpad();
  });
}

// ---- 6. Countdown Widget ----
function formatCountdown(targetIso) {
  const target = new Date(`${targetIso}T00:00:00`).getTime();
  const diffSec = Math.floor((target - Date.now()) / 1000);
  if (Number.isNaN(diffSec) || diffSec <= 0) return "Reached";
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

function renderCountdown() {
  const body = document.getElementById("body-countdown");
  if (!body) return;
  if (countdownSettingsOpen) {
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;color:var(--text-muted);">Edit Milestone</span>
          <button class="chip-btn" id="cd-toggle">Done</button>
        </div>
        <input class="text-input" id="cd-title" placeholder="Milestone title" />
        <input class="text-input" id="cd-date" type="date" />
      </div>
    `;
    const titleInput = body.querySelector("#cd-title");
    const dateInput = body.querySelector("#cd-date");
    titleInput.value = state.countdown.title;
    dateInput.value = state.countdown.targetIso;
    titleInput.addEventListener("input", () => {
      state.countdown.title = titleInput.value;
      saveKey(KEYS.COUNTDOWN, state.countdown);
    });
    dateInput.addEventListener("change", () => {
      state.countdown.targetIso = dateInput.value;
      saveKey(KEYS.COUNTDOWN, state.countdown);
    });
    body.querySelector("#cd-toggle").addEventListener("click", () => {
      countdownSettingsOpen = false;
      renderCountdown();
    });
  } else {
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:6px;height:100%;justify-content:space-between;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;font-weight:600;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(state.countdown.title || "Milestone")}</span>
          <button class="chip-btn" id="cd-toggle">⚙</button>
        </div>
        <div class="mono-big" id="cd-value" style="font-size:26px;">${formatCountdown(state.countdown.targetIso)}</div>
        <div></div>
      </div>
    `;
    body.querySelector("#cd-toggle").addEventListener("click", () => {
      countdownSettingsOpen = true;
      renderCountdown();
    });
  }
}

// ---- 7. Breathing Pacer Widget ----
function renderBreathing() {
  const body = document.getElementById("body-breathing");
  if (!body) return;
  body.innerHTML = `
    <div class="breath-wrap">
      <div class="breath-circle-outer">
        <div class="breath-circle-inner" id="breath-inner"></div>
        <div class="breath-label" id="breath-label">${breathingActive ? "Inhale" : "4·4·4·4"}</div>
      </div>
      <button class="${breathingActive ? "secondary-btn" : "primary-btn"}" id="breath-btn">
        ${breathingActive ? "Stop" : "Start Break"}
      </button>
    </div>
  `;
  body.querySelector("#breath-btn").addEventListener("click", () => {
    breathingActive = !breathingActive;
    if (breathingActive) {
      breathingStartMs = performance.now();
      requestAnimationFrame(tickBreathing);
    }
    renderBreathing();
  });
}

function tickBreathing(now) {
  if (!breathingActive) return;
  const inner = document.getElementById("breath-inner");
  const label = document.getElementById("breath-label");
  if (inner && label) {
    const phase = ((now - breathingStartMs) / 1000) % 16;
    let text = "Hold";
    let scale = 0.55;
    if (phase < 4) {
      text = "Inhale";
      scale = 0.55 + 0.45 * (phase / 4);
    } else if (phase < 8) {
      text = "Hold";
      scale = 1.0;
    } else if (phase < 12) {
      text = "Exhale";
      scale = 1.0 - 0.45 * ((phase - 8) / 4);
    } else {
      text = "Hold";
      scale = 0.55;
    }
    inner.style.transform = `scale(${scale.toFixed(3)})`;
    label.textContent = text;
  }
  requestAnimationFrame(tickBreathing);
}

// ---- 8. Battery & Power Widget (Real-Time System Sync) ----
function renderBattery() {
  const body = document.getElementById("body-battery");
  if (!body) return;
  const b = state.battery;
  if (!b.supported || b.level === null) {
    body.innerHTML = `
      <div class="mono-big" style="font-size:22px;">AC</div>
      <div class="subtitle">Power Connected</div>
    `;
    return;
  }
  const pct = Math.round(b.level * 100);
  body.innerHTML = `
    <div class="battery-row">
      <div class="battery-icon">
        <div class="battery-fill" style="width:${pct}%;"></div>
      </div>
      <div class="mono-big" style="font-size:26px;">${pct}%</div>
    </div>
    <div class="subtitle">${b.charging ? "Charging" : "On Battery"}</div>
  `;
}

async function initBatteryMonitor() {
  if (!("getBattery" in navigator)) return;
  try {
    const bat = await navigator.getBattery();
    const sync = () => {
      state.battery = { level: bat.level, charging: bat.charging, supported: true };
      renderBattery();
    };
    sync();
    bat.addEventListener("levelchange", sync);
    bat.addEventListener("chargingchange", sync);
    bat.addEventListener("chargingtimechange", sync);
    bat.addEventListener("dischargingtimechange", sync);
  } catch {
    // Fallback remains AC
  }
}

// ---- 9. Site Usage Today Widget ----
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const remS = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${remS}s`;
  return `${remS}s`;
}

function renderUsage() {
  const body = document.getElementById("body-usage");
  if (!body) return;
  const day = todayKey();
  const map = { ...(state.usage[day] || {}) };

  if (state.activeSession && state.activeSession.domain && state.activeSession.startedAt) {
    const liveSec = Math.max(0, (Date.now() - state.activeSession.startedAt) / 1000);
    map[state.activeSession.domain] = (map[state.activeSession.domain] || 0) + liveSec;
  }

  const entries = Object.entries(map)
    .map(([domain, seconds]) => ({ domain, seconds }))
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 5);

  const total = entries.reduce((acc, e) => acc + e.seconds, 0);
  if (entries.length === 0) {
    body.innerHTML = `<div class="subtitle">Browse sites to track today's usage</div>`;
    return;
  }

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:8px;">
      <span style="color:var(--text-muted);">Today</span>
      <span style="font-family:var(--mono);font-weight:600;">${formatDuration(total)}</span>
    </div>
    <div class="usage-list">
      ${entries.map((e) => {
        const pct = Math.min(100, Math.max(3, (e.seconds / Math.max(1, total)) * 100));
        return `
          <div>
            <div class="usage-row-top">
              <span class="usage-domain">${escapeHtml(e.domain)}</span>
              <span class="usage-dur">${formatDuration(e.seconds)}</span>
            </div>
            <div class="usage-bar-bg">
              <div class="usage-bar-fill" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

// ---- Drawer & Controls ----
function renderDrawerToggles() {
  const container = document.getElementById("widget-toggles");
  container.innerHTML = "";
  for (const meta of WIDGET_META) {
    const label = document.createElement("label");
    label.className = "toggle-row";
    const span = document.createElement("span");
    span.textContent = meta.title;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = state.layout[meta.id]?.visible !== false;
    cb.addEventListener("change", () => {
      state.layout[meta.id].visible = cb.checked;
      saveKey(KEYS.LAYOUT, state.layout);
      renderAllWidgets();
    });
    label.append(span, cb);
    container.appendChild(label);
  }
}

function initDrawer() {
  const drawer = document.getElementById("drawer");
  document.getElementById("btn-customize").addEventListener("click", () => {
    drawer.classList.toggle("hidden");
  });
  document.getElementById("btn-close-drawer").addEventListener("click", () => {
    drawer.classList.add("hidden");
  });

  document.querySelectorAll("#wallpaper-presets .preset-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.settings.preset = btn.dataset.preset;
      state.settings.customImage = null;
      saveKey(KEYS.SETTINGS, state.settings);
      applyWallpaper();
    });
  });

  const uploadInput = document.getElementById("wallpaper-upload");
  document.getElementById("btn-upload-wallpaper").addEventListener("click", () => uploadInput.click());
  uploadInput.addEventListener("change", () => {
    const file = uploadInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.settings.customImage = reader.result;
      saveKey(KEYS.SETTINGS, state.settings);
      applyWallpaper();
    };
    reader.readAsDataURL(file);
  });

  document.getElementById("btn-clear-wallpaper").addEventListener("click", () => {
    state.settings.customImage = null;
    saveKey(KEYS.SETTINGS, state.settings);
    applyWallpaper();
  });

  document.getElementById("slider-dim").addEventListener("input", (e) => {
    state.settings.dim = Number(e.target.value);
    saveKey(KEYS.SETTINGS, state.settings);
    applyWallpaper();
  });

  document.getElementById("slider-blur").addEventListener("input", (e) => {
    state.settings.blur = Number(e.target.value);
    saveKey(KEYS.SETTINGS, state.settings);
    applyWallpaper();
  });

  document.getElementById("toggle-24h").addEventListener("change", (e) => {
    state.settings.use24h = e.target.checked;
    saveKey(KEYS.SETTINGS, state.settings);
    renderClock();
  });

  document.getElementById("toggle-sound").addEventListener("change", (e) => {
    state.settings.soundEnabled = e.target.checked;
    saveKey(KEYS.SETTINGS, state.settings);
  });

  document.getElementById("btn-reset-layout").addEventListener("click", () => {
    state.layout = defaultLayout();
    saveKey(KEYS.LAYOUT, state.layout);
    renderAllWidgets();
    renderDrawerToggles();
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---- Boot ----
(async function boot() {
  await loadState();
  applyWallpaper();
  renderAllWidgets();
  renderDrawerToggles();
  initDrawer();
  initBatteryMonitor();

  // 1-second real-time loop for Clock, Pomodoro, Countdown, and Site Usage
  setInterval(() => {
    renderClock();
    if (state.pomodoro.isRunning) renderPomodoro();
    if (!countdownSettingsOpen) {
      const cdVal = document.getElementById("cd-value");
      if (cdVal) cdVal.textContent = formatCountdown(state.countdown.targetIso);
    }
    renderUsage();
  }, 1000);

  window.addEventListener("resize", () => {
    for (const meta of WIDGET_META) {
      const el = document.getElementById(`widget-${meta.id}`);
      if (!el) continue;
      const pos = clampPosition(parseFloat(el.style.left), parseFloat(el.style.top), el.offsetWidth, el.offsetHeight);
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
    }
  });
})();
