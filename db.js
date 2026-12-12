"use strict";

const fs = require("node:fs");
const path = require("node:path");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  DatabaseSync = null;
}

function createJsonDatabase(jsonPath) {
  let store = {
    done: {},
    notes: {},
    customPlans: {},
    customTasks: [],
    nextTaskId: 1,
    sessions: [],
    nextSessionId: 1,
    settings: { email: "", notifyTime: "21:30", notifyEnabled: false }
  };

  try {
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      if (parsed && typeof parsed === "object") {
        store = Object.assign(store, parsed);
      }
    }
  } catch {}

  function persist() {
    try {
      fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
      fs.writeFileSync(jsonPath, JSON.stringify(store), "utf8");
    } catch {}
  }

  function getState() {
    const minutesBySubject = {};
    const minutesByDay = {};
    let totalMinutes = 0;
    for (const s of store.sessions) {
      minutesBySubject[s.subject] = (minutesBySubject[s.subject] || 0) + s.durationMin;
      minutesByDay[s.dayIdx] = (minutesByDay[s.dayIdx] || 0) + s.durationMin;
      totalMinutes += s.durationMin;
    }
    return {
      done: { ...store.done },
      notes: { ...store.notes },
      customPlans: { ...store.customPlans },
      customTasks: store.customTasks.map((t) => ({ ...t })),
      sessions: store.sessions.slice(0, 120),
      settings: { ...store.settings },
      focusStats: { totalMinutes, minutesBySubject, minutesByDay }
    };
  }

  function setProgressBatch(keys, isDone) {
    for (const k of keys) {
      if (typeof k !== "string" || !k.trim()) continue;
      if (isDone) store.done[k] = true;
      else delete store.done[k];
    }
    persist();
  }

  function importProgressMap(doneMap) {
    if (!doneMap || typeof doneMap !== "object") return 0;
    let count = 0;
    for (const k of Object.keys(doneMap)) {
      if (doneMap[k]) {
        store.done[k] = true;
        count++;
      }
    }
    persist();
    return count;
  }

  function saveNote(dayIdx, note) {
    const trimmed = String(note || "").trim();
    if (!trimmed) delete store.notes[dayIdx];
    else store.notes[dayIdx] = trimmed;
    persist();
    return trimmed;
  }

  function saveDayPlan(dayIdx, items) {
    store.customPlans[dayIdx] = items;
    persist();
    return items;
  }

  function resetDayPlan(dayIdx) {
    delete store.customPlans[dayIdx];
    persist();
  }

  function addTask(dayIdx, subject, title) {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return null;
    const task = {
      id: store.nextTaskId++,
      dayIdx,
      subject,
      title: cleanTitle,
      done: false,
      createdAt: new Date().toISOString()
    };
    store.customTasks.push(task);
    persist();
    return { ...task };
  }

  function updateTask(id, patch) {
    const t = store.customTasks.find((x) => x.id === id);
    if (!t) return null;
    if (typeof patch.done === "boolean") t.done = patch.done;
    if (typeof patch.title === "string" && patch.title.trim()) t.title = patch.title.trim();
    if (typeof patch.subject === "string" && patch.subject.trim()) t.subject = patch.subject.trim();
    persist();
    return { ...t };
  }

  function deleteTask(id) {
    const before = store.customTasks.length;
    store.customTasks = store.customTasks.filter((x) => x.id !== id);
    if (store.customTasks.length !== before) {
      persist();
      return true;
    }
    return false;
  }

  function addSession(subject, durationMin, dayIdx = 0, taskNote = "") {
    const mins = Math.max(1, Math.min(360, Math.round(Number(durationMin) || 0)));
    const note = String(taskNote || "").trim().slice(0, 160);
    const sess = {
      id: store.nextSessionId++,
      subject,
      durationMin: mins,
      dayIdx: Number(dayIdx) || 0,
      taskNote: note,
      completedAt: new Date().toISOString()
    };
    store.sessions.unshift(sess);
    persist();
    return sess;
  }

  function saveSettings(patch) {
    if (typeof patch.email === "string") store.settings.email = patch.email.trim();
    if (typeof patch.notifyTime === "string") store.settings.notifyTime = patch.notifyTime.trim();
    if (typeof patch.notifyEnabled === "boolean") store.settings.notifyEnabled = patch.notifyEnabled;
    persist();
  }

  function restoreSnapshot(snap) {
    if (!snap || typeof snap !== "object") return false;
    if (snap.done && typeof snap.done === "object") importProgressMap(snap.done);
    if (snap.notes && typeof snap.notes === "object") {
      for (const k of Object.keys(snap.notes)) saveNote(Number(k), snap.notes[k]);
    }
    if (snap.customPlans && typeof snap.customPlans === "object") {
      for (const k of Object.keys(snap.customPlans)) {
        if (Array.isArray(snap.customPlans[k])) saveDayPlan(Number(k), snap.customPlans[k]);
      }
    }
    if (Array.isArray(snap.customTasks)) {
      for (const t of snap.customTasks) {
        if (t && t.title) {
          const created = addTask(Number(t.dayIdx) || 0, String(t.subject || "DS"), String(t.title));
          if (created && t.done) updateTask(created.id, { done: true });
        }
      }
    }
    if (Array.isArray(snap.sessions)) {
      for (const s of snap.sessions.slice().reverse()) {
        if (s && s.subject && s.durationMin) {
          addSession(String(s.subject), Number(s.durationMin), Number(s.dayIdx) || 0, String(s.taskNote || ""));
        }
      }
    }
    if (snap.settings && typeof snap.settings === "object") saveSettings(snap.settings);
    return true;
  }

  return {
    engine: "json",
    getState,
    setProgressBatch,
    importProgressMap,
    saveNote,
    saveDayPlan,
    resetDayPlan,
    addTask,
    updateTask,
    deleteTask,
    addSession,
    saveSettings,
    restoreSnapshot,
    close: () => {}
  };
}

