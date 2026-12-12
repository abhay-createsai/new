"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createAppServer } = require("../app-server");
const { createJsonDatabase, createRedisDatabase } = require("../db");

test("Full-stack API CRUD, editable plan, focus sessions, settings, and unit short names", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "finals-tracker-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const { server } = createAppServer({ dbPath });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Health & bootstrap with unit short names
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.db, "sqlite");

    const boot = await fetch(`${base}/api/bootstrap`).then((r) => r.json());
    assert.equal(boot.syllabus.NDAYS, 22);
    assert.equal(boot.syllabus.SUBJ.DSA.units[2].short, "Linked Lists");

    // 2. Progress batch toggle
    const progRes = await fetch(`${base}/api/progress`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keys: ["DSA.3.0", "DSA.3.1"], done: true })
    }).then((r) => r.json());
    assert.equal(progRes.state.done["DSA.3.0"], true);
    assert.equal(progRes.state.done["DSA.3.1"], true);

    // 3. Editable daily plan + reset
    const planRes = await fetch(`${base}/api/plan/0`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ s: "DSA", k: "unit", u: 3 }, { s: "DS", k: "pyq" }] })
    }).then((r) => r.json());
    assert.equal(planRes.state.customPlans["0"].length, 2);
    assert.equal(planRes.state.customPlans["0"][0].u, 3);

    const resetRes = await fetch(`${base}/api/plan/0`, { method: "DELETE" }).then((r) => r.json());
    assert.equal(resetRes.state.customPlans["0"], undefined);

    // 4. Day notes
    const noteRes = await fetch(`${base}/api/notes/0`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Finished singly linked lists, Doubly LL left" })
    }).then((r) => r.json());
    assert.equal(noteRes.state.notes["0"], "Finished singly linked lists, Doubly LL left");

    // 5. Custom tasks CRUD
    const createRes = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dayIdx: 0, subject: "DSA", title: "Solve 2024 PYQ" })
    }).then((r) => r.json());
    assert.equal(createRes.task.title, "Solve 2024 PYQ");
    const taskId = createRes.task.id;

    const patchRes = await fetch(`${base}/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: true, title: "Solve 2024 & 2025 PYQs" })
    }).then((r) => r.json());
    assert.equal(patchRes.task.done, true);
    assert.equal(patchRes.task.title, "Solve 2024 & 2025 PYQs");

    const delRes = await fetch(`${base}/api/tasks/${taskId}`, { method: "DELETE" }).then((r) => r.json());
    assert.equal(delRes.state.customTasks.length, 0);

    // 6. Focus session logging & settings
    const sessRes = await fetch(`${base}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: "DSA", durationMin: 40, dayIdx: 0, taskNote: "U3 Linked Lists" })
    }).then((r) => r.json());
    assert.equal(sessRes.state.focusStats.totalMinutes, 40);
    assert.equal(sessRes.state.focusStats.minutesByDay["0"], 40);
    assert.equal(sessRes.state.sessions[0].taskNote, "U3 Linked Lists");

    const setRes = await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "student@example.com", notifyTime: "22:00", notifyEnabled: true })
    }).then((r) => r.json());
    assert.equal(setRes.state.settings.email, "student@example.com");
    assert.equal(setRes.state.settings.notifyEnabled, true);

    // 6b. Snapshot restore endpoint (used after Vercel cold starts)
    const restoreRes = await fetch(`${base}/api/state/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        done: { "DE.1.0": true },
        notes: { "1": "Restored note" },
        customPlans: { "1": [{ s: "DE", k: "unit", u: 1 }] },
        customTasks: [{ dayIdx: 1, subject: "DE", title: "Restored goal", done: true }],
        sessions: [{ subject: "DE", durationMin: 15, dayIdx: 1, taskNote: "K-maps" }]
      })
    }).then((r) => r.json());
    assert.equal(restoreRes.state.done["DE.1.0"], true);
    assert.equal(restoreRes.state.notes["1"], "Restored note");
    assert.equal(restoreRes.state.customPlans["1"][0].u, 1);

    // 6c. Vercel serverless adapter export check + JSON fallback + Cloud Redis REST mock check
    const vercelHandler = require("../api/index.js");
    assert.equal(typeof vercelHandler, "function");
    const jsonDb = createJsonDatabase(path.join(tmpDir, "fallback.json"));
    await jsonDb.setProgressBatch(["DS.1.0"], true);
    assert.equal((await jsonDb.getState()).done["DS.1.0"], true);

    // Mock Upstash Redis REST server
    const http = require("node:http");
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
      assert.equal(cloudDb.persistent, true);
      await cloudDb.setProgressBatch(["DSA.3.2"], true);
      const st = await cloudDb.getState();
      assert.equal(st.done["DSA.3.2"], true);
      assert.equal(st.version, 1);
    } finally {
      await new Promise((resolve) => redisMock.close(resolve));
    }

    // 7. Serve index.html with Calendar as 2nd nav item
    const html = await fetch(`${base}/`).then((r) => r.text());
    const todayIdx = html.indexOf('href="#today"');
    const calIdx = html.indexOf('href="#calendar"');
    const subjIdx = html.indexOf('href="#subjects"');
    assert.ok(todayIdx > 0 && calIdx > todayIdx && subjIdx > calIdx);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
