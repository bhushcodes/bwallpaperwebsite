// bwallpaper Chrome Extension — Background Service Worker
// Tracks today's active domain usage and handles Pomodoro completion alarms.

const USAGE_KEY = "bw_site_usage";
const ACTIVE_SESSION_KEY = "bw_active_session";
const POMO_KEY = "bw_pomodoro";

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function extractDomain(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.hostname.replace(/^www\./, "");
    }
    return null;
  } catch {
    return null;
  }
}

async function flushCurrentSession(nextDomain = null) {
  const data = await chrome.storage.local.get([USAGE_KEY, ACTIVE_SESSION_KEY]);
  const usageByDay = data[USAGE_KEY] || {};
  const session = data[ACTIVE_SESSION_KEY];
  const now = Date.now();
  const day = todayKey();

  if (session && session.domain && session.startedAt) {
    const elapsedSec = Math.max(0, (now - session.startedAt) / 1000);
    if (elapsedSec > 0 && elapsedSec < 86400) {
      const sessionDay = session.day || day;
      const dayMap = usageByDay[sessionDay] || {};
      dayMap[session.domain] = (dayMap[session.domain] || 0) + elapsedSec;
      usageByDay[sessionDay] = dayMap;
    }
  }

  // Prune older than 14 days
  const keys = Object.keys(usageByDay).sort();
  if (keys.length > 14) {
    for (const k of keys.slice(0, keys.length - 14)) {
      delete usageByDay[k];
    }
  }

  const newSession = nextDomain
    ? { domain: nextDomain, startedAt: now, day }
    : null;

  await chrome.storage.local.set({
    [USAGE_KEY]: usageByDay,
    [ACTIVE_SESSION_KEY]: newSession
  });
}

async function syncActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab) {
      await flushCurrentSession(null);
      return;
    }
    const win = await chrome.windows.get(tab.windowId);
    if (!win.focused) {
      await flushCurrentSession(null);
      return;
    }
    const domain = extractDomain(tab.url);
    const data = await chrome.storage.local.get(ACTIVE_SESSION_KEY);
    const cur = data[ACTIVE_SESSION_KEY];
    if (cur && cur.domain === domain && cur.day === todayKey()) {
      return;
    }
    await flushCurrentSession(domain);
  } catch {
    // Ignore transient tab/window errors
  }
}

chrome.tabs.onActivated.addListener(() => {
  syncActiveTab();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.url) {
    syncActiveTab();
  }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    flushCurrentSession(null);
  } else {
    syncActiveTab();
  }
});

chrome.runtime.onStartup.addListener(() => {
  syncActiveTab();
});

chrome.runtime.onInstalled.addListener(() => {
  syncActiveTab();
  chrome.alarms.create("bw_usage_flush", { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "bw_usage_flush") {
    await syncActiveTab();
  } else if (alarm.name === "bw_pomodoro_done") {
    const data = await chrome.storage.local.get(POMO_KEY);
    const pomo = data[POMO_KEY];
    if (pomo && pomo.isRunning && pomo.endTimeMs && Date.now() >= pomo.endTimeMs) {
      const nextCompleted =
        pomo.phase === "focus"
          ? (pomo.completedInCycle || 0) + 1
          : pomo.completedInCycle || 0;
      const nextPhase =
        pomo.phase === "focus"
          ? nextCompleted >= (pomo.sessionsBeforeLong || 4)
            ? "longBreak"
            : "shortBreak"
          : "focus";
      const nextMins =
        nextPhase === "focus"
          ? pomo.focusMinutes || 25
          : nextPhase === "shortBreak"
            ? pomo.shortBreakMinutes || 5
            : pomo.longBreakMinutes || 15;

      await chrome.storage.local.set({
        [POMO_KEY]: {
          ...pomo,
          isRunning: false,
          endTimeMs: null,
          phase: nextPhase,
          remainingSec: nextMins * 60,
          completedInCycle:
            nextPhase === "longBreak" ? 0 : nextCompleted
        }
      });

      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "bwallpaper Pomodoro",
        message:
          pomo.phase === "focus"
            ? "Focus session complete. Time for a break."
            : "Break complete. Ready to focus."
      });
    }
  }
});
