"use strict";

const fs = require("node:fs");
const path = require("node:path");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  DatabaseSync = null;
}

function defaultFocus() {
  return {
    running: false,
    mode: "pomo25",
    subject: "DS",
    taskNote: "",
    startedAt: null,
    accumulatedSec: 0,
    durationSec: 25 * 60
  };
}

function emptyStore() {
  return {
    version: 0,
    updatedAt: null,
    done: {},
    notes: {},
    customPlans: {},
    customTasks: [],
    nextTaskId: 1,
    todos: [],
    nextTodoId: 1,
    sessions: [],
    nextSessionId: 1,
    activeFocus: defaultFocus(),
    settings: { email: "", notifyTime: "21:30", notifyEnabled: false }
  };
}

function normalizeSubtasks(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s && typeof s.title === "string" && s.title.trim())
    .slice(0, 30)
    .map((s, idx) => ({
      id: String(s.id || `st_${Date.now()}_${idx}`),
      title: s.title.trim().slice(0, 140),
      done: Boolean(s.done)
    }));
}

function formatState(store) {
  const minutesBySubject = {};
  const minutesByDay = {};
  let totalMinutes = 0;
  for (const s of store.sessions || []) {
    minutesBySubject[s.subject] = (minutesBySubject[s.subject] || 0) + s.durationMin;
    minutesByDay[s.dayIdx] = (minutesByDay[s.dayIdx] || 0) + s.durationMin;
    totalMinutes += s.durationMin;
  }
  return {
    version: store.version || 0,
    updatedAt: store.updatedAt || null,
    done: { ...(store.done || {}) },
    notes: { ...(store.notes || {}) },
    customPlans: { ...(store.customPlans || {}) },
    customTasks: (store.customTasks || []).map((t) => ({ ...t })),
    todos: (store.todos || []).map((td) => ({
      ...td,
      subtasks: Array.isArray(td.subtasks) ? td.subtasks.map((s) => ({ ...s })) : []
    })),
    sessions: (store.sessions || []).slice(0, 120),
    activeFocus: { ...defaultFocus(), ...(store.activeFocus || {}) },
    settings: { email: "", notifyTime: "21:30", notifyEnabled: false, ...(store.settings || {}) },
    focusStats: { totalMinutes, minutesBySubject, minutesByDay }
  };
}