function createDatabase(dbPath) {
  if (!DatabaseSync) {
    return createJsonDatabase(dbPath.replace(/\.db$/i, ".json"));
  }

  let db;
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS progress (
        topic_key TEXT PRIMARY KEY,
        done INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS day_notes (
        day_idx INTEGER PRIMARY KEY,
        note TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS day_plans (
        day_idx INTEGER PRIMARY KEY,
        items_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS custom_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day_idx INTEGER NOT NULL,
        subject TEXT NOT NULL,
        title TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS study_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject TEXT NOT NULL,
        duration_min INTEGER NOT NULL,
        day_idx INTEGER NOT NULL DEFAULT 0,
        task_note TEXT NOT NULL DEFAULT '',
        completed_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  } catch {
    return createJsonDatabase(dbPath.replace(/\.db$/i, ".json"));
  }

  try { db.exec("ALTER TABLE study_sessions ADD COLUMN day_idx INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE study_sessions ADD COLUMN task_note TEXT NOT NULL DEFAULT ''"); } catch {}

  const stmtUpsertProgress = db.prepare(`
    INSERT INTO progress (topic_key, done, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(topic_key) DO UPDATE SET done = excluded.done, updated_at = excluded.updated_at
  `);
  const stmtDeleteProgress = db.prepare(`DELETE FROM progress WHERE topic_key = ?`);
  const stmtAllProgress = db.prepare(`SELECT topic_key, done FROM progress WHERE done = 1`);

  const stmtAllNotes = db.prepare(`SELECT day_idx, note FROM day_notes`);
  const stmtUpsertNote = db.prepare(`
    INSERT INTO day_notes (day_idx, note, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(day_idx) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at
  `);
  const stmtDeleteNote = db.prepare(`DELETE FROM day_notes WHERE day_idx = ?`);

  const stmtAllPlans = db.prepare(`SELECT day_idx, items_json FROM day_plans`);
  const stmtUpsertPlan = db.prepare(`
    INSERT INTO day_plans (day_idx, items_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(day_idx) DO UPDATE SET items_json = excluded.items_json, updated_at = excluded.updated_at
  `);
  const stmtDeletePlan = db.prepare(`DELETE FROM day_plans WHERE day_idx = ?`);

  const stmtAllTasks = db.prepare(`SELECT id, day_idx AS dayIdx, subject, title, done, created_at AS createdAt FROM custom_tasks ORDER BY id ASC`);
  const stmtInsertTask = db.prepare(`INSERT INTO custom_tasks (day_idx, subject, title, done, created_at) VALUES (?, ?, ?, 0, ?)`);
  const stmtGetTask = db.prepare(`SELECT id, day_idx AS dayIdx, subject, title, done, created_at AS createdAt FROM custom_tasks WHERE id = ?`);
  const stmtUpdateTask = db.prepare(`UPDATE custom_tasks SET done = COALESCE(?, done), title = COALESCE(?, title), subject = COALESCE(?, subject) WHERE id = ?`);
  const stmtDeleteTask = db.prepare(`DELETE FROM custom_tasks WHERE id = ?`);

  const stmtAllSessions = db.prepare(`SELECT id, subject, duration_min AS durationMin, day_idx AS dayIdx, task_note AS taskNote, completed_at AS completedAt FROM study_sessions ORDER BY id DESC LIMIT 120`);
  const stmtSessionTotals = db.prepare(`SELECT subject, SUM(duration_min) AS minutes, COUNT(*) AS count FROM study_sessions GROUP BY subject`);
  const stmtSessionDayTotals = db.prepare(`SELECT day_idx AS dayIdx, SUM(duration_min) AS minutes FROM study_sessions GROUP BY day_idx`);
  const stmtInsertSession = db.prepare(`INSERT INTO study_sessions (subject, duration_min, day_idx, task_note, completed_at) VALUES (?, ?, ?, ?, ?)`);

  const stmtAllSettings = db.prepare(`SELECT key, value FROM user_settings`);
  const stmtUpsertSetting = db.prepare(`
    INSERT INTO user_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  function getState() {
    const done = {};
    for (const row of stmtAllProgress.all()) done[row.topic_key] = true;

    const notes = {};
    for (const row of stmtAllNotes.all()) { if (row.note) notes[row.day_idx] = row.note; }

    const customPlans = {};
    for (const row of stmtAllPlans.all()) {
      try { customPlans[row.day_idx] = JSON.parse(row.items_json); } catch {}
    }

    const customTasks = stmtAllTasks.all().map((t) => ({
      id: t.id, dayIdx: t.dayIdx, subject: t.subject, title: t.title, done: Boolean(t.done), createdAt: t.createdAt
    }));

    const sessions = stmtAllSessions.all();
    const minutesBySubject = {};
    let totalMinutes = 0;
    for (const row of stmtSessionTotals.all()) {
      minutesBySubject[row.subject] = row.minutes;
      totalMinutes += row.minutes;
    }
    const minutesByDay = {};
    for (const row of stmtSessionDayTotals.all()) minutesByDay[row.dayIdx] = row.minutes;

    const settings = { email: "", notifyTime: "21:30", notifyEnabled: false };
    for (const row of stmtAllSettings.all()) {
      if (row.key === "notifyEnabled") settings.notifyEnabled = row.value === "true";
      else settings[row.key] = row.value;
    }

    return {
      done, notes, customPlans, customTasks, sessions, settings,
      focusStats: { totalMinutes, minutesBySubject, minutesByDay }
    };
  }

  function setProgressBatch(keys, isDone) {
    const now = new Date().toISOString();
    db.exec("BEGIN");
    try {
      for (const k of keys) {
        if (typeof k !== "string" || !k.trim()) continue;
        if (isDone) stmtUpsertProgress.run(k, 1, now);
        else stmtDeleteProgress.run(k);
      }
      db.exec("COMMIT");
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }

  function importProgressMap(doneMap) {
    if (!doneMap || typeof doneMap !== "object") return 0;
    const keys = Object.keys(doneMap).filter((k) => Boolean(doneMap[k]));
    if (!keys.length) return 0;
    const now = new Date().toISOString();
    db.exec("BEGIN");
    try {
      let count = 0;
      for (const k of keys) { stmtUpsertProgress.run(k, 1, now); count++; }
      db.exec("COMMIT");
      return count;
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }

  function saveNote(dayIdx, note) {
    const trimmed = String(note || "").trim();
    if (!trimmed) { stmtDeleteNote.run(dayIdx); return ""; }
    stmtUpsertNote.run(dayIdx, trimmed, new Date().toISOString());
    return trimmed;
  }

  function saveDayPlan(dayIdx, items) {
    stmtUpsertPlan.run(dayIdx, JSON.stringify(items), new Date().toISOString());
    return items;
  }

  function resetDayPlan(dayIdx) { stmtDeletePlan.run(dayIdx); }

  function addTask(dayIdx, subject, title) {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return null;
    const info = stmtInsertTask.run(dayIdx, subject, cleanTitle, new Date().toISOString());
    const row = stmtGetTask.get(info.lastInsertRowid);
    return row ? { ...row, done: Boolean(row.done) } : null;
  }

  function updateTask(id, patch) {
    const existing = stmtGetTask.get(id);
    if (!existing) return null;
    const doneVal = typeof patch.done === "boolean" ? (patch.done ? 1 : 0) : null;
    const titleVal = typeof patch.title === "string" && patch.title.trim() ? patch.title.trim() : null;
    const subjVal = typeof patch.subject === "string" && patch.subject.trim() ? patch.subject.trim() : null;
    stmtUpdateTask.run(doneVal, titleVal, subjVal, id);
    const updated = stmtGetTask.get(id);
    return updated ? { ...updated, done: Boolean(updated.done) } : null;
  }

  function deleteTask(id) { return stmtDeleteTask.run(id).changes > 0; }

  function addSession(subject, durationMin, dayIdx = 0, taskNote = "") {
    const mins = Math.max(1, Math.min(360, Math.round(Number(durationMin) || 0)));
    const note = String(taskNote || "").trim().slice(0, 160);
    const info = stmtInsertSession.run(subject, mins, Number(dayIdx) || 0, note, new Date().toISOString());
    return { id: info.lastInsertRowid, subject, durationMin: mins, dayIdx: Number(dayIdx) || 0, taskNote: note };
  }

  function saveSettings(patch) {
    if (typeof patch.email === "string") stmtUpsertSetting.run("email", patch.email.trim());
    if (typeof patch.notifyTime === "string") stmtUpsertSetting.run("notifyTime", patch.notifyTime.trim());
    if (typeof patch.notifyEnabled === "boolean") stmtUpsertSetting.run("notifyEnabled", String(patch.notifyEnabled));
  }

  function restoreSnapshot(snap) {
    if (!snap || typeof snap !== "object") return false;
    db.exec("BEGIN");
    try {
      const now = new Date().toISOString();
      if (snap.done && typeof snap.done === "object") {
        for (const k of Object.keys(snap.done)) { if (snap.done[k]) stmtUpsertProgress.run(k, 1, now); }
      }
      if (snap.notes && typeof snap.notes === "object") {
        for (const idx of Object.keys(snap.notes)) { if (snap.notes[idx]) stmtUpsertNote.run(Number(idx), String(snap.notes[idx]), now); }
      }
      if (snap.customPlans && typeof snap.customPlans === "object") {
        for (const idx of Object.keys(snap.customPlans)) {
          if (Array.isArray(snap.customPlans[idx])) stmtUpsertPlan.run(Number(idx), JSON.stringify(snap.customPlans[idx]), now);
        }
      }
      if (Array.isArray(snap.customTasks)) {
        for (const t of snap.customTasks) {
          if (t && t.title) {
            const info = stmtInsertTask.run(Number(t.dayIdx) || 0, String(t.subject || "DS"), String(t.title), t.createdAt || now);
            if (t.done) stmtUpdateTask.run(1, null, null, info.lastInsertRowid);
          }
        }
      }
      if (Array.isArray(snap.sessions)) {
        for (const s of snap.sessions.slice().reverse()) {
          if (s && s.subject && s.durationMin) {
            stmtInsertSession.run(String(s.subject), Math.max(1, Number(s.durationMin)), Number(s.dayIdx) || 0, String(s.taskNote || ""), s.completedAt || now);
          }
        }
      }
      if (snap.settings && typeof snap.settings === "object") saveSettings(snap.settings);
      db.exec("COMMIT");
      return true;
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }

  return {
    engine: "sqlite",
    getState, setProgressBatch, importProgressMap, saveNote, saveDayPlan, resetDayPlan,
    addTask, updateTask, deleteTask, addSession, saveSettings, restoreSnapshot,
    close: () => db.close()
  };
}

module.exports = { createDatabase, createJsonDatabase };
