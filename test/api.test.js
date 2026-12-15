"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createAppServer } = require("../app-server");
const { createJsonDatabase, createRedisDatabase } = require("../db");

test("Full-stack API CRUD, editable plan, focus sync, settings, auth lock & Redis mock", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finals-tracker-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const { server } = createAppServer({ dbPath, password: "secret-test-pass" });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    // 0. Password auth lock checks
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.authEnabled, true);

    const lockedRes = await fetch(`${base}/api/bootstrap`);
    assert.equal(lockedRes.status, 401);

    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" })
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "secret-test-pass" })
    });
    assert.equal(goodLogin.status, 200);
    const { token } = await goodLogin.json();
    assert.ok(token);

    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };

    // 1. Bootstrap with auth token
    const boot = await fetch(`${base}/api/bootstrap`, { headers: authHeaders }).then((r) => r.json());
    assert.equal(boot.syllabus.NDAYS, 22);
    assert.equal(boot.syllabus.SUBJ.DSA.units[2].short, "Linked Lists");

    // 2. Progress batch toggle
    const progRes = await fetch(`${base}/api/progress`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ keys: ["DSA.3.0", "DSA.3.1"], done: true })
    }).then((r) => r.json());
    assert.equal(progRes.state.done["DSA.3.0"], true);
    assert.equal(progRes.state.done["DSA.3.1"], true);

    // 3. Editable daily plan + reset
    const planRes = await fetch(`${base}/api/plan/0`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ items: [{ s: "DSA", k: "unit", u: 3 }, { s: "DS", k: "pyq" }] })
    }).then((r) => r.json());
    assert.equal(planRes.state.customPlans["0"].length, 2);

    const resetRes = await fetch(`${base}/api/plan/0`, { method: "DELETE", headers: authHeaders }).then((r) => r.json());
    assert.equal(resetRes.state.customPlans["0"], undefined);

    // 4. Day notes
    const noteRes = await fetch(`${base}/api/notes/0`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ note: "Finished singly linked lists" })
    }).then((r) => r.json());
    assert.equal(noteRes.state.notes["0"], "Finished singly linked lists");

    // 5. Custom tasks CRUD
    const createRes = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ dayIdx: 0, subject: "DSA", title: "Solve 2024 PYQ" })
    }).then((r) => r.json());
    const taskId = createRes.task.id;

    const patchRes = await fetch(`${base}/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ done: true, title: "Solve 2024 & 2025 PYQs" })
    }).then((r) => r.json());
    assert.equal(patchRes.task.done, true);

    const delRes = await fetch(`${base}/api/tasks/${taskId}`, { method: "DELETE", headers: authHeaders }).then((r) => r.json());
    assert.equal(delRes.state.customTasks.length, 0);

    // 5b. Production To-Do CRUD + Subtasks + Clear Completed
    const createTodoRes = await fetch(`${base}/api/todos`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        title: "Master AVL Rotations",
        subject: "DSA",
        priority: "P1",
        dueDate: "2026-12-20",
        notes: "LL, RR, LR, RL cases",
        subtasks: [{ id: "s1", title: "Practice LR rotation", done: false }]
      })
    }).then((r) => r.json());
    assert.equal(createTodoRes.todo.priority, "P1");
    assert.equal(createTodoRes.todo.subtasks.length, 1);
    const todoId = createTodoRes.todo.id;

    const patchTodoRes = await fetch(`${base}/api/todos/${todoId}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ done: true, priority: "P2", subtasks: [{ id: "s1", title: "Practice LR rotation", done: true }] })
    }).then((r) => r.json());
    assert.equal(patchTodoRes.todo.done, true);
    assert.equal(patchTodoRes.todo.subtasks[0].done, true);

    const clearTodosRes = await fetch(`${base}/api/todos/clear-completed`, {
      method: "POST",
      headers: authHeaders,
      body: "{}"
    }).then((r) => r.json());
    assert.equal(clearTodosRes.cleared, 1);
    assert.equal(clearTodosRes.state.todos.length, 0);

    // 6. Synced live Focus Mode + Focus session logging + settings
    const focusRes = await fetch(`${base}/api/focus`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ running: true, mode: "pomo25", subject: "DSA", taskNote: "U3 Linked Lists", accumulatedSec: 15 })
    }).then((r) => r.json());
    assert.equal(focusRes.state.activeFocus.running, true);
    assert.equal(focusRes.state.activeFocus.subject, "DSA");
    assert.equal(focusRes.state.activeFocus.accumulatedSec, 15);

    const sessRes = await fetch(`${base}/api/sessions`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ subject: "DSA", durationMin: 40, dayIdx: 0, taskNote: "U3 Linked Lists" })
    }).then((r) => r.json());
    assert.equal(sessRes.state.focusStats.totalMinutes, 40);
    assert.equal(sessRes.state.activeFocus.running, false);

    const setRes = await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ email: "student@example.com", notifyTime: "22:00", notifyEnabled: true })
    }).then((r) => r.json());
    assert.equal(setRes.state.settings.email, "student@example.com");

    // 7. HTML mobile zoom disabled + auth-gate present + Calendar as 2nd nav item
    const html = await fetch(`${base}/`).then((r) => r.text());
    assert.ok(html.includes("user-scalable=no"));
    assert.ok(html.includes('id="auth-gate"'));
    const todayIdx = html.indexOf('href="#today"');
    const calIdx = html.indexOf('href="#calendar"');
    const todoIdx = html.indexOf('href="#todo"');
    const subjIdx = html.indexOf('href="#subjects"');
    assert.ok(todayIdx > 0 && calIdx > todayIdx && todoIdx > calIdx && subjIdx > todoIdx);

    // 8. Vercel adapter + JSON fallback + Cloud Redis REST mock
    const vercelHandler = require("../api/index.js");
    assert.equal(typeof vercelHandler, "function");
    const jsonDb = createJsonDatabase(path.join(tmpDir, "fallback.json"));
    await jsonDb.setProgressBatch(["DS.1.0"], true);
    assert.equal((await jsonDb.getState()).done["DS.1.0"], true);

    const kvMem = {};
    const redisMock = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const [cmd, key, val] = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        let result = null;
        if (cmd === "GET") result = kvMem[key] || null;
        else if (cmd === "SET") { kvMem[key] = val; result = "OK"; }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ result }));
      });
    });
    await new Promise((resolve) => redisMock.listen(0, "127.0.0.1", resolve));
    try {
      const rPort = redisMock.address().port;
      const cloudDb = createRedisDatabase(`http://127.0.0.1:${rPort}`, "test-token", "test:key");
      await cloudDb.setProgressBatch(["DSA.3.2"], true);
      const st = await cloudDb.getState();
      assert.equal(st.done["DSA.3.2"], true);
    } finally {
      await new Promise((resolve) => redisMock.close(resolve));
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