function applyStoreOps(getStore, saveStore, engineName) {
  async function mutate(fn) {
    const store = Object.assign(emptyStore(), await getStore());
    const result = fn(store);
    store.version = (store.version || 0) + 1;
    store.updatedAt = new Date().toISOString();
    await saveStore(store);
    return result;
  }

  return {
    engine: engineName,
    persistent: engineName === "cloud-redis" || engineName === "sqlite",
    async getState() {
      const store = Object.assign(emptyStore(), await getStore());
      return formatState(store);
    },
    async setProgressBatch(keys, isDone) {
      await mutate((store) => {
        for (const k of keys) {
          if (typeof k !== "string" || !k.trim()) continue;
          if (isDone) store.done[k] = true;
          else delete store.done[k];
        }
      });
    },
    async importProgressMap(doneMap) {
      if (!doneMap || typeof doneMap !== "object") return 0;
      return mutate((store) => {
        let count = 0;
        for (const k of Object.keys(doneMap)) {
          if (doneMap[k]) {
            store.done[k] = true;
            count++;
          }
        }
        return count;
      });
    },
    async saveNote(dayIdx, note) {
      return mutate((store) => {
        const trimmed = String(note || "").trim();
        if (!trimmed) delete store.notes[dayIdx];
        else store.notes[dayIdx] = trimmed;
        return trimmed;
      });
    },
    async saveDayPlan(dayIdx, items) {
      return mutate((store) => {
        store.customPlans[dayIdx] = items;
        return items;
      });
    },
    async resetDayPlan(dayIdx) {
      await mutate((store) => {
        delete store.customPlans[dayIdx];
      });
    },
    async addTask(dayIdx, subject, title) {
      const cleanTitle = String(title || "").trim();
      if (!cleanTitle) return null;
      return mutate((store) => {
        const task = {
          id: store.nextTaskId++,
          dayIdx,
          subject,
          title: cleanTitle,
          done: false,
          createdAt: new Date().toISOString()
        };
        store.customTasks.push(task);
        return { ...task };
      });
    },
    async updateTask(id, patch) {
      return mutate((store) => {
        const t = store.customTasks.find((x) => x.id === id);
        if (!t) return null;
        if (typeof patch.done === "boolean") t.done = patch.done;
        if (typeof patch.title === "string" && patch.title.trim()) t.title = patch.title.trim();
        if (typeof patch.subject === "string" && patch.subject.trim()) t.subject = patch.subject.trim();
        return { ...t };
      });
    },
    async deleteTask(id) {
      return mutate((store) => {
        const before = store.customTasks.length;
        store.customTasks = store.customTasks.filter((x) => x.id !== id);
        return store.customTasks.length !== before;
      });
    },
    async addTodo(payload) {
      const cleanTitle = String((payload && payload.title) || "").trim().slice(0, 180);
      if (!cleanTitle) return null;
      return mutate((store) => {
        const now = new Date().toISOString();
        const todo = {
          id: store.nextTodoId++,
          title: cleanTitle,
          notes: String((payload && payload.notes) || "").trim().slice(0, 800),
          subject: String((payload && payload.subject) || "General"),
          priority: ["P1", "P2", "P3"].includes(payload && payload.priority) ? payload.priority : "P2",
          dueDate: String((payload && payload.dueDate) || "").slice(0, 10),
          done: false,
          subtasks: normalizeSubtasks(payload && payload.subtasks),
          position: store.todos.length,
          createdAt: now,
          updatedAt: now
        };
        store.todos.unshift(todo);
        return { ...todo, subtasks: todo.subtasks.map((s) => ({ ...s })) };
      });
    },
    async updateTodo(id, patch) {
      return mutate((store) => {
        const td = store.todos.find((x) => x.id === id);
        if (!td) return null;
        if (typeof patch.title === "string" && patch.title.trim()) td.title = patch.title.trim().slice(0, 180);
        if (typeof patch.notes === "string") td.notes = patch.notes.trim().slice(0, 800);
        if (typeof patch.subject === "string" && patch.subject.trim()) td.subject = patch.subject.trim();
        if (["P1", "P2", "P3"].includes(patch.priority)) td.priority = patch.priority;
        if (typeof patch.dueDate === "string") td.dueDate = patch.dueDate.slice(0, 10);
        if (typeof patch.done === "boolean") td.done = patch.done;
        if (Array.isArray(patch.subtasks)) td.subtasks = normalizeSubtasks(patch.subtasks);
        if (Number.isFinite(Number(patch.position))) td.position = Number(patch.position);
        td.updatedAt = new Date().toISOString();
        return { ...td, subtasks: td.subtasks.map((s) => ({ ...s })) };
      });
    },
    async deleteTodo(id) {
      return mutate((store) => {
        const before = store.todos.length;
        store.todos = store.todos.filter((x) => x.id !== id);
        return store.todos.length !== before;
      });
    },
    async clearCompletedTodos() {
      return mutate((store) => {
        const before = store.todos.length;
        store.todos = store.todos.filter((x) => !x.done);
        return before - store.todos.length;
      });
    },
    async addSession(subject, durationMin, dayIdx = 0, taskNote = "") {
      const mins = Math.max(1, Math.min(360, Math.round(Number(durationMin) || 0)));
      const note = String(taskNote || "").trim().slice(0, 160);
      return mutate((store) => {
        const sess = {
          id: store.nextSessionId++,
          subject,
          durationMin: mins,
          dayIdx: Number(dayIdx) || 0,
          taskNote: note,
          completedAt: new Date().toISOString()
        };
        store.sessions.unshift(sess);
        store.activeFocus = defaultFocus();
        return sess;
      });
    },
    async setActiveFocus(patch) {
      return mutate((store) => {
        if (!patch) {
          store.activeFocus = defaultFocus();
        } else {
          store.activeFocus = {
            ...defaultFocus(),
            ...(store.activeFocus || {}),
            ...patch
          };
        }
        return { ...store.activeFocus };
      });
    },
    async saveSettings(patch) {
      await mutate((store) => {
        if (typeof patch.email === "string") store.settings.email = patch.email.trim();
        if (typeof patch.notifyTime === "string") store.settings.notifyTime = patch.notifyTime.trim();
        if (typeof patch.notifyEnabled === "boolean") store.settings.notifyEnabled = patch.notifyEnabled;
      });
    },
    async restoreSnapshot(snap) {
      if (!snap || typeof snap !== "object") return false;
      return mutate((store) => {
        if (snap.done && typeof snap.done === "object") {
          for (const k of Object.keys(snap.done)) {
            if (snap.done[k]) store.done[k] = true;
          }
        }
        if (snap.notes && typeof snap.notes === "object") {
          for (const k of Object.keys(snap.notes)) {
            if (snap.notes[k]) store.notes[Number(k)] = String(snap.notes[k]);
          }
        }
        if (snap.customPlans && typeof snap.customPlans === "object") {
          for (const k of Object.keys(snap.customPlans)) {
            if (Array.isArray(snap.customPlans[k])) store.customPlans[Number(k)] = snap.customPlans[k];
          }
        }
        if (Array.isArray(snap.customTasks)) {
          for (const t of snap.customTasks) {
            if (t && t.title) {
              store.customTasks.push({
                id: store.nextTaskId++,
                dayIdx: Number(t.dayIdx) || 0,
                subject: String(t.subject || "DS"),
                title: String(t.title),
                done: Boolean(t.done),
                createdAt: t.createdAt || new Date().toISOString()
              });
            }
          }
        }
        if (Array.isArray(snap.todos)) {
          for (const td of snap.todos) {
            if (td && td.title) {
              const now = new Date().toISOString();
              store.todos.push({
                id: store.nextTodoId++,
                title: String(td.title).slice(0, 180),
                notes: String(td.notes || "").slice(0, 800),
                subject: String(td.subject || "General"),
                priority: ["P1", "P2", "P3"].includes(td.priority) ? td.priority : "P2",
                dueDate: String(td.dueDate || "").slice(0, 10),
                done: Boolean(td.done),
                subtasks: normalizeSubtasks(td.subtasks),
                position: Number(td.position) || 0,
                createdAt: td.createdAt || now,
                updatedAt: td.updatedAt || now
              });
            }
          }
        }
        if (Array.isArray(snap.sessions)) {
          for (const s of snap.sessions.slice().reverse()) {
            if (s && s.subject && s.durationMin) {
              store.sessions.unshift({
                id: store.nextSessionId++,
                subject: String(s.subject),
                durationMin: Math.max(1, Number(s.durationMin)),
                dayIdx: Number(s.dayIdx) || 0,
                taskNote: String(s.taskNote || ""),
                completedAt: s.completedAt || new Date().toISOString()
              });
            }
          }
        }
        if (snap.settings && typeof snap.settings === "object") {
          Object.assign(store.settings, snap.settings);
        }
        return true;
      });
    },
    close: () => {}
  };
}

