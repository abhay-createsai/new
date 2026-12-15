(function () {
  "use strict";

  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var FULLMON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var LS_LEGACY = "finals-tracker-done";
  var LS_BACKUP = "finals-tracker-v2-backup";
  var LS_SYLLABUS = "finals-tracker-syllabus-cache";
  var LS_TOKEN = "finals-tracker-session-token";

  var syllabus = null;
  var START = new Date(2026, 11, 12);
  var NDAYS = 22;
  var SUBJ = {};
  var ORDER = [];
  var PLAN = [];

  var dbState = {
    done: {},
    notes: {},
    customPlans: {},
    customTasks: [],
    todos: [],
    sessions: [],
    activeFocus: null,
    settings: { email: "", notifyTime: "21:30", notifyEnabled: false },
    focusStats: { totalMinutes: 0, minutesBySubject: {}, minutesByDay: {} }
  };

  var ui = {
    day: 0,
    calFilter: "ALL",
    todayFilter: "all", // all | left | done
    todoFilter: "active", // active | all | p1 | soon | done
    todoSubject: "ALL",
    todoSort: "priority", // priority | due | newest
    todoSearch: "",
    expandedTodoId: null,
    editingTodoId: null,
    composerNotesOpen: false,
    editingPlan: false,
    online: true,
    persistent: false,
    dbEngine: "unknown",
    mutating: false
  };

  /* ---------- Helpers ---------- */
  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }
  function dayDate(i) { return new Date(START.getFullYear(), START.getMonth(), START.getDate() + i); }
  function fmt(d) { return d.getDate() + " " + MON[d.getMonth()]; }
  function examDate(s) { var e = SUBJ[s].exam; return new Date(e[0], e[1], e[2]); }
  function examStartTime(s) { var e = SUBJ[s].exam; return new Date(e[0], e[1], e[2], 9, 30, 0); }
  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function daysBetween(a, b) { return Math.round((midnight(b) - midnight(a)) / 864e5); }
  function unitOf(s, n) {
    var us = SUBJ[s].units;
    for (var i = 0; i < us.length; i++) { if (us[i].n === n) return us[i]; }
    return null;
  }
  function tk(s, n, i) { return s + "." + n + "." + i; }
  function itemKey(i, it) { return "d" + i + "." + it.s + "." + it.k; }
  function dayPlan(i) {
    return (dbState.customPlans && Array.isArray(dbState.customPlans[i])) ? dbState.customPlans[i] : (PLAN[i] || []);
  }
  function getItemShortLabel(it) {
    if (it.k === "unit") {
      var u = unitOf(it.s, it.u);
      var sh = u && u.short ? u.short : (u ? u.title : "");
      return it.s + " U" + it.u + (sh ? " · " + sh : "");
    }
    return it.k === "pyq" ? it.s + " · PYQs" : it.s + " · Full Rev";
  }
  function examOn(i) {
    var d = dayDate(i);
    for (var j = 0; j < ORDER.length; j++) {
      if (daysBetween(d, examDate(ORDER[j])) === 0) return ORDER[j];
    }
    return null;
  }
  function todayIdx() {
    var n = daysBetween(START, new Date());
    return Math.max(0, Math.min(NDAYS - 1, n));
  }
  function planIdxForDate(y, m, d) {
    var idx = daysBetween(START, new Date(y, m, d));
    return idx >= 0 && idx < NDAYS ? idx : -1;
  }
  function isDone(k) { return !!dbState.done[k]; }
  function fmtMins(m) {
    m = Number(m) || 0;
    if (m < 60) return m + "m";
    var h = Math.floor(m / 60), rem = m % 60;
    return rem ? h + "h " + rem + "m" : h + "h";
  }

  function showToast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function setSyncPill(ok, engine, persistent) {
    ui.online = ok;
    if (engine) ui.dbEngine = engine;
    if (typeof persistent === "boolean") ui.persistent = persistent;
    var el = document.getElementById("sync-status");
    if (!el) return;
    var warn = !ok || !ui.persistent;
    el.classList.toggle("offline", warn);
    var label = !ok
      ? "Offline"
      : (ui.dbEngine === "cloud-redis"
        ? "Cloud Synced"
        : (ui.persistent ? "SQLite Synced" : "Setup Cloud Sync"));
    el.title = ui.persistent
      ? "Synced across devices"
      : "Connect Upstash Redis in Vercel Storage for cross-device sync";
    el.innerHTML = '<span class="sync-dot"></span><span>' + label + "</span>";
  }

  /* ---------- API Calls ---------- */
  function getToken() {
    try { return localStorage.getItem(LS_TOKEN) || ""; } catch (e) { return ""; }
  }
  function setToken(tok) {
    try {
      if (tok) localStorage.setItem(LS_TOKEN, tok);
      else localStorage.removeItem(LS_TOKEN);
    } catch (e) {}
  }

  async function api(url, opts) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var tid = ctrl ? setTimeout(function () { ctrl.abort(); }, 5000) : 0;
    var hdrs = { "Content-Type": "application/json" };
    var tok = getToken();
    if (tok) hdrs.Authorization = "Bearer " + tok;
    try {
      var res = await fetch(url, Object.assign({
        headers: hdrs,
        credentials: "same-origin",
        signal: ctrl ? ctrl.signal : undefined
      }, opts || {}));
      if (res.status === 401 && url !== "/api/auth/login") {
        setToken("");
        showLockGate();
        throw new Error("Unauthorized");
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  function applyState(nextState) {
    if (!nextState) return;
    dbState = nextState;
    try {
      localStorage.setItem(LS_LEGACY, JSON.stringify(dbState.done || {}));
      localStorage.setItem(LS_BACKUP, JSON.stringify(dbState));
    } catch (e) {}
  }

  function isStateEmpty(s) {
    if (!s) return true;
    return Object.keys(s.done || {}).length === 0 &&
      Object.keys(s.notes || {}).length === 0 &&
      Object.keys(s.customPlans || {}).length === 0 &&
      (s.customTasks || []).length === 0 &&
      (s.sessions || []).length === 0;
  }

  async function toggleProgress(keys, done) {
    ui.mutating = true;
    keys.forEach(function (k) {
      if (done) dbState.done[k] = true;
      else delete dbState.done[k];
    });
    render();
    try {
      var data = await api("/api/progress", { method: "POST", body: JSON.stringify({ keys: keys, done: done }) });
      applyState(data.state);
      setSyncPill(true);
    } catch (e) {
      setSyncPill(false);
    } finally {
      ui.mutating = false;
    }
  }

  async function saveDayPlan(dayIdx, items) {
    try {
      var data = await api("/api/plan/" + dayIdx, { method: "PUT", body: JSON.stringify({ items: items }) });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Day plan updated");
    } catch (e) {
      setSyncPill(false);
      showToast("Failed to update plan");
    }
  }

  async function resetDayPlan(dayIdx) {
    try {
      var data = await api("/api/plan/" + dayIdx, { method: "DELETE" });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Restored default plan");
    } catch (e) {
      setSyncPill(false);
    }
  }

  async function saveDayNote(dayIdx, note) {
    dbState.notes[dayIdx] = note;
    try {
      var data = await api("/api/notes/" + dayIdx, { method: "PUT", body: JSON.stringify({ note: note }) });
      applyState(data.state);
      setSyncPill(true);
      showToast("Day note saved");
    } catch (e) {
      setSyncPill(false);
      showToast("Failed to save note");
    }
  }

  async function addCustomTask(dayIdx, subject, title) {
    try {
      var data = await api("/api/tasks", { method: "POST", body: JSON.stringify({ dayIdx: dayIdx, subject: subject, title: title }) });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Goal added");
    } catch (e) {
      setSyncPill(false);
    }
  }

  async function updateCustomTask(id, patch) {
    try {
      var data = await api("/api/tasks/" + id, { method: "PATCH", body: JSON.stringify(patch) });
      applyState(data.state);
      setSyncPill(true);
      render();
    } catch (e) {
      setSyncPill(false);
    }
  }

  async function deleteCustomTask(id) {
    try {
      var data = await api("/api/tasks/" + id, { method: "DELETE" });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Goal removed");
    } catch (e) {
      setSyncPill(false);
    }
  }

  async function createTodo(payload) {
    ui.mutating = true;
    try {
      var data = await api("/api/todos", { method: "POST", body: JSON.stringify(payload) });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Task added to To-Do list");
    } catch (e) {
      setSyncPill(false);
      showToast("Could not add task");
    } finally {
      ui.mutating = false;
    }
  }

  async function patchTodo(id, patch) {
    ui.mutating = true;
    try {
      var data = await api("/api/todos/" + id, { method: "PATCH", body: JSON.stringify(patch) });
      applyState(data.state);
      setSyncPill(true);
      render();
    } catch (e) {
      setSyncPill(false);
    } finally {
      ui.mutating = false;
    }
  }

  async function removeTodo(id) {
    ui.mutating = true;
    try {
      var data = await api("/api/todos/" + id, { method: "DELETE" });
      if (ui.expandedTodoId === id) ui.expandedTodoId = null;
      if (ui.editingTodoId === id) ui.editingTodoId = null;
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Task deleted");
    } catch (e) {
      setSyncPill(false);
    } finally {
      ui.mutating = false;
    }
  }

  async function clearCompletedTodos() {
    ui.mutating = true;
    try {
      var data = await api("/api/todos/clear-completed", { method: "POST", body: "{}" });
      applyState(data.state);
      setSyncPill(true);
      render();
      showToast("Cleared completed tasks");
    } catch (e) {
      setSyncPill(false);
    } finally {
      ui.mutating = false;
    }
  }

  async function logFocusSession(subject, durationMin, dayIdx, taskNote) {
    try {
      var data = await api("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ subject: subject, durationMin: durationMin, dayIdx: dayIdx, taskNote: taskNote })
      });
      applyState(data.state);
      setSyncPill(true);
      render();
      renderFocusHistory();
      showToast("Logged " + durationMin + "m focus on " + subject);
    } catch (e) {
      setSyncPill(false);
    }
  }

  async function saveSettings(patch) {
    try {
      var data = await api("/api/settings", { method: "PUT", body: JSON.stringify(patch) });
      applyState(data.state);
      setSyncPill(true);
    } catch (e) {
      setSyncPill(false);
    }
  }

  /* ---------- Progress Maths ---------- */
  function unitCount(s, u) {
    var d = 0;
    for (var i = 0; i < u.topics.length; i++) { if (isDone(tk(s, u.n, i))) d++; }
    return [d, u.topics.length];
  }
  function subjCount(s) {
    var d = 0, t = 0;
    SUBJ[s].units.forEach(function (u) {
      var c = unitCount(s, u);
      d += c[0]; t += c[1];
    });
    return [d, t];
  }
  function overall() {
    var d = 0, t = 0;
    ORDER.forEach(function (s) {
      var c = subjCount(s);
      d += c[0]; t += c[1];
    });
    return [d, t];
  }
  function tasksForDay(dayIdx) {
    return (dbState.customTasks || []).filter(function (t) { return t.dayIdx === dayIdx; });
  }
  function dayCount(i) {
    var d = 0, t = 0;
    dayPlan(i).forEach(function (it) {
      if (it.k === "unit") {
        var c = unitCount(it.s, unitOf(it.s, it.u));
        d += c[0]; t += c[1];
      } else {
        t += 1;
        if (isDone(itemKey(i, it))) d += 1;
      }
    });
    tasksForDay(i).forEach(function (ct) {
      t += 1;
      if (ct.done) d += 1;
    });
    return [d, t];
  }
  function pct(c) { return c[1] ? Math.round(100 * c[0] / c[1]) : 0; }

  /* ---------- Countdown ---------- */
  function getNextExamSubject() {
    var now = new Date();
    var list = ORDER.slice().sort(function (a, b) { return examStartTime(a) - examStartTime(b); });
    for (var j = 0; j < list.length; j++) {
      var end = new Date(examStartTime(list[j]).getTime() + 3 * 3600 * 1000);
      if (now < end) return list[j];
    }
    return null;
  }
  function updateLiveCountdown() {
    var inlineEl = document.getElementById("live-cd-inline");
    var el = document.getElementById("live-cd");
    var targetNode = el || inlineEl;
    if (!targetNode) return;
    var s = targetNode.getAttribute("data-subj");
    if (!s || !SUBJ[s]) return;
    var target = examStartTime(s).getTime();
    var now = Date.now();
    if (now >= target) {
      if (el) el.innerHTML = '<div class="cd-box accent"><strong>LIVE</strong><span>In Hall</span></div>';
      if (inlineEl) inlineEl.textContent = "LIVE IN HALL";
      return;
    }
    var sec = Math.floor((target - now) / 1000);
    var d = Math.floor(sec / 86400); sec %= 86400;
    var h = Math.floor(sec / 3600); sec %= 3600;
    var m = Math.floor(sec / 60); sec %= 60;
    if (el) {
      el.innerHTML =
        '<div class="cd-box accent"><strong>' + pad2(d) + '</strong><span>Days</span></div>' +
        '<div class="cd-box"><strong>' + pad2(h) + '</strong><span>Hrs</span></div>' +
        '<div class="cd-box"><strong>' + pad2(m) + '</strong><span>Min</span></div>' +
        '<div class="cd-box"><strong>' + pad2(sec) + '</strong><span>Sec</span></div>';
    }
    if (inlineEl) {
      inlineEl.textContent = pad2(d) + "d " + pad2(h) + "h " + pad2(m) + "m " + pad2(sec) + "s";
    }
  }

  /* ---------- Header Render ---------- */
  function renderTop() {
    var o = overall();
    var nextSubj = getNextExamSubject();
    var now = new Date();
    var sorted = ORDER.slice().sort(function (a, b) { return examDate(a) - examDate(b); });
    var focusMins = (dbState.focusStats && dbState.focusStats.totalMinutes) || 0;
    var dayFocusMins = (dbState.focusStats && dbState.focusStats.minutesByDay && dbState.focusStats.minutesByDay[ui.day]) || 0;
    var dc = dayCount(ui.day);

    if (route() === "calendar") {
      var nextTxt = nextSubj
        ? '<span class="tag s-' + nextSubj + '">' + nextSubj + '</span><span>Next: <b>' + esc(SUBJ[nextSubj].name) + '</b> (' + fmt(examDate(nextSubj)) + ')</span><span class="cal-compact-cd" id="live-cd-inline" data-subj="' + nextSubj + '"></span>'
        : '<span>All six papers finished</span>';
      document.getElementById("top").innerHTML =
        '<div class="cal-compact-bar">' +
          '<div class="cal-compact-left">' + nextTxt + '</div>' +
          '<div class="readiness-stats">' +
            '<span>Readiness: <b>' + pct(o) + '%</b> (' + o[0] + '/' + o[1] + ')</span>' +
            '<span>Focus: <b>' + fmtMins(focusMins) + '</b></span>' +
          '</div>' +
        '</div>';
      updateLiveCountdown();
      return;
    }

    var spotHtml = "";
    if (nextSubj) {
      var NS = SUBJ[nextSubj], sc = subjCount(nextSubj);
      var dLeft = daysBetween(now, examDate(nextSubj));
      var kicker = dLeft === 0 ? "Exam Today · 9:30 AM" : ("Next Exam · " + fmt(examDate(nextSubj)) + " · 9:30 AM");
      spotHtml =
        '<div class="panel spotlight s-' + nextSubj + '">' +
          '<div class="spot-left">' +
            '<div class="spot-kicker"><span class="tag">' + nextSubj + '</span><span>' + esc(kicker) + '</span></div>' +
            '<div class="spot-name">' + esc(NS.name) + '</div>' +
            '<div class="spot-meta">' + esc(NS.code) + ' · Readiness <b>' + pct(sc) + '%</b> (' + sc[0] + '/' + sc[1] + ' topics)</div>' +
          '</div>' +
          '<div class="spot-cd s-' + nextSubj + '" id="live-cd" data-subj="' + nextSubj + '"></div>' +
        '</div>';
    } else {
      spotHtml = '<div class="panel spotlight"><div class="spot-left"><div class="spot-kicker">Semester III Complete</div><div class="spot-name">All Papers Finished</div></div></div>';
    }

    var readinessCard =
      '<div class="panel readiness-card">' +
        '<div class="readiness-top"><div><span class="label">Overall Readiness</span><h2>' + pct(o) + '%</h2></div><span><b>' + o[0] + '</b> / ' + o[1] + ' topics</span></div>' +
        '<div class="bar"><i style="width:' + pct(o) + '%"></i></div>' +
        '<div class="readiness-stats">' +
          '<span>Day Focus: <b>' + fmtMins(dayFocusMins) + '</b> (Total ' + fmtMins(focusMins) + ')</span>' +
          '<span>Day Progress: <b>' + dc[0] + '/' + dc[1] + '</b></span>' +
        '</div>' +
      '</div>';

    var stripHtml = '<div class="exam-strip" aria-label="Exam countdown strip">';
    sorted.forEach(function (s) {
      var sc = subjCount(s), n = daysBetween(now, examDate(s));
      var when = n < 0 ? "Done" : (n === 0 ? "Today" : "In " + n + "d");
      stripHtml +=
        '<a class="ex-pill s-' + s + '" href="#s-' + s + '">' +
          '<div class="ex-pill-top"><span class="ex-pill-code">' + s + '</span><span class="ex-pill-when' + (n === 0 ? " today" : "") + '">' + when + '</span></div>' +
          '<div class="ex-pill-date">' + fmt(examDate(s)) + ' · ' + pct(sc) + '%</div>' +
          '<div class="ex-pill-bar"><i style="width:' + pct(sc) + '%"></i></div>' +
        '</a>';
    });
    stripHtml += '</div>';

    document.getElementById("top").innerHTML =
      '<div class="overview-grid">' + spotHtml + readinessCard + '</div>' + stripHtml;
    updateLiveCountdown();
  }

  /* ---------- Shared Panels ---------- */
  function topicRow(key, text) {
    var checked = isDone(key);
    if (ui.todayFilter === "left" && checked) return "";
    if (ui.todayFilter === "done" && !checked) return "";
    return '<label class="topic"><input type="checkbox" data-k="' + esc(key) + '"' + (checked ? " checked" : "") + '><span class="box"></span><span class="tt">' + esc(text) + '</span></label>';
  }

  function customTasksPanel(dayIdx) {
    var list = tasksForDay(dayIdx);
    var doneCnt = list.filter(function (t) { return t.done; }).length;
    var h = '<section class="panel"><div class="card-h"><h3>Personal Goals</h3><span class="count">' + doneCnt + ' / ' + list.length + '</span></div>';
    if (!list.length) {
      h += '<p class="label" style="margin-top:4px;text-transform:none;letter-spacing:0;font-weight:400">Add custom tasks, weak topics, or extra PYQs for this day.</p>';
    } else {
      h += '<div style="margin-top:8px">';
      list.forEach(function (t) {
        h += '<div class="custom-row s-' + esc(t.subject) + (t.done ? " done" : "") + '">' +
          '<label><input type="checkbox" data-task-toggle="' + t.id + '"' + (t.done ? " checked" : "") + '><span class="tag">' + esc(t.subject) + '</span><span class="ct-title">' + esc(t.title) + '</span></label>' +
          '<button type="button" class="btn sm" data-act="edittask" data-id="' + t.id + '" title="Edit goal">Edit</button>' +
          '<button type="button" class="btn danger" data-act="deltask" data-id="' + t.id + '" aria-label="Delete task">✕</button>' +
        '</div>';
      });
      h += '</div>';
    }
    h += '<form class="task-form" data-form="addtask" data-day="' + dayIdx + '">' +
      '<select class="select" name="subject" aria-label="Subject">' +
      ORDER.map(function (s) { return '<option value="' + s + '">' + s + '</option>'; }).join("") +
      '</select>' +
      '<input class="input" type="text" name="title" placeholder="Add study goal for ' + fmt(dayDate(dayIdx)) + '..." maxlength="140" required>' +
      '<button type="submit" class="btn primary">Add</button>' +
    '</form></section>';
    return h;
  }

  function dayNotePanel(dayIdx) {
    var existing = (dbState.notes && dbState.notes[dayIdx]) || "";
    return '<section class="panel"><div class="card-h"><h3>What I Learned / Notes</h3><span class="label">SQLite</span></div>' +
      '<textarea class="textarea" id="day-note-input" data-day="' + dayIdx + '" placeholder="Summarize what you finished today, key formulas, or what is left...">' + esc(existing) + '</textarea>' +
      '<div class="foot"><button type="button" class="btn primary" data-act="savenote" data-day="' + dayIdx + '">Save Note</button></div></section>';
  }

  function editPlanPanel(dayIdx) {
    var items = dayPlan(dayIdx);
    var isCustom = !!(dbState.customPlans && dbState.customPlans[dayIdx]);
    var h = '<section class="panel edit-plan-box"><div class="card-h"><h3>Edit Plan for ' + fmt(dayDate(dayIdx)) + '</h3>';
    if (isCustom) h += '<button type="button" class="btn sm" data-act="resetplan" data-day="' + dayIdx + '">Reset Default</button>';
    h += '</div><div class="edit-plan-chips">';
    if (!items.length) h += '<span class="label">No scheduled blocks yet</span>';
    items.forEach(function (it, idx) {
      h += '<span class="edit-chip s-' + it.s + '">' + esc(getItemShortLabel(it)) +
        '<button type="button" data-act="rmplanitem" data-day="' + dayIdx + '" data-idx="' + idx + '" title="Remove block">✕</button></span>';
    });
    h += '</div><form class="edit-add-row" data-form="addplan" data-day="' + dayIdx + '">' +
      '<select class="select" id="edit-plan-subj" name="subject">' +
      ORDER.map(function (s) { return '<option value="' + s + '">' + s + ' · ' + SUBJ[s].name + '</option>'; }).join("") +
      '</select>' +
      '<select class="select" id="edit-plan-unit" name="unit"></select>' +
      '<button type="submit" class="btn primary sm">+ Add Block</button>' +
    '</form></section>';
    return h;
  }

  /* ---------- Views ---------- */
  function viewToday() {
    var i = ui.day, d = dayDate(i), realToday = daysBetween(START, new Date());
    var items = dayPlan(i);
    var dc = dayCount(i);
    var leftCnt = Math.max(0, dc[1] - dc[0]);
    var h = '<div class="stack">';

    h += '<div class="days" role="group" aria-label="Pick a day">';
    for (var k = 0; k < NDAYS; k++) {
      var dd = dayDate(k), ex = examOn(k);
      h += '<button type="button" class="day' + (k === i ? " sel" : "") + (k === realToday ? " now" : "") + (ex ? " s-" + ex : "") + '" data-act="day" data-day="' + k + '" aria-pressed="' + (k === i) + '" aria-label="' + fmt(dd) + '"><small>' + WD[dd.getDay()] + '</small><strong>' + dd.getDate() + '</strong>' + (ex ? '<span class="mark"></span>' : "") + '</button>';
    }
    h += '</div>';

    h += '<div class="today-bar"><div class="hero"><h2>' + fmt(d) + '</h2><p>' + WD[d.getDay()] + ' · Day ' + (i + 1) + ' of ' + NDAYS + (i === realToday ? " · Today" : "") + ' · Done ' + dc[0] + ' / Left ' + leftCnt + '</p></div>';
    h += '<div class="today-controls">' +
      '<div class="seg-pills" role="group" aria-label="Filter topics">' +
        '<button type="button" class="seg-pill' + (ui.todayFilter === "all" ? " active" : "") + '" data-act="tfilter" data-f="all">All (' + dc[1] + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todayFilter === "left" ? " active" : "") + '" data-act="tfilter" data-f="left">Left (' + leftCnt + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todayFilter === "done" ? " active" : "") + '" data-act="tfilter" data-f="done">Done (' + dc[0] + ')</button>' +
      '</div>' +
      '<button type="button" class="btn sm' + (ui.editingPlan ? " primary" : "") + '" data-act="toggleeditplan">' + (ui.editingPlan ? "Done Editing" : "Edit Day Plan") + '</button>' +
      '<button type="button" class="btn sm primary" data-act="opensummary">End-of-Day Report</button>' +
    '</div></div>';

    if (ui.editingPlan) {
      h += editPlanPanel(i);
    }

    var ex = examOn(i);
    if (ex) {
      h += '<div class="panel exam s-' + ex + '"><div class="card-h" style="margin-bottom:4px"><span class="tag">Exam Day</span></div><h3 style="font:700 28px/1.05 var(--display);text-transform:uppercase">' + esc(SUBJ[ex].name) + '</h3><p style="color:var(--muted);margin-top:4px">' + esc(SUBJ[ex].code) + ' · 9:30 AM to 12:30 PM</p></div>';
    }

    h += '<div class="today-split"><div class="stack">';
    if (!items.length) {
      h += '<div class="panel"><p style="color:var(--muted)">No study blocks scheduled. Click <b>Edit Day Plan</b> above to add units, or rest before your exam.</p></div>';
    }
    items.forEach(function (it) {
      if (it.k === "unit") {
        var u = unitOf(it.s, it.u), c = unitCount(it.s, u);
        var rowsHtml = "";
        u.topics.forEach(function (t, idx) { rowsHtml += topicRow(tk(it.s, u.n, idx), t); });
        h += '<section class="panel s-' + it.s + '"><div class="card-h"><span class="tag">' + it.s + ' · U' + u.n + '</span><h3>' + esc(u.short || u.title) + ' <small style="font-size:14px;color:var(--muted);font-weight:500">(' + esc(u.title) + ')</small></h3><span class="count">' + c[0] + ' / ' + c[1] + '</span></div><div class="bar"><i style="width:' + pct(c) + '%"></i></div>';
        if (rowsHtml) h += '<div class="topics">' + rowsHtml + '</div>';
        else h += '<p class="label" style="margin-top:10px;text-transform:none;letter-spacing:0">No topics match "' + ui.todayFilter + '" filter in this unit.</p>';
        h += '<div class="foot"><button type="button" class="btn" data-act="markunit" data-s="' + it.s + '" data-u="' + u.n + '">' + (c[0] === c[1] ? "Clear unit" : "Mark unit done") + '</button><button type="button" class="btn sm" data-act="startfocus" data-s="' + it.s + '" data-note="' + esc("U" + u.n + " · " + (u.short || u.title)) + '">Focus on this</button><a class="btn sm" href="#s-' + it.s + '">Open ' + it.s + '</a></div></section>';
      } else {
        var key = itemKey(i, it);
        var label = it.k === "pyq" ? "Past-year questions" : "Full revision";
        var text = it.k === "pyq" ? "Past-year questions solved" : "Full revision pass done";
        var rowHtml = topicRow(key, text);
        h += '<section class="panel s-' + it.s + '"><div class="card-h"><span class="tag">' + it.s + '</span><h3>' + label + '</h3></div>';
        if (rowHtml) h += '<div class="topics">' + rowHtml + '</div>';
        else h += '<p class="label" style="margin-top:8px;text-transform:none;letter-spacing:0">Hidden by current filter.</p>';
        h += '<div class="foot"><button type="button" class="btn sm" data-act="startfocus" data-s="' + it.s + '" data-note="' + esc(label) + '">Focus on this</button><a class="btn sm" href="#s-' + it.s + '">Open ' + it.s + ' topics</a></div></section>';
      }
    });
    h += '</div><div class="stack">' + customTasksPanel(i) + dayNotePanel(i) + '</div></div></div>';
    return h;
  }

  function renderCalendarMonth(year, month) {
    var first = new Date(year, month, 1);
    var startDow = first.getDay();
    var daysInMonth = new Date(year, month + 1, 0).getDate();
    var realToday = daysBetween(START, new Date());
    var flt = ui.calFilter;

    var h = '<section class="panel"><div class="cal-month-head"><h3>' + FULLMON[month] + " " + year + '</h3><span>' + (month === 11 ? "Prep & Core Exams" : "Final Exam") + '</span></div>';
    h += '<div class="cal-weekdays">';
    WD.forEach(function (w) { h += '<div>' + w + '</div>'; });
    h += '</div><div class="cal-grid">';

    for (var b = 0; b < startDow; b++) {
      h += '<div class="cal-cell empty" aria-hidden="true"></div>';
    }

    for (var d = 1; d <= daysInMonth; d++) {
      var idx = planIdxForDate(year, month, d);
      if (idx < 0) {
        h += '<div class="cal-cell out"><div class="cal-cell-top"><span class="cal-num">' + d + '</span></div></div>';
        continue;
      }
      var ex = examOn(idx);
      var items = dayPlan(idx);
      var dc = dayCount(idx);
      var p = pct(dc);
      var isSel = idx === ui.day;
      var isNow = idx === realToday;

      var matches = flt === "ALL" || ex === flt || items.some(function (it) { return it.s === flt; }) || tasksForDay(idx).some(function (ct) { return ct.subject === flt; });
      var cls = "cal-cell in" + (ex ? " has-exam s-" + ex : "") + (isSel ? " sel" : "") + (isNow ? " now" : "") + (!matches ? " dimmed" : "");
      h += '<button type="button" class="' + cls + '" data-act="day" data-day="' + idx + '" aria-pressed="' + isSel + '" aria-label="' + d + " " + FULLMON[month] + " " + year + '">';
      h += '<div class="cal-cell-top"><span class="cal-num">' + d + '</span>';
      if (isNow) h += '<span class="cal-today-badge">Today</span>';
      else if (dc[1] > 0 && dc[0] === dc[1]) h += '<span class="cal-done-badge" title="All tasks done">✓</span>';
      h += '</div><div class="cal-tags">';
      if (ex) h += '<span class="cal-chip ex s-' + ex + '"><span class="ex-pfx">Exam · </span>' + ex + '</span>';
      items.forEach(function (it) {
        if (flt !== "ALL" && it.s !== flt) return;
        if (it.k === "unit") {
          var u = unitOf(it.s, it.u);
          var sh = u && u.short ? u.short : (u ? u.title : "");
          h += '<span class="cal-chip s-' + it.s + '"><b>' + it.s + ' U' + it.u + '</b>' + esc(sh) + '</span>';
        } else {
          var kindLbl = it.k === "pyq" ? "PYQs" : "Full Rev";
          h += '<span class="cal-chip s-' + it.s + '"><b>' + it.s + '</b>' + kindLbl + '</span>';
        }
      });
      var ctCount = tasksForDay(idx).filter(function (ct) { return flt === "ALL" || ct.subject === flt; }).length;
      if (ctCount) h += '<span class="cal-chip" style="--c:var(--accent)">+' + ctCount + ' Goal' + (ctCount > 1 ? "s" : "") + '</span>';
      h += '</div>';
      if (dc[1] > 0) h += '<div class="cal-prog"><i style="width:' + p + '%"></i></div>';
      h += '</button>';
    }
    h += '</div></section>';
    return h;
  }

  function viewCalendar() {
    var i = ui.day, d = dayDate(i), ex = examOn(i), dc = dayCount(i), items = dayPlan(i);
    var dayMins = (dbState.focusStats && dbState.focusStats.minutesByDay && dbState.focusStats.minutesByDay[i]) || 0;
    var h = '<div class="stack">';
    h += '<div class="cal-toolbar"><div class="cal-filters" role="group" aria-label="Filter calendar by subject">';
    h += '<button type="button" class="filter-pill' + (ui.calFilter === "ALL" ? " active" : "") + '" data-act="calfilter" data-s="ALL">All</button>';
    ORDER.forEach(function (s) {
      h += '<button type="button" class="filter-pill s-' + s + (ui.calFilter === s ? " active" : "") + '" data-act="calfilter" data-s="' + s + '">' + s + '</button>';
    });
    h += '</div><div class="cal-legend"><span><i class="leg-dot" style="background:var(--accent)"></i>Today</span><span><i class="leg-dot" style="background:var(--c-DE)"></i>Exam Day</span><span><i class="leg-dot" style="background:var(--ok)"></i>Progress</span><a class="btn sm" href="#coverage">Coverage Map →</a></div></div>';

    h += '<div class="cal-layout"><div class="cal-months">';
    h += renderCalendarMonth(2026, 11);
    h += renderCalendarMonth(2027, 0);
    h += '</div><div class="cal-inspector">';

    h += '<section class="panel' + (ex ? " exam s-" + ex : "") + '"><div class="cal-preview-h"><div><span class="label">Day ' + (i + 1) + ' of ' + NDAYS + ' · ' + fmtMins(dayMins) + ' focus</span><h3>' + fmt(d) + ' · ' + WD[d.getDay()] + '</h3></div>';
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" data-act="toggleeditplan">' + (ui.editingPlan ? "Done" : "Edit Plan") + '</button><button type="button" class="btn sm primary" data-act="goday" data-day="' + i + '">Open Today →</button></div></div>';
    if (dc[1]) h += '<div style="margin-top:10px"><div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:5px"><span>Done ' + dc[0] + ' · Left ' + (dc[1] - dc[0]) + '</span><span>' + pct(dc) + '%</span></div><div class="bar"><i style="width:' + pct(dc) + '%"></i></div></div>';
    if (ex) h += '<div style="margin-top:12px" class="s-' + ex + '"><span class="tag">Exam · 9:30 AM – 12:30 PM</span><p style="font-weight:600;margin-top:6px">' + esc(SUBJ[ex].name) + ' (' + esc(SUBJ[ex].code) + ')</p></div>';
    if (items.length) {
      h += '<div class="cal-mini-list" style="margin-top:12px">';
      items.forEach(function (it) {
        if (it.k === "unit") {
          var u = unitOf(it.s, it.u), c = unitCount(it.s, u);
          h += '<a class="cal-mini-card s-' + it.s + '" href="#s-' + it.s + '"><span class="tag" style="align-self:flex-start">' + it.s + ' · U' + u.n + ' · ' + esc(u.short || "") + '</span><strong>' + esc(u.title) + '</strong><span>' + c[0] + ' / ' + c[1] + ' topics (' + pct(c) + '%)</span><div class="bar"><i style="width:' + pct(c) + '%"></i></div></a>';
        } else {
          var done = isDone(itemKey(i, it));
          var lab = it.k === "pyq" ? "Past-year questions" : "Full revision pass";
          h += '<a class="cal-mini-card s-' + it.s + '" href="#s-' + it.s + '"><span class="tag" style="align-self:flex-start">' + it.s + '</span><strong>' + lab + '</strong><span>' + (done ? "Completed" : "Pending") + '</span></a>';
        }
      });
      h += '</div>';
    } else {
      h += '<p style="color:var(--muted);margin-top:12px">No study blocks planned — click Edit Plan to add units.</p>';
    }
    h += '</section>';
    if (ui.editingPlan) h += editPlanPanel(i);
    h += customTasksPanel(i);
    h += dayNotePanel(i);
    h += '</div></div></div>';
    return h;
  }

  function viewSubjects() {
    var h = '<div class="stack"><div class="subpage-bar"><p class="label">Six subjects, ' + overall()[1] + ' syllabus topics</p><a class="btn sm" href="#coverage">Coverage Map →</a></div><div class="grid">';
    ORDER.forEach(function (s) {
      var S = SUBJ[s], c = subjCount(s), n = daysBetween(new Date(), examDate(s));
      var when = n < 0 ? "Done" : (n === 0 ? "Today" : "In " + n + " d");
      var mins = (dbState.focusStats && dbState.focusStats.minutesBySubject && dbState.focusStats.minutesBySubject[s]) || 0;
      h += '<a class="panel sub s-' + s + '" href="#s-' + s + '"><div class="card-h" style="margin:0"><span class="tag">' + s + '</span><span class="count">' + (S.rank ? "Priority " + S.rank : "") + '</span></div><h3>' + esc(S.name) + '</h3><div class="big">' + pct(c) + '<small>% · ' + c[0] + ' / ' + c[1] + '</small></div><div class="bar"><i style="width:' + pct(c) + '%"></i></div><div class="meta"><span>Exam ' + fmt(examDate(s)) + ' (' + when + ')</span><span>' + fmtMins(mins) + ' focus</span></div></a>';
    });
    return h + '</div></div>';
  }

  function viewSubject(s) {
    var S = SUBJ[s]; if (!S) return viewSubjects();
    var c = subjCount(s);
    var savedFilter = ui.todayFilter;
    ui.todayFilter = "all";
    var h = '<div class="stack s-' + s + '"><a class="back" href="#subjects">← Back to Subjects</a><div class="detail-h"><span class="tag" style="align-self:flex-start">' + s + ' · ' + esc(S.code) + '</span><h2>' + esc(S.name) + '</h2><div style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted)"><span>Exam ' + fmt(examDate(s)) + '</span><span><b>' + c[0] + '</b> of ' + c[1] + ' · ' + pct(c) + '%</span></div><div class="bar"><i style="width:' + pct(c) + '%"></i></div></div>';
    if (S.note) h += '<div class="panel"><p style="color:var(--muted)">' + esc(S.note) + '</p></div>';
    S.units.forEach(function (u) {
      var uc = unitCount(s, u);
      h += '<section class="panel"><div class="card-h"><span class="tag">' + (u.n ? "U" + u.n : "Full") + '</span><h3>' + esc(u.short ? u.short + " · " + u.title : u.title) + '</h3><span class="count">' + uc[0] + ' / ' + uc[1] + '</span></div><div class="bar"><i style="width:' + pct(uc) + '%"></i></div><div class="topics">';
      u.topics.forEach(function (t, idx) { h += topicRow(tk(s, u.n, idx), t); });
      h += '</div><div class="foot"><button type="button" class="btn" data-act="markunit" data-s="' + s + '" data-u="' + u.n + '">' + (uc[0] === uc[1] ? "Clear unit" : "Mark all done") + '</button></div></section>';
    });
    ui.todayFilter = savedFilter;
    return h + '</div>';
  }

  function dayChips(i) {
    var ex = examOn(i);
    var h = '<div class="chips">';
    if (ex) h += '<span class="tag x s-' + ex + '">Exam · ' + ex + '</span>';
    dayPlan(i).forEach(function (it) {
      h += '<span class="tag s-' + it.s + '">' + esc(getItemShortLabel(it)) + '</span>';
    });
    return h + '</div>';
  }

  function renderCoverageMatrix() {
    var realToday = daysBetween(START, new Date());
    var h = '<section class="panel cov-panel">';
    h += '<div class="cov-head"><div><h2>Coverage map</h2><p>Each subject across all ' + NDAYS + ' days. Swipe sideways on a phone.</p></div>';
    h += '<div class="cov-legend"><span><i class="cov-dot done"></i>Completed</span><span><i class="cov-dot exam"></i>Exam</span></div></div>';

    h += '<div class="cov-scroll"><div class="cov-grid" style="grid-template-columns:68px repeat(' + NDAYS + ',minmax(44px,1fr))">';
    // Header row
    h += '<div class="cov-corner"></div>';
    for (var i = 0; i < NDAYS; i++) {
      var d = dayDate(i);
      var wd2 = WD[d.getDay()].slice(0, 2);
      var isNow = i === realToday;
      h += '<button type="button" class="cov-day-h' + (isNow ? " now" : "") + '" data-act="goday" data-day="' + i + '" title="Open ' + fmt(d) + '"><strong>' + d.getDate() + '</strong><span>' + wd2 + '</span></button>';
    }

    // Subject rows
    ORDER.forEach(function (s) {
      h += '<a class="cov-subj s-' + s + '" href="#s-' + s + '">' + s + '</a>';
      for (var day = 0; day < NDAYS; day++) {
        var isExam = examOn(day) === s;
        if (isExam) {
          h += '<button type="button" class="cov-cell exam s-' + s + '" data-act="goday" data-day="' + day + '" title="' + esc(SUBJ[s].name) + ' Exam · ' + fmt(dayDate(day)) + '">EXAM</button>';
          continue;
        }
        var items = dayPlan(day).filter(function (it) { return it.s === s; });
        if (!items.length) {
          h += '<span class="cov-cell empty" aria-hidden="true"></span>';
          continue;
        }
        var units = items.filter(function (it) { return it.k === "unit"; });
        var label = "";
        var allDone = true;
        var tips = [];
        if (units.length) {
          label = "U" + units.map(function (u) { return u.u; }).join("·");
          units.forEach(function (u) {
            var uObj = unitOf(s, u.u);
            if (uObj) {
              tips.push("U" + u.u + " · " + (uObj.short || uObj.title));
              var uc = unitCount(s, uObj);
              if (uc[0] !== uc[1]) allDone = false;
            }
          });
        } else if (items.some(function (it) { return it.k === "pyq"; })) {
          label = "PYQ";
          tips.push(s + " Past-Year Questions");
          allDone = items.every(function (it) { return isDone(itemKey(day, it)); });
        } else {
          label = "FULL";
          tips.push(s + " Full Revision");
          allDone = items.every(function (it) { return isDone(itemKey(day, it)); });
        }
        h += '<button type="button" class="cov-cell active s-' + s + (allDone ? " done" : "") + '" data-act="goday" data-day="' + day + '" title="' + esc(fmt(dayDate(day)) + " · " + tips.join(", ")) + '">' + esc(label) + '</button>';
      }
    });

    h += '</div></div></section>';
    return h;
  }

  function viewCoverage() {
    var h = '<div class="stack">';
    h += '<div class="subpage-bar"><a class="back" href="#plan">← Back to Schedule</a><div class="seg-pills"><a class="seg-pill" href="#plan" style="text-decoration:none">Roadmap</a><a class="seg-pill active" href="#coverage" style="text-decoration:none">Coverage Map</a></div></div>';
    h += renderCoverageMatrix();
    h += '<div class="grid">';
    ORDER.forEach(function (s) {
      var c = subjCount(s), n = daysBetween(new Date(), examDate(s));
      var when = n < 0 ? "Done" : (n === 0 ? "Today" : "In " + n + " d");
      h += '<a class="panel sub s-' + s + '" href="#s-' + s + '"><div class="card-h" style="margin:0"><span class="tag">' + s + '</span><span class="count">' + fmt(examDate(s)) + ' · ' + when + '</span></div><div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px"><strong>' + esc(SUBJ[s].name) + '</strong><span class="count">' + pct(c) + '%</span></div><div class="bar"><i style="width:' + pct(c) + '%"></i></div></a>';
    });
    h += '</div></div>';
    return h;
  }

  function viewPlan() {
    var h = '<div class="stack">';
    h += '<div class="subpage-bar"><p class="label">Schedule &amp; Coverage</p><div class="seg-pills"><a class="seg-pill active" href="#plan" style="text-decoration:none">Roadmap</a><a class="seg-pill" href="#coverage" style="text-decoration:none">Coverage Map</a></div></div>';
    h += renderCoverageMatrix();
    h += '<p class="label">Exam Timetable</p><div class="panel" style="padding-top:6px;padding-bottom:6px">';
    ORDER.slice().sort(function (a, b) { return examDate(a) - examDate(b); }).forEach(function (s) {
      var n = daysBetween(new Date(), examDate(s));
      h += '<div class="exrow s-' + s + '"><span class="d">' + fmt(examDate(s)) + '</span><span class="n"><b>' + esc(SUBJ[s].name) + '</b><span>' + esc(SUBJ[s].code) + ' · ' + WD[examDate(s).getDay()] + ' · 9:30 AM</span></span><span class="l">' + (n < 0 ? "Done" : (n === 0 ? "Today" : n + " d")) + '</span></div>';
    });
    h += '</div><p class="label">22-Day Study Roadmap</p>';
    var t = daysBetween(START, new Date());
    for (var i = 0; i < NDAYS; i++) {
      var d = dayDate(i), c = dayCount(i);
      h += '<button type="button" class="dayrow' + (t === i ? " now" : "") + '" data-act="goday" data-day="' + i + '"><span class="dd"><strong>' + d.getDate() + " " + MON[d.getMonth()] + '</strong><small>' + WD[d.getDay()] + '</small></span><span class="mid">' + dayChips(i) + (c[1] ? '<span class="bar"><i style="width:' + pct(c) + '%"></i></span>' : "") + '</span></button>';
    }
    return h + '</div>';
  }

  /* ---------- Edit Plan Unit Selector Sync ---------- */
  function syncEditUnitDropdown() {
    var subjSel = document.getElementById("edit-plan-subj");
    var unitSel = document.getElementById("edit-plan-unit");
    if (!subjSel || !unitSel) return;
    function fill() {
      var s = subjSel.value, S = SUBJ[s];
      var opts = S.units.map(function (u) {
        return '<option value="unit:' + u.n + '">U' + u.n + ' · ' + esc(u.short || u.title) + '</option>';
      });
      opts.push('<option value="pyq">Past-Year Questions (PYQ)</option>');
      opts.push('<option value="full">Full Subject Revision</option>');
      unitSel.innerHTML = opts.join("");
    }
    subjSel.onchange = fill;
    fill();
  }

  /* ---------- Synced Focus Mode Logic ---------- */
  var focus = {
    mode: "pomo25",
    subject: "DS",
    taskNote: "",
    running: false,
    startedAt: null,
    accumulatedSec: 0,
    durationSec: 25 * 60,
    tickId: 0
  };

  function getFocusElapsed() {
    var base = Number(focus.accumulatedSec) || 0;
    if (focus.running && focus.startedAt) {
      var delta = Math.floor((Date.now() - Date.parse(focus.startedAt)) / 1000);
      if (delta > 0) base += delta;
    }
    return Math.max(0, base);
  }

  function formatFocusTime(sec) {
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return h > 0 ? (pad2(h) + ":" + pad2(m) + ":" + pad2(s)) : (pad2(m) + ":" + pad2(s));
  }

  function applyFocusFromState(af) {
    if (!af) return;
    focus.running = Boolean(af.running);
    focus.mode = af.mode || "pomo25";
    focus.subject = af.subject || "DS";
    focus.taskNote = af.taskNote || "";
    focus.startedAt = af.startedAt || null;
    focus.accumulatedSec = Number(af.accumulatedSec) || 0;
    focus.durationSec = Number(af.durationSec) || (focus.mode === "pomo50" ? 3000 : 1500);

    document.querySelectorAll(".mode-pill").forEach(function (p) {
      p.classList.toggle("active", p.getAttribute("data-fmode") === focus.mode);
    });
    var sel = document.getElementById("focus-subj");
    var noteEl = document.getElementById("focus-note");
    if (sel && sel.options.length && SUBJ[focus.subject]) sel.value = focus.subject;
    if (noteEl && document.activeElement !== noteEl) noteEl.value = focus.taskNote;
    updateFocusUI();
  }

  async function syncFocusServer(patch) {
    ui.mutating = true;
    try {
      var data = patch === null
        ? await api("/api/focus", { method: "DELETE" })
        : await api("/api/focus", { method: "PUT", body: JSON.stringify(patch) });
      applyState(data.state);
      applyFocusFromState(dbState.activeFocus);
      setSyncPill(true);
    } catch (e) {
      setSyncPill(false);
    } finally {
      ui.mutating = false;
    }
  }

  function updateFocusUI() {
    var clk = document.getElementById("focus-clock");
    var sub = document.getElementById("focus-subline");
    var btn = document.getElementById("focus-start-btn");
    var topBtn = document.getElementById("open-focus-btn");
    var topLbl = document.getElementById("topbar-timer-label");

    var elapsed = getFocusElapsed();
    var remaining = Math.max(0, focus.durationSec - elapsed);
    var shown = focus.mode === "stopwatch" ? elapsed : remaining;

    if (focus.running && focus.mode !== "stopwatch" && remaining <= 0) {
      focus.running = false;
      var autoMins = Math.max(1, Math.round(focus.durationSec / 60));
      var autoSubj = focus.subject;
      var autoNote = focus.taskNote;
      focus.accumulatedSec = 0;
      focus.startedAt = null;
      logFocusSession(autoSubj, autoMins, ui.day, autoNote);
      return;
    }

    if (clk) clk.textContent = formatFocusTime(shown);
    if (sub) {
      sub.textContent = focus.running
        ? ("Live on all devices · " + focus.subject + " · " + Math.floor(elapsed / 60) + "m elapsed")
        : (elapsed > 0 ? ("Paused · " + focus.subject + " · " + Math.floor(elapsed / 60) + "m elapsed") : "Ready to focus");
    }
    if (btn) btn.textContent = focus.running ? "Pause" : (elapsed > 0 ? "Resume" : "Start Session");
    if (topBtn && topLbl) {
      topBtn.classList.toggle("active", focus.running);
      topLbl.textContent = focus.running ? (formatFocusTime(shown) + " · " + focus.subject) : (elapsed > 0 ? ("Paused · " + focus.subject) : "Focus Mode");
    }
  }

  function renderFocusHistory() {
    var box = document.getElementById("focus-history");
    if (!box) return;
    var list = (dbState.sessions || []).slice(0, 5);
    if (!list.length) {
      box.innerHTML = '<span class="label">No focus sessions logged yet</span>';
      return;
    }
    box.innerHTML = '<span class="label">Recent Focus Sessions</span>' + list.map(function (s) {
      return '<div class="sess-item"><span><b>' + esc(s.subject) + '</b>' + (s.taskNote ? ' · ' + esc(s.taskNote) : '') + '</span><b>' + s.durationMin + 'm</b></div>';
    }).join("");
  }

  function setFocusMode(mode) {
    focus.running = false;
    focus.mode = mode;
    focus.startedAt = null;
    focus.accumulatedSec = 0;
    focus.durationSec = mode === "pomo50" ? 50 * 60 : (mode === "pomo25" ? 25 * 60 : 0);
    document.querySelectorAll(".mode-pill").forEach(function (p) {
      p.classList.toggle("active", p.getAttribute("data-fmode") === mode);
    });
    updateFocusUI();
    syncFocusServer({
      running: false,
      mode: focus.mode,
      subject: focus.subject,
      taskNote: focus.taskNote,
      startedAt: null,
      accumulatedSec: 0,
      durationSec: focus.durationSec || 1500
    });
  }

  function openFocusModal(subj, note) {
    var modal = document.getElementById("focus-modal");
    var sel = document.getElementById("focus-subj");
    var noteEl = document.getElementById("focus-note");
    if (!modal || !sel) return;
    if (!sel.options.length) {
      sel.innerHTML = ORDER.map(function (s) { return '<option value="' + s + '">' + s + ' · ' + SUBJ[s].name + '</option>'; }).join("");
    }
    if (subj && SUBJ[subj]) {
      focus.subject = subj;
      sel.value = subj;
    } else if (SUBJ[focus.subject]) {
      sel.value = focus.subject;
    }
    if (typeof note === "string" && noteEl) {
      focus.taskNote = note;
      noteEl.value = note;
    } else if (noteEl) {
      noteEl.value = focus.taskNote || "";
    }
    renderFocusHistory();
    updateFocusUI();
    modal.hidden = false;
  }

  function setupFocusModal() {
    document.getElementById("open-focus-btn").addEventListener("click", function () { openFocusModal(); });
    document.getElementById("close-focus-btn").addEventListener("click", function () {
      document.getElementById("focus-modal").hidden = true;
    });
    document.querySelectorAll(".mode-pill").forEach(function (btn) {
      btn.addEventListener("click", function () { setFocusMode(btn.getAttribute("data-fmode")); });
    });
    document.getElementById("focus-start-btn").addEventListener("click", function () {
      var sel = document.getElementById("focus-subj");
      var noteEl = document.getElementById("focus-note");
      focus.subject = sel ? sel.value : focus.subject;
      focus.taskNote = noteEl ? noteEl.value.trim() : focus.taskNote;

      if (focus.running) {
        focus.accumulatedSec = getFocusElapsed();
        focus.running = false;
        focus.startedAt = null;
      } else {
        focus.running = true;
        focus.startedAt = new Date().toISOString();
      }
      updateFocusUI();
      syncFocusServer({
        running: focus.running,
        mode: focus.mode,
        subject: focus.subject,
        taskNote: focus.taskNote,
        startedAt: focus.startedAt,
        accumulatedSec: focus.accumulatedSec,
        durationSec: focus.durationSec || 1500
      });
    });
    document.getElementById("focus-log-btn").addEventListener("click", function () {
      var elapsed = getFocusElapsed();
      var mins = Math.max(1, Math.round(elapsed / 60));
      var sel = document.getElementById("focus-subj");
      var noteEl = document.getElementById("focus-note");
      var s = sel ? sel.value : focus.subject;
      var n = noteEl ? noteEl.value.trim() : focus.taskNote;
      focus.running = false;
      focus.startedAt = null;
      focus.accumulatedSec = 0;
      focus.durationSec = focus.mode === "pomo50" ? 50 * 60 : (focus.mode === "pomo25" ? 25 * 60 : 0);
      updateFocusUI();
      logFocusSession(s, mins, ui.day, n);
    });
    document.getElementById("focus-reset-btn").addEventListener("click", function () {
      focus.running = false;
      focus.startedAt = null;
      focus.accumulatedSec = 0;
      focus.durationSec = focus.mode === "pomo50" ? 50 * 60 : (focus.mode === "pomo25" ? 25 * 60 : 0);
      updateFocusUI();
      syncFocusServer(null);
    });

    if (!focus.tickId) {
      focus.tickId = setInterval(function () {
        if (focus.running) updateFocusUI();
      }, 1000);
    }
  }

  /* ---------- End-of-Day Summary & Notification ---------- */
  function buildDaySummaryData(dayIdx) {
    var d = dayDate(dayIdx);
    var items = dayPlan(dayIdx);
    var doneList = [], leftList = [];
    items.forEach(function (it) {
      if (it.k === "unit") {
        var u = unitOf(it.s, it.u);
        u.topics.forEach(function (t, idx) {
          var label = "[" + it.s + " U" + u.n + "] " + t;
          if (isDone(tk(it.s, u.n, idx))) doneList.push(label);
          else leftList.push(label);
        });
      } else {
        var label = getItemShortLabel(it);
        if (isDone(itemKey(dayIdx, it))) doneList.push(label);
        else leftList.push(label);
      }
    });
    tasksForDay(dayIdx).forEach(function (ct) {
      var label = "[" + ct.subject + " Goal] " + ct.title;
      if (ct.done) doneList.push(label);
      else leftList.push(label);
    });
    var daySess = (dbState.sessions || []).filter(function (s) { return s.dayIdx === dayIdx; });
    var dayMins = (dbState.focusStats && dbState.focusStats.minutesByDay && dbState.focusStats.minutesByDay[dayIdx]) || 0;
    var note = (dbState.notes && dbState.notes[dayIdx]) || "";
    var o = overall();
    return { dateStr: fmt(d) + " (" + WD[d.getDay()] + ")", dayIdx: dayIdx, doneList: doneList, leftList: leftList, daySess: daySess, dayMins: dayMins, note: note, overall: o };
  }

  function formatSummaryMarkdown(sum) {
    var lines = [
      "# Finals Tracker — Daily Study Summary (" + sum.dateStr + ")",
      "",
      "- **Time Studied Today:** " + fmtMins(sum.dayMins) + " (" + sum.daySess.length + " focus session" + (sum.daySess.length === 1 ? "" : "s") + ")",
      "- **Completed Today:** " + sum.doneList.length + " items",
      "- **Remaining for Day:** " + sum.leftList.length + " items",
      "- **Overall Semester Readiness:** " + pct(sum.overall) + "% (" + sum.overall[0] + "/" + sum.overall[1] + " topics)",
      ""
    ];
    if (sum.daySess.length) {
      lines.push("## Focus Sessions");
      sum.daySess.forEach(function (s) {
        lines.push("- " + s.subject + ": " + s.durationMin + "m" + (s.taskNote ? " — " + s.taskNote : ""));
      });
      lines.push("");
    }
    lines.push("## What I Completed (" + sum.doneList.length + ")");
    if (sum.doneList.length) sum.doneList.forEach(function (x) { lines.push("- [x] " + x); });
    else lines.push("- None marked yet");
    lines.push("");
    lines.push("## What's Left (" + sum.leftList.length + ")");
    if (sum.leftList.length) sum.leftList.forEach(function (x) { lines.push("- [ ] " + x); });
    else lines.push("- Everything planned for today is done!");
    if (sum.note) {
      lines.push("", "## Notes", sum.note);
    }
    return lines.join("\n");
  }

  function openSummaryModal() {
    var sum = buildDaySummaryData(ui.day);
    document.getElementById("summary-date-label").textContent = "End-of-Day Report · " + sum.dateStr;
    var body = document.getElementById("summary-body");
    body.innerHTML =
      '<div class="sum-stat-grid">' +
        '<div class="sum-stat"><strong>' + fmtMins(sum.dayMins) + '</strong><span>Time Studied</span></div>' +
        '<div class="sum-stat"><strong>' + sum.doneList.length + '</strong><span>Completed</span></div>' +
        '<div class="sum-stat"><strong>' + sum.leftList.length + '</strong><span>Left Today</span></div>' +
      '</div>' +
      '<div class="sum-cols">' +
        '<div class="sum-list-box"><span class="label" style="color:var(--ok)">Done Today</span><ul>' +
          (sum.doneList.length ? sum.doneList.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") : "<li>Nothing marked yet</li>") +
        '</ul></div>' +
        '<div class="sum-list-box"><span class="label" style="color:var(--accent)">Left for Today</span><ul>' +
          (sum.leftList.length ? sum.leftList.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") : "<li>All caught up!</li>") +
        '</ul></div>' +
      '</div>';

    var emailEl = document.getElementById("settings-email");
    var timeEl = document.getElementById("settings-time");
    var nBtn = document.getElementById("notify-toggle-btn");
    if (emailEl) emailEl.value = (dbState.settings && dbState.settings.email) || "";
    if (timeEl) timeEl.value = (dbState.settings && dbState.settings.notifyTime) || "21:30";
    if (nBtn) nBtn.textContent = (dbState.settings && dbState.settings.notifyEnabled) ? "Reminder Active ✓" : "Enable Reminder Notification";
    document.getElementById("summary-modal").hidden = false;
  }

  function setupSummaryModal() {
    document.getElementById("open-summary-btn").addEventListener("click", openSummaryModal);
    document.getElementById("close-summary-btn").addEventListener("click", function () {
      document.getElementById("summary-modal").hidden = true;
    });
    document.getElementById("email-summary-btn").addEventListener("click", function () {
      var email = document.getElementById("settings-email").value.trim();
      var notifyTime = document.getElementById("settings-time").value;
      saveSettings({ email: email, notifyTime: notifyTime });
      var sum = buildDaySummaryData(ui.day);
      var md = formatSummaryMarkdown(sum);
      var subj = encodeURIComponent("Finals Study Summary · " + sum.dateStr);
      var body = encodeURIComponent(md);
      window.location.href = "mailto:" + encodeURIComponent(email) + "?subject=" + subj + "&body=" + body;
      showToast("Opened email draft");
    });
    document.getElementById("download-summary-btn").addEventListener("click", function () {
      var sum = buildDaySummaryData(ui.day);
      var md = formatSummaryMarkdown(sum);
      var blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "Finals-Summary-Day-" + (ui.day + 1) + ".md";
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("Downloaded summary doc");
    });
    document.getElementById("copy-summary-btn").addEventListener("click", function () {
      var sum = buildDaySummaryData(ui.day);
      var md = formatSummaryMarkdown(sum);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(md).then(function () { showToast("Summary copied"); });
      }
    });
    document.getElementById("notify-toggle-btn").addEventListener("click", async function () {
      var timeVal = document.getElementById("settings-time").value || "21:30";
      var emailVal = document.getElementById("settings-email").value.trim();
      var nextEnabled = !(dbState.settings && dbState.settings.notifyEnabled);
      if (nextEnabled && "Notification" in window) {
        var perm = await Notification.requestPermission();
        if (perm !== "granted") {
          showToast("Browser notification permission denied");
          return;
        }
        var sum = buildDaySummaryData(ui.day);
        new Notification("Finals Tracker · Daily Summary Ready", {
          body: "Studied " + fmtMins(sum.dayMins) + " · Done: " + sum.doneList.length + " · Left: " + sum.leftList.length
        });
      }
      await saveSettings({ email: emailVal, notifyTime: timeVal, notifyEnabled: nextEnabled });
      document.getElementById("notify-toggle-btn").textContent = nextEnabled ? "Reminder Active ✓" : "Enable Reminder Notification";
      showToast(nextEnabled ? "Daily reminder set for " + timeVal : "Reminder disabled");
    });

    // Check every 30s if evening reminder time arrived
    var lastNotifiedDate = "";
    setInterval(function () {
      if (!dbState.settings || !dbState.settings.notifyEnabled) return;
      var now = new Date();
      var hhmm = pad2(now.getHours()) + ":" + pad2(now.getMinutes());
      var todayStr = now.toDateString();
      if (hhmm === dbState.settings.notifyTime && lastNotifiedDate !== todayStr) {
        lastNotifiedDate = todayStr;
        var sum = buildDaySummaryData(todayIdx());
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("End-of-Day Study Summary", {
            body: "Today: " + fmtMins(sum.dayMins) + " studied · " + sum.doneList.length + " done, " + sum.leftList.length + " left."
          });
        }
        showToast("End-of-day reminder: " + sum.doneList.length + " done, " + sum.leftList.length + " left!");
      }
    }, 30000);
  }

  /* ---------- To-Do List Page ---------- */
  function todoDueMeta(dueDate, isDone) {
    if (!dueDate) return null;
    var parts = dueDate.split("-");
    if (parts.length !== 3) return null;
    var dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var diff = daysBetween(new Date(), dt);
    if (isDone) return { text: fmt(dt), cls: "muted" };
    if (diff < 0) return { text: "Overdue · " + fmt(dt), cls: "overdue" };
    if (diff === 0) return { text: "Due Today", cls: "today" };
    if (diff === 1) return { text: "Tomorrow", cls: "soon" };
    return { text: fmt(dt), cls: "" };
  }

  function filteredTodos() {
    var all = (dbState.todos || []).slice();
    var q = (ui.todoSearch || "").trim().toLowerCase();
    var priRank = { P1: 1, P2: 2, P3: 3 };
    var nowMidnight = midnight(new Date()).getTime();

    var list = all.filter(function (td) {
      if (ui.todoFilter === "active" && td.done) return false;
      if (ui.todoFilter === "done" && !td.done) return false;
      if (ui.todoFilter === "p1" && (td.done || td.priority !== "P1")) return false;
      if (ui.todoFilter === "soon") {
        if (td.done || !td.dueDate) return false;
        var p = td.dueDate.split("-");
        var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getTime();
        if (dt - nowMidnight > 2 * 864e5) return false;
      }
      if (ui.todoSubject !== "ALL" && td.subject !== ui.todoSubject) return false;
      if (q) {
        var hay = (td.title + " " + (td.notes || "") + " " + (td.subtasks || []).map(function (s) { return s.title; }).join(" ")).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (ui.todoSort === "due") {
        var da = a.dueDate || "9999-12-31";
        var db = b.dueDate || "9999-12-31";
        if (da !== db) return da < db ? -1 : 1;
        return (priRank[a.priority] || 2) - (priRank[b.priority] || 2);
      }
      if (ui.todoSort === "newest") {
        return (b.id || 0) - (a.id || 0);
      }
      var pa = priRank[a.priority] || 2;
      var pb = priRank[b.priority] || 2;
      if (pa !== pb) return pa - pb;
      var da2 = a.dueDate || "9999-12-31";
      var db2 = b.dueDate || "9999-12-31";
      if (da2 !== db2) return da2 < db2 ? -1 : 1;
      return (b.id || 0) - (a.id || 0);
    });
    return list;
  }

  function renderTodoCardsHtml() {
    var list = filteredTodos();
    if (!list.length) {
      return '<div class="panel todo-empty"><p style="color:var(--muted)">No tasks match this filter. Add a task above or switch filter pills.</p></div>';
    }
    return list.map(function (td) {
      var subs = td.subtasks || [];
      var subDone = subs.filter(function (s) { return s.done; }).length;
      var due = todoDueMeta(td.dueDate, td.done);
      var isExp = ui.expandedTodoId === td.id;
      var isEdit = ui.editingTodoId === td.id;
      var subjCls = td.subject && td.subject !== "General" ? "s-" + td.subject : "";

      var h = '<article class="panel todo-card ' + subjCls + (td.done ? " is-done" : "") + '">';
      if (isEdit) {
        h += '<form class="todo-edit-form" data-form="edittodo" data-id="' + td.id + '">' +
          '<input class="input" type="text" name="title" value="' + esc(td.title) + '" maxlength="180" required>' +
          '<div class="todo-edit-row">' +
            '<select class="select" name="subject">' +
              '<option value="General"' + (td.subject === "General" ? " selected" : "") + '>General</option>' +
              ORDER.map(function (s) { return '<option value="' + s + '"' + (td.subject === s ? " selected" : "") + '>' + s + '</option>'; }).join("") +
            '</select>' +
            '<select class="select" name="priority">' +
              '<option value="P1"' + (td.priority === "P1" ? " selected" : "") + '>P1 · Urgent</option>' +
              '<option value="P2"' + (td.priority === "P2" ? " selected" : "") + '>P2 · Normal</option>' +
              '<option value="P3"' + (td.priority === "P3" ? " selected" : "") + '>P3 · Low</option>' +
            '</select>' +
            '<input class="input" type="date" name="dueDate" value="' + esc(td.dueDate || "") + '" style="flex:0 1 155px">' +
          '</div>' +
          '<textarea class="textarea" name="notes" placeholder="Notes or checklist details..." style="min-height:70px;margin-top:0">' + esc(td.notes || "") + '</textarea>' +
          '<div class="foot" style="margin-top:4px">' +
            '<button type="submit" class="btn primary sm">Save Changes</button>' +
            '<button type="button" class="btn sm" data-act="canceltodoedit">Cancel</button>' +
          '</div>' +
        '</form></article>';
        return h;
      }

      h += '<div class="todo-main">';
      h += '<label class="todo-check-wrap"><input type="checkbox" data-todo-toggle="' + td.id + '"' + (td.done ? " checked" : "") + '><span class="box todo-box"></span></label>';
      h += '<div class="todo-body" data-act="toggletodoexp" data-id="' + td.id + '">';
      h += '<div class="todo-title-row"><span class="todo-title">' + esc(td.title) + '</span></div>';
      h += '<div class="todo-meta-row">' +
        '<span class="pri-pill ' + td.priority.toLowerCase() + '">' + td.priority + '</span>' +
        '<span class="tag ' + subjCls + '">' + esc(td.subject || "General") + '</span>';
      if (due) h += '<span class="due-pill ' + due.cls + '">' + esc(due.text) + '</span>';
      if (subs.length) h += '<span class="sub-pill">' + subDone + '/' + subs.length + ' subtasks</span>';
      if (td.notes) h += '<span class="sub-pill">Has note</span>';
      h += '</div></div>';

      h += '<div class="todo-actions">' +
        '<button type="button" class="btn sm" data-act="startfocus" data-s="' + esc(td.subject !== "General" ? td.subject : "DS") + '" data-note="' + esc(td.title) + '" title="Focus on this task">Focus</button>' +
        '<button type="button" class="btn sm" data-act="toggletodoexp" data-id="' + td.id + '" title="Subtasks & Notes">' + (isExp ? "Hide" : "Steps") + '</button>' +
        '<button type="button" class="btn sm" data-act="edittodo" data-id="' + td.id + '">Edit</button>' +
        '<button type="button" class="btn danger" data-act="deltodo" data-id="' + td.id + '" aria-label="Delete task">✕</button>' +
      '</div></div>';

      if (isExp) {
        h += '<div class="todo-drawer">';
        if (td.notes) h += '<p class="todo-notes">' + esc(td.notes) + '</p>';
        if (subs.length) {
          h += '<div class="subtask-list">';
          subs.forEach(function (st) {
            h += '<div class="subtask-row' + (st.done ? " done" : "") + '">' +
              '<label><input type="checkbox" data-subtask-toggle="' + td.id + ':' + esc(st.id) + '"' + (st.done ? " checked" : "") + '><span>' + esc(st.title) + '</span></label>' +
              '<button type="button" class="btn danger" data-act="delsubtask" data-id="' + td.id + '" data-st="' + esc(st.id) + '" aria-label="Remove subtask">✕</button>' +
            '</div>';
          });
          h += '</div>';
        }
        h += '<form class="subtask-form" data-form="addsubtask" data-id="' + td.id + '">' +
          '<input class="input" type="text" name="title" placeholder="Add subtask step..." maxlength="140" required>' +
          '<button type="submit" class="btn sm primary">+ Step</button>' +
        '</form></div>';
      }

      h += '</article>';
      return h;
    }).join("");
  }

  function viewTodo() {
    var all = dbState.todos || [];
    var total = all.length;
    var doneCnt = all.filter(function (t) { return t.done; }).length;
    var openCnt = total - doneCnt;
    var p1Cnt = all.filter(function (t) { return !t.done && t.priority === "P1"; }).length;
    var dueSoonCnt = all.filter(function (t) {
      if (t.done || !t.dueDate) return false;
      var p = t.dueDate.split("-");
      var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
      return daysBetween(new Date(), dt) <= 1;
    }).length;
    var compPct = total ? Math.round(100 * doneCnt / total) : 0;

    var h = '<div class="stack">';
    h += '<div class="todo-kpis">' +
      '<div class="panel todo-kpi"><span class="label">Open Tasks</span><strong>' + openCnt + '</strong></div>' +
      '<div class="panel todo-kpi p1"><span class="label">P1 Urgent</span><strong>' + p1Cnt + '</strong></div>' +
      '<div class="panel todo-kpi soon"><span class="label">Due / Overdue</span><strong>' + dueSoonCnt + '</strong></div>' +
      '<div class="panel todo-kpi done"><span class="label">Completed (' + compPct + '%)</span><strong>' + doneCnt + '</strong></div>' +
    '</div>';

    h += '<section class="panel todo-composer"><form data-form="addtodo" class="todo-add-form">' +
      '<div class="todo-add-main">' +
        '<input class="input todo-title-input" type="text" name="title" placeholder="Add a new task (e.g. Solve 2024 DSA Tree PYQs)..." maxlength="180" required>' +
        '<button type="submit" class="btn primary">+ Add Task</button>' +
      '</div>' +
      '<div class="todo-add-meta">' +
        '<select class="select" name="subject" aria-label="Subject">' +
          '<option value="General">General</option>' +
          ORDER.map(function (s) { return '<option value="' + s + '">' + s + '</option>'; }).join("") +
        '</select>' +
        '<select class="select" name="priority" aria-label="Priority">' +
          '<option value="P1">P1 · Urgent</option>' +
          '<option value="P2" selected>P2 · Normal</option>' +
          '<option value="P3">P3 · Low</option>' +
        '</select>' +
        '<input class="input" type="date" name="dueDate" aria-label="Due date" style="flex:0 1 155px">' +
        '<button type="button" class="btn sm" data-act="togglecomposernotes">' + (ui.composerNotesOpen ? "Hide Note" : "+ Note") + '</button>' +
      '</div>' +
      (ui.composerNotesOpen ? '<textarea class="textarea" name="notes" placeholder="Optional task notes, links, or reminders..." style="min-height:66px;margin-top:0"></textarea>' : '') +
    '</form></section>';

    h += '<div class="todo-toolbar">' +
      '<input class="input todo-search" id="todo-search" type="search" value="' + esc(ui.todoSearch) + '" placeholder="Search tasks, notes, or steps...">' +
      '<select class="select" id="todo-sort" aria-label="Sort tasks">' +
        '<option value="priority"' + (ui.todoSort === "priority" ? " selected" : "") + '>Sort: Priority</option>' +
        '<option value="due"' + (ui.todoSort === "due" ? " selected" : "") + '>Sort: Due Date</option>' +
        '<option value="newest"' + (ui.todoSort === "newest" ? " selected" : "") + '>Sort: Newest</option>' +
      '</select>' +
      (doneCnt > 0 ? '<button type="button" class="btn sm" data-act="cleartodos">Clear Completed (' + doneCnt + ')</button>' : '') +
    '</div>';

    h += '<div class="todo-filter-bars">' +
      '<div class="seg-pills" role="group" aria-label="Task status filter">' +
        '<button type="button" class="seg-pill' + (ui.todoFilter === "active" ? " active" : "") + '" data-act="todofilter" data-f="active">Active (' + openCnt + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todoFilter === "all" ? " active" : "") + '" data-act="todofilter" data-f="all">All (' + total + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todoFilter === "p1" ? " active" : "") + '" data-act="todofilter" data-f="p1">P1 (' + p1Cnt + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todoFilter === "soon" ? " active" : "") + '" data-act="todofilter" data-f="soon">Due Soon (' + dueSoonCnt + ')</button>' +
        '<button type="button" class="seg-pill' + (ui.todoFilter === "done" ? " active" : "") + '" data-act="todofilter" data-f="done">Done (' + doneCnt + ')</button>' +
      '</div>' +
      '<div class="cal-filters" role="group" aria-label="Filter tasks by subject">' +
        '<button type="button" class="filter-pill' + (ui.todoSubject === "ALL" ? " active" : "") + '" data-act="todosubj" data-s="ALL">All</button>' +
        '<button type="button" class="filter-pill' + (ui.todoSubject === "General" ? " active" : "") + '" data-act="todosubj" data-s="General">General</button>' +
        ORDER.map(function (s) {
          return '<button type="button" class="filter-pill s-' + s + (ui.todoSubject === s ? " active" : "") + '" data-act="todosubj" data-s="' + s + '">' + s + '</button>';
        }).join("") +
      '</div>' +
    '</div>';

    h += '<div class="todo-list" id="todo-list-wrap">' + renderTodoCardsHtml() + '</div>';
    h += '</div>';
    return h;
  }

  /* ---------- Routing & Render ---------- */
  function route() {
    var r = (location.hash || "#today").slice(1);
    if (r === "today" || r === "calendar" || r === "todo" || r === "subjects" || r === "plan" || r === "coverage") return r;
    if (r.indexOf("s-") === 0 && SUBJ[r.slice(2)]) return r;
    return "today";
  }

  var lastRouteRendered = "";
  function render(animateRoute) {
    if (!syllabus) return;
    var ae = document.activeElement, fk = ae && ae.getAttribute && ae.getAttribute("data-k");
    var r = route(), v = document.getElementById("view");
    var routeChanged = animateRoute || (lastRouteRendered && lastRouteRendered !== r);
    lastRouteRendered = r;

    renderTop();
    if (routeChanged) {
      v.classList.remove("route-enter");
      void v.offsetWidth;
      v.classList.add("route-enter");
    } else {
      v.classList.remove("route-enter");
    }
    if (r === "today") v.innerHTML = viewToday();
    else if (r === "calendar") v.innerHTML = viewCalendar();
    else if (r === "todo") v.innerHTML = viewTodo();
    else if (r === "subjects") v.innerHTML = viewSubjects();
    else if (r === "coverage") v.innerHTML = viewCoverage();
    else if (r === "plan") v.innerHTML = viewPlan();
    else v.innerHTML = viewSubject(r.slice(2));

    syncEditUnitDropdown();
    var searchEl = document.getElementById("todo-search");
    if (searchEl) {
      searchEl.oninput = function () {
        ui.todoSearch = searchEl.value;
        var wrap = document.getElementById("todo-list-wrap");
        if (wrap) wrap.innerHTML = renderTodoCardsHtml();
      };
    }
    var sortEl = document.getElementById("todo-sort");
    if (sortEl) {
      sortEl.onchange = function () {
        ui.todoSort = sortEl.value;
        var wrap = document.getElementById("todo-list-wrap");
        if (wrap) wrap.innerHTML = renderTodoCardsHtml();
      };
    }

    var cur = r.indexOf("s-") === 0 ? "subjects" : (r === "coverage" ? "plan" : r);
    document.querySelectorAll(".desk-nav a, .mobile-tabs a").forEach(function (a) {
      if (a.getAttribute("data-r") === cur) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    if (fk) {
      var el = v.querySelector('[data-k="' + fk + '"]');
      if (el) el.focus({ preventScroll: true });
    }
    if (r === "today") {
      var sel = v.querySelector(".day.sel");
      if (sel && sel.scrollIntoView && !fk) {
        try { sel.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {}
      }
    }
  }

  /* ---------- Events ---------- */
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t) return;
    if (t.matches && t.matches("input[data-k]")) {
      if (t.checked && window.__puff) {
        var r = t.getBoundingClientRect();
        window.__puff(r.left + 10, r.top + 10);
      }
      toggleProgress([t.getAttribute("data-k")], t.checked);
    } else if (t.matches && t.matches("input[data-task-toggle]")) {
      if (t.checked && window.__puff) {
        var rt = t.getBoundingClientRect();
        window.__puff(rt.left + 10, rt.top + 10);
      }
      updateCustomTask(Number(t.getAttribute("data-task-toggle")), { done: t.checked });
    } else if (t.matches && t.matches("input[data-todo-toggle]")) {
      if (t.checked && window.__puff) {
        var rtd = t.getBoundingClientRect();
        window.__puff(rtd.left + 10, rtd.top + 10);
      }
      patchTodo(Number(t.getAttribute("data-todo-toggle")), { done: t.checked });
    } else if (t.matches && t.matches("input[data-subtask-toggle]")) {
      var parts = t.getAttribute("data-subtask-toggle").split(":");
      var todoId = Number(parts[0]), stId = parts[1];
      var found = (dbState.todos || []).find(function (x) { return x.id === todoId; });
      if (!found) return;
      var nextSubs = (found.subtasks || []).map(function (st) {
        return st.id === stId ? Object.assign({}, st, { done: t.checked }) : st;
      });
      patchTodo(todoId, { subtasks: nextSubs });
    }
  });

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-act]");
    if (!b) return;
    var act = b.getAttribute("data-act");
    if (act === "day") {
      ui.day = Number(b.getAttribute("data-day"));
      if (window.__puff) {
        var r = b.getBoundingClientRect();
        window.__puff(r.left + r.width / 2, r.top + r.height / 2);
      }
      render();
    } else if (act === "goday") {
      ui.day = Number(b.getAttribute("data-day"));
      location.hash = "today";
      window.scrollTo(0, 0);
    } else if (act === "calfilter") {
      ui.calFilter = b.getAttribute("data-s");
      render();
    } else if (act === "tfilter") {
      ui.todayFilter = b.getAttribute("data-f");
      render();
    } else if (act === "toggleeditplan") {
      ui.editingPlan = !ui.editingPlan;
      render();
    } else if (act === "rmplanitem") {
      var dIdx = Number(b.getAttribute("data-day"));
      var pos = Number(b.getAttribute("data-idx"));
      var next = dayPlan(dIdx).slice();
      next.splice(pos, 1);
      saveDayPlan(dIdx, next);
    } else if (act === "resetplan") {
      resetDayPlan(Number(b.getAttribute("data-day")));
    } else if (act === "markunit") {
      var s = b.getAttribute("data-s"), n = Number(b.getAttribute("data-u"));
      var u = unitOf(s, n), c = unitCount(s, u), all = c[0] !== c[1];
      var keys = [];
      for (var i = 0; i < u.topics.length; i++) keys.push(tk(s, n, i));
      if (all && window.__puff) {
        var rb = b.getBoundingClientRect();
        window.__puff(rb.left + 20, rb.top);
      }
      toggleProgress(keys, all);
    } else if (act === "savenote") {
      var idx = Number(b.getAttribute("data-day"));
      var ta = document.getElementById("day-note-input");
      if (ta) saveDayNote(idx, ta.value);
    } else if (act === "edittask") {
      var tid = Number(b.getAttribute("data-id"));
      var cur = (dbState.customTasks || []).find(function (t) { return t.id === tid; });
      if (!cur) return;
      var nextTitle = window.prompt("Edit study goal:", cur.title);
      if (nextTitle && nextTitle.trim() && nextTitle.trim() !== cur.title) {
        updateCustomTask(tid, { title: nextTitle.trim() });
      }
    } else if (act === "deltask") {
      deleteCustomTask(Number(b.getAttribute("data-id")));
    } else if (act === "startfocus") {
      openFocusModal(b.getAttribute("data-s"), b.getAttribute("data-note"));
    } else if (act === "opensummary") {
      openSummaryModal();
    } else if (act === "todofilter") {
      ui.todoFilter = b.getAttribute("data-f");
      render();
    } else if (act === "todosubj") {
      ui.todoSubject = b.getAttribute("data-s");
      render();
    } else if (act === "togglecomposernotes") {
      ui.composerNotesOpen = !ui.composerNotesOpen;
      render();
    } else if (act === "toggletodoexp") {
      var eid = Number(b.getAttribute("data-id"));
      ui.expandedTodoId = ui.expandedTodoId === eid ? null : eid;
      render();
    } else if (act === "edittodo") {
      ui.editingTodoId = Number(b.getAttribute("data-id"));
      render();
    } else if (act === "canceltodoedit") {
      ui.editingTodoId = null;
      render();
    } else if (act === "deltodo") {
      removeTodo(Number(b.getAttribute("data-id")));
    } else if (act === "cleartodos") {
      clearCompletedTodos();
    } else if (act === "delsubtask") {
      var tdId = Number(b.getAttribute("data-id"));
      var stId = b.getAttribute("data-st");
      var tdObj = (dbState.todos || []).find(function (x) { return x.id === tdId; });
      if (!tdObj) return;
      patchTodo(tdId, { subtasks: (tdObj.subtasks || []).filter(function (s) { return s.id !== stId; }) });
    }
  });

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || !form.matches) return;
    if (form.matches('form[data-form="addtask"]')) {
      e.preventDefault();
      var dayIdx = Number(form.getAttribute("data-day"));
      var subject = form.elements.subject.value;
      var title = form.elements.title.value.trim();
      if (!title) return;
      addCustomTask(dayIdx, subject, title);
    } else if (form.matches('form[data-form="addplan"]')) {
      e.preventDefault();
      var dIdx = Number(form.getAttribute("data-day"));
      var s = form.elements.subject.value;
      var val = form.elements.unit.value;
      var block = val.indexOf("unit:") === 0 ? { s: s, k: "unit", u: Number(val.slice(5)) } : { s: s, k: val };
      var next = dayPlan(dIdx).slice();
      next.push(block);
      saveDayPlan(dIdx, next);
    } else if (form.matches('form[data-form="addtodo"]')) {
      e.preventDefault();
      var tTitle = form.elements.title.value.trim();
      if (!tTitle) return;
      createTodo({
        title: tTitle,
        subject: form.elements.subject.value,
        priority: form.elements.priority.value,
        dueDate: form.elements.dueDate.value,
        notes: form.elements.notes ? form.elements.notes.value.trim() : ""
      });
    } else if (form.matches('form[data-form="edittodo"]')) {
      e.preventDefault();
      var editId = Number(form.getAttribute("data-id"));
      var nextT = form.elements.title.value.trim();
      if (!nextT) return;
      ui.editingTodoId = null;
      patchTodo(editId, {
        title: nextT,
        subject: form.elements.subject.value,
        priority: form.elements.priority.value,
        dueDate: form.elements.dueDate.value,
        notes: form.elements.notes.value.trim()
      });
    } else if (form.matches('form[data-form="addsubtask"]')) {
      e.preventDefault();
      var pId = Number(form.getAttribute("data-id"));
      var stTitle = form.elements.title.value.trim();
      if (!stTitle) return;
      var parent = (dbState.todos || []).find(function (x) { return x.id === pId; });
      if (!parent) return;
      var nextSt = (parent.subtasks || []).concat([{ id: "st_" + Date.now(), title: stTitle, done: false }]);
      patchTodo(pId, { subtasks: nextSt });
    }
  });

  window.addEventListener("hashchange", function () {
    render(true);
    window.scrollTo(0, 0);
  });

  /* ---------- PWA Service Worker & Install Prompt ---------- */
  function setupPwa() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    }
    var deferredPrompt = null;
    var installBtn = document.getElementById("install-app-btn");
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (installBtn) installBtn.hidden = false;
    });
    if (installBtn) {
      installBtn.addEventListener("click", async function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installBtn.hidden = true;
      });
    }
    window.addEventListener("appinstalled", function () {
      if (installBtn) installBtn.hidden = true;
      showToast("Installed Finals Tracker app");
    });
  }

  /* ---------- Boot ---------- */
  var modalsBound = false;
  function hydrateCurriculum(src) {
    syllabus = src;
    START = new Date(syllabus.START_DATE[0], syllabus.START_DATE[1], syllabus.START_DATE[2]);
    NDAYS = syllabus.NDAYS;
    SUBJ = syllabus.SUBJ;
    ORDER = syllabus.ORDER;
    PLAN = syllabus.PLAN;
    ui.day = todayIdx();
  }

  function ensureInitializedUi() {
    if (!modalsBound) {
      modalsBound = true;
      setupFocusModal();
      setupSummaryModal();
      setInterval(updateLiveCountdown, 1000);
    }
    render();
  }

  function startLiveSync() {
    if (startLiveSync._started) return;
    startLiveSync._started = true;

    async function pullLatest() {
      if (ui.mutating || document.hidden) return;
      try {
        var latest = await api("/api/state");
        if (latest && JSON.stringify(latest) !== JSON.stringify(dbState)) {
          applyState(latest);
          applyFocusFromState(dbState.activeFocus);
          render();
        }
        setSyncPill(true);
      } catch (e) {
        setSyncPill(false);
      }
    }

    var tickCount = 0;
    setInterval(function () {
      tickCount++;
      if (focus.running || tickCount % 2 === 0) pullLatest();
    }, 4500);
    window.addEventListener("focus", pullLatest);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) pullLatest();
    });
  }

  /* ---------- Auth Gate & Mobile Zoom Prevention ---------- */
  function disableMobileZoom() {
    ["gesturestart", "gesturechange", "gestureend"].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
    });
    var lastTouchEnd = 0;
    document.addEventListener("touchend", function (e) {
      var now = Date.now();
      if (now - lastTouchEnd <= 280) e.preventDefault();
      lastTouchEnd = now;
    }, { passive: false });
  }

  function showLockGate() {
    var gate = document.getElementById("auth-gate");
    document.querySelectorAll(".topbar, #app, .mobile-tabs").forEach(function (el) { el.classList.add("is-locked"); });
    if (gate) gate.hidden = false;
    var inp = document.getElementById("auth-password");
    if (inp) { inp.value = ""; setTimeout(function () { inp.focus(); }, 60); }
  }

  function unlockShell(authEnabled) {
    var gate = document.getElementById("auth-gate");
    if (gate) gate.hidden = true;
    document.querySelectorAll(".topbar, #app, .mobile-tabs").forEach(function (el) { el.classList.remove("is-locked"); });
    var lockBtn = document.getElementById("lock-app-btn");
    if (lockBtn) lockBtn.hidden = !authEnabled;
  }

  function setupAuthGate(onUnlocked) {
    var form = document.getElementById("auth-form");
    var inp = document.getElementById("auth-password");
    var errEl = document.getElementById("auth-error");
    var visBtn = document.getElementById("auth-toggle-vis");
    var lockBtn = document.getElementById("lock-app-btn");

    if (visBtn && inp) {
      visBtn.addEventListener("click", function () {
        var show = inp.type === "password";
        inp.type = show ? "text" : "password";
        visBtn.textContent = show ? "Hide" : "Show";
      });
    }
    if (form && inp) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (errEl) errEl.textContent = "";
        try {
          var res = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ password: inp.value })
          });
          var data = await res.json();
          if (!res.ok || !data.ok) {
            if (errEl) errEl.textContent = data.error || "Incorrect password";
            return;
          }
          if (data.token) setToken(data.token);
          if (window.__puff) window.__puff(window.innerWidth * 0.5, window.innerHeight * 0.5);
          unlockShell(true);
          onUnlocked();
        } catch (err) {
          if (errEl) errEl.textContent = "Network error — try again";
        }
      });
    }
    if (lockBtn) {
      lockBtn.addEventListener("click", async function () {
        setToken("");
        try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); } catch (e) {}
        showLockGate();
      });
    }
  }

  async function boot() {
    disableMobileZoom();
    setupPwa();
    setupAuthGate(loadWorkspace);

    try {
      var auth = await api("/api/auth/status");
      if (auth.authEnabled && !auth.authenticated) {
        showLockGate();
        return;
      }
      unlockShell(auth.authEnabled);
      loadWorkspace();
    } catch (e) {
      // Offline fallback if already unlocked previously
      if (getToken() || localStorage.getItem(LS_SYLLABUS)) {
        unlockShell(false);
        loadWorkspace();
      } else {
        showLockGate();
      }
    }
  }

  async function loadWorkspace() {
    // Instant zero-blank render from bundled syllabus + localStorage before network finishes
    if (window.__SYLLABUS__) {
      hydrateCurriculum(window.__SYLLABUS__);
      try {
        var localBackup = localStorage.getItem(LS_BACKUP);
        var localLegacy = localStorage.getItem(LS_LEGACY);
        if (localBackup) {
          dbState = Object.assign(dbState, JSON.parse(localBackup));
        } else if (localLegacy) {
          dbState.done = JSON.parse(localLegacy) || {};
        }
      } catch (e) {}
      applyFocusFromState(dbState.activeFocus);
      ensureInitializedUi();
    }

    try {
      var bootData = await api("/api/bootstrap");
      hydrateCurriculum(bootData.syllabus);
      try { localStorage.setItem(LS_SYLLABUS, JSON.stringify(syllabus)); } catch (e) {}
      ui.dbEngine = bootData.db || "unknown";
      ui.persistent = Boolean(bootData.persistent);
      applyState(bootData.state);
      applyFocusFromState(dbState.activeFocus);

      try {
        var backupRaw = localStorage.getItem(LS_BACKUP);
        var legacy = localStorage.getItem(LS_LEGACY);
        var cloudEmpty = (!dbState.version || dbState.version === 0) && isStateEmpty(dbState);
        if (cloudEmpty && backupRaw) {
          var snap = JSON.parse(backupRaw);
          if (!isStateEmpty(snap)) {
            var restored = await api("/api/state/restore", { method: "POST", body: JSON.stringify(snap) });
            applyState(restored.state);
          }
        } else if (cloudEmpty && legacy) {
          var parsed = JSON.parse(legacy);
          if (parsed && Object.keys(parsed).length) {
            var imported = await api("/api/progress/import", { method: "POST", body: JSON.stringify({ done: parsed }) });
            applyState(imported.state);
          }
        }
      } catch (e) {}

      setSyncPill(true, bootData.db, bootData.persistent);
      ensureInitializedUi();
      startLiveSync();
    } catch (err) {
      setSyncPill(false);
      if (syllabus) return;
      try {
        var cachedSyl = localStorage.getItem(LS_SYLLABUS);
        var cachedState = localStorage.getItem(LS_BACKUP);
        if (cachedSyl) {
          hydrateCurriculum(JSON.parse(cachedSyl));
          if (cachedState) dbState = JSON.parse(cachedState);
          ensureInitializedUi();
          showToast("Offline mode · loaded cached data");
          return;
        }
      } catch (e) {}
      document.getElementById("view").innerHTML =
        '<div class="panel"><h3>Unable to reach backend API</h3><p style="color:var(--muted);margin-top:6px">Start the server with <code>npm start</code> inside <code>finals-tracker/</code>.</p></div>';
    }
  }

  boot();
})();