function createRedisDatabase(restUrl, restToken, key = "finals-tracker:v1:state") {
  const baseUrl = String(restUrl).replace(/\/+$/, "");

  async function redisCmd(args) {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${restToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args)
    });
    if (!res.ok) {
      throw new Error(`Redis HTTP ${res.status}`);
    }
    const json = await res.json();
    return json.result;
  }

  async function getStore() {
    const raw = await redisCmd(["GET", key]);
    if (!raw) return emptyStore();
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      return emptyStore();
    }
  }

  async function saveStore(store) {
    await redisCmd(["SET", key, JSON.stringify(store)]);
  }

  return applyStoreOps(getStore, saveStore, "cloud-redis");
}

function createJsonDatabase(jsonPath) {
  let store = emptyStore();
  try {
    if (fs.existsSync(jsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      if (parsed && typeof parsed === "object") store = Object.assign(store, parsed);
    }
  } catch {}

  function getStore() {
    return store;
  }

  function saveStore(next) {
    store = next;
    try {
      fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
      fs.writeFileSync(jsonPath, JSON.stringify(store), "utf8");
    } catch {}
  }

  return applyStoreOps(getStore, saveStore, process.env.VERCEL ? "ephemeral-tmp" : "json");
}

function createDatabase(dbPath) {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || process.env.REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || process.env.REDIS_REST_TOKEN;
  if (redisUrl && redisToken && !dbPath.includes("test")) {
    return createRedisDatabase(redisUrl, redisToken);
  }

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
      CREATE TABLE IF NOT EXISTS active_focus (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS todos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL DEFAULT 'General',
        priority TEXT NOT NULL DEFAULT 'P2',
        due_date TEXT NOT NULL DEFAULT '',
        done INTEGER NOT NULL DEFAULT 0,
        subtasks_json TEXT NOT NULL DEFAULT '[]',
        position INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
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
  const stmtGetFocus = db.prepare(`SELECT state_json FROM active_focus WHERE id = 1`);
  const stmtUpsertFocus = db.prepare(`
    INSERT INTO active_focus (id, state_json) VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json
  `);

  const stmtAllTodos = db.prepare(`SELECT id, title, notes, subject, priority, due_date AS dueDate, done, subtasks_json AS subtasksJson, position, created_at AS createdAt, updated_at AS updatedAt FROM todos ORDER BY id DESC`);
  const stmtGetTodo = db.prepare(`SELECT id, title, notes, subject, priority, due_date AS dueDate, done, subtasks_json AS subtasksJson, position, created_at AS createdAt, updated_at AS updatedAt FROM todos WHERE id = ?`);
  const stmtInsertTodo = db.prepare(`INSERT INTO todos (title, notes, subject, priority, due_date, done, subtasks_json, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`);
  const stmtUpdateTodo = db.prepare(`UPDATE todos SET title = ?, notes = ?, subject = ?, priority = ?, due_date = ?, done = ?, subtasks_json = ?, position = ?, updated_at = ? WHERE id = ?`);
  const stmtDeleteTodo = db.prepare(`DELETE FROM todos WHERE id = ?`);
  const stmtClearTodos = db.prepare(`DELETE FROM todos WHERE done = 1`);

  function mapTodoRow(r) {
    if (!r) return null;
    let subtasks = [];
    try { subtasks = JSON.parse(r.subtasksJson || "[]"); } catch {}
    return {
      id: r.id,
      title: r.title,
      notes: r.notes || "",
      subject: r.subject || "General",
      priority: r.priority || "P2",
      dueDate: r.dueDate || "",
      done: Boolean(r.done),
      subtasks: normalizeSubtasks(subtasks),
      position: r.position || 0,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt
    };
  }

  let localVersion = 1;
  let localUpdatedAt = new Date().toISOString();
  function touch() {
    localVersion++;
    localUpdatedAt = new Date().toISOString();
  }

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

    let activeFocus = defaultFocus();
    const fRow = stmtGetFocus.get();
    if (fRow && fRow.state_json) {
      try { activeFocus = { ...activeFocus, ...JSON.parse(fRow.state_json) }; } catch {}
    }

    const todos = stmtAllTodos.all().map(mapTodoRow);

    return {
      version: localVersion,
      updatedAt: localUpdatedAt,
      done, notes, customPlans, customTasks, todos, sessions, activeFocus, settings,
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
      touch();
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
      touch();
      return count;
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }

  function saveNote(dayIdx, note) {
    const trimmed = String(note || "").trim();
    if (!trimmed) { stmtDeleteNote.run(dayIdx); touch(); return ""; }
    stmtUpsertNote.run(dayIdx, trimmed, new Date().toISOString());
    touch();
    return trimmed;
  }

  function saveDayPlan(dayIdx, items) {
    stmtUpsertPlan.run(dayIdx, JSON.stringify(items), new Date().toISOString());
    touch();
    return items;
  }

  function resetDayPlan(dayIdx) { stmtDeletePlan.run(dayIdx); touch(); }

  function addTask(dayIdx, subject, title) {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return null;
    const info = stmtInsertTask.run(dayIdx, subject, cleanTitle, new Date().toISOString());
    const row = stmtGetTask.get(info.lastInsertRowid);
    touch();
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
    touch();
    return updated ? { ...updated, done: Boolean(updated.done) } : null;
  }

  function deleteTask(id) {
    const ok = stmtDeleteTask.run(id).changes > 0;
    if (ok) touch();
    return ok;
  }

  function addTodo(payload) {
    const cleanTitle = String((payload && payload.title) || "").trim().slice(0, 180);
    if (!cleanTitle) return null;
    const now = new Date().toISOString();
    const notes = String((payload && payload.notes) || "").trim().slice(0, 800);
    const subject = String((payload && payload.subject) || "General");
    const priority = ["P1", "P2", "P3"].includes(payload && payload.priority) ? payload.priority : "P2";
    const dueDate = String((payload && payload.dueDate) || "").slice(0, 10);
    const subtasks = normalizeSubtasks(payload && payload.subtasks);
    const pos = stmtAllTodos.all().length;
    const info = stmtInsertTodo.run(cleanTitle, notes, subject, priority, dueDate, JSON.stringify(subtasks), pos, now, now);
    touch();
    return mapTodoRow(stmtGetTodo.get(info.lastInsertRowid));
  }

  function updateTodo(id, patch) {
    const cur = mapTodoRow(stmtGetTodo.get(id));
    if (!cur) return null;
    const title = typeof patch.title === "string" && patch.title.trim() ? patch.title.trim().slice(0, 180) : cur.title;
    const notes = typeof patch.notes === "string" ? patch.notes.trim().slice(0, 800) : cur.notes;
    const subject = typeof patch.subject === "string" && patch.subject.trim() ? patch.subject.trim() : cur.subject;
    const priority = ["P1", "P2", "P3"].includes(patch.priority) ? patch.priority : cur.priority;
    const dueDate = typeof patch.dueDate === "string" ? patch.dueDate.slice(0, 10) : cur.dueDate;
    const done = typeof patch.done === "boolean" ? (patch.done ? 1 : 0) : (cur.done ? 1 : 0);
    const subtasks = Array.isArray(patch.subtasks) ? normalizeSubtasks(patch.subtasks) : cur.subtasks;
    const position = Number.isFinite(Number(patch.position)) ? Number(patch.position) : cur.position;
    const now = new Date().toISOString();
    stmtUpdateTodo.run(title, notes, subject, priority, dueDate, done, JSON.stringify(subtasks), position, now, id);
    touch();
    return mapTodoRow(stmtGetTodo.get(id));
  }

  function deleteTodo(id) {
    const ok = stmtDeleteTodo.run(id).changes > 0;
    if (ok) touch();
    return ok;
  }

  function clearCompletedTodos() {
    const changes = stmtClearTodos.run().changes;
    if (changes > 0) touch();
    return changes;
  }

  function addSession(subject, durationMin, dayIdx = 0, taskNote = "") {
    const mins = Math.max(1, Math.min(360, Math.round(Number(durationMin) || 0)));
    const note = String(taskNote || "").trim().slice(0, 160);
    const info = stmtInsertSession.run(subject, mins, Number(dayIdx) || 0, note, new Date().toISOString());
    stmtUpsertFocus.run(JSON.stringify(defaultFocus()));
    touch();
    return { id: info.lastInsertRowid, subject, durationMin: mins, dayIdx: Number(dayIdx) || 0, taskNote: note };
  }

  function setActiveFocus(patch) {
    let cur = defaultFocus();
    const row = stmtGetFocus.get();
    if (row && row.state_json) {
      try { cur = { ...cur, ...JSON.parse(row.state_json) }; } catch {}
    }
    const next = patch ? { ...cur, ...patch } : defaultFocus();
    stmtUpsertFocus.run(JSON.stringify(next));
    touch();
    return next;
  }

  function saveSettings(patch) {
    if (typeof patch.email === "string") stmtUpsertSetting.run("email", patch.email.trim());
    if (typeof patch.notifyTime === "string") stmtUpsertSetting.run("notifyTime", patch.notifyTime.trim());
    if (typeof patch.notifyEnabled === "boolean") stmtUpsertSetting.run("notifyEnabled", String(patch.notifyEnabled));
    touch();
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
      if (Array.isArray(snap.todos)) {
        for (const td of snap.todos) {
          if (td && td.title) {
            const created = addTodo(td);
            if (created && td.done) updateTodo(created.id, { done: true });
          }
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
      touch();
      return true;
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }

  return {
    engine: process.env.VERCEL ? "ephemeral-tmp" : "sqlite",
    persistent: !process.env.VERCEL,
    getState, setProgressBatch, importProgressMap, saveNote, saveDayPlan, resetDayPlan,
    addTask, updateTask, deleteTask, addTodo, updateTodo, deleteTodo, clearCompletedTodos,
    addSession, setActiveFocus, saveSettings, restoreSnapshot,
    close: () => db.close()
  };
}

module.exports = { createDatabase, createJsonDatabase, createRedisDatabase };
