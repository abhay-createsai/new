"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createDatabase } = require("./db");
const {
  hashPassword,
  verifyPassword,
  signSession,
  verifySession,
  parseCookies,
  loadAuthConfig
} = require("./auth");
const syllabus = require("./syllabus");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store"
  }, extraHeaders));
  res.end(payload);
}

function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 256 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sanitizePlanItems(items) {
  if (!Array.isArray(items)) return null;
  const clean = [];
  for (const it of items) {
    if (!it || !syllabus.SUBJ[it.s]) continue;
    if (it.k === "unit") {
      const unitNum = Number(it.u);
      const exists = syllabus.SUBJ[it.s].units.some((u) => u.n === unitNum);
      if (exists) clean.push({ s: it.s, k: "unit", u: unitNum });
    } else if (it.k === "full" || it.k === "pyq") {
      clean.push({ s: it.s, k: it.k });
    }
  }
  return clean;
}

function buildCookieHeader(name, value, maxAgeSec, isHttps) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSec}`];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

function createAppHandler(options = {}) {
  const defaultDbPath = process.env.VERCEL
    ? path.join(os.tmpdir(), "finals.db")
    : path.join(__dirname, "data", "finals.db");
  const dbPath = options.dbPath || process.env.DB_PATH || defaultDbPath;
  const publicDir = options.publicDir || path.join(__dirname, "public");
  const db = options.db || createDatabase(dbPath);

  const authCfg = loadAuthConfig(__dirname);
  const envPass = process.env.APP_PASSWORD;
  const optPass = options.password;
  const passwordHash = optPass
    ? hashPassword(optPass)
    : (envPass ? hashPassword(envPass) : (authCfg.passwordHash || null));
  const authEnabled = Boolean(passwordHash);
  const sessionSecret = process.env.SESSION_SECRET ||
    authCfg.sessionSecret ||
    (passwordHash ? crypto.createHmac("sha256", "finals-tracker-session").update(passwordHash).digest("hex") : "dev");

  function isAuthenticated(req) {
    if (!authEnabled) return true;
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.ft_session && verifySession(cookies.ft_session, sessionSecret)) return true;
    const authHdr = req.headers.authorization || "";
    if (authHdr.startsWith("Bearer ")) {
      return verifySession(authHdr.slice(7).trim(), sessionSecret);
    }
    return false;
  }

  const handler = async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const pathname = url.pathname;
    const method = req.method || "GET";
    const isHttps = req.headers["x-forwarded-proto"] === "https" || Boolean(process.env.VERCEL);

    try {
      if (pathname === "/api/health" && method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          db: db.engine || "sqlite",
          persistent: Boolean(db.persistent),
          authEnabled,
          time: new Date().toISOString()
        });
      }

      if (pathname === "/api/auth/status" && method === "GET") {
        return sendJson(res, 200, {
          authEnabled,
          authenticated: isAuthenticated(req)
        });
      }

      if (pathname === "/api/auth/login" && method === "POST") {
        if (!authEnabled) {
          return sendJson(res, 200, { ok: true, authenticated: true });
        }
        const body = await readJsonBody(req);
        const pass = String(body.password || "");
        if (!verifyPassword(pass, passwordHash)) {
          return sendJson(res, 401, { ok: false, error: "Incorrect password" });
        }
        const token = signSession(sessionSecret);
        return sendJson(res, 200, { ok: true, authenticated: true, token }, {
          "Set-Cookie": buildCookieHeader("ft_session", token, 30 * 24 * 3600, isHttps)
        });
      }

      if (pathname === "/api/auth/logout" && method === "POST") {
        return sendJson(res, 200, { ok: true, authenticated: false }, {
          "Set-Cookie": buildCookieHeader("ft_session", "", 0, isHttps)
        });
      }

      if (pathname.startsWith("/api/") && !isAuthenticated(req)) {
        return sendJson(res, 401, { error: "Authentication required", locked: true });
      }

      if (pathname === "/api/bootstrap" && method === "GET") {
        return sendJson(res, 200, {
          syllabus,
          db: db.engine || "sqlite",
          persistent: Boolean(db.persistent),
          state: await db.getState()
        });
      }

      if (pathname === "/api/state" && method === "GET") {
        return sendJson(res, 200, await db.getState());
      }

      if (pathname === "/api/progress" && method === "POST") {
        const body = await readJsonBody(req);
        const keys = Array.isArray(body.keys) ? body.keys : (typeof body.key === "string" ? [body.key] : []);
        if (!keys.length) return sendJson(res, 400, { error: "key or keys required" });
        await db.setProgressBatch(keys, Boolean(body.done));
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname === "/api/progress/import" && method === "POST") {
        const body = await readJsonBody(req);
        const imported = await db.importProgressMap(body.done);
        return sendJson(res, 200, { ok: true, imported, state: await db.getState() });
      }

      if (pathname === "/api/state/restore" && method === "POST") {
        const body = await readJsonBody(req);
        await db.restoreSnapshot(body);
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname.startsWith("/api/plan/") && (method === "PUT" || method === "DELETE")) {
        const dayIdx = Number(pathname.slice("/api/plan/".length));
        if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx >= syllabus.NDAYS) {
          return sendJson(res, 400, { error: "Invalid day index" });
        }
        if (method === "DELETE") {
          await db.resetDayPlan(dayIdx);
          return sendJson(res, 200, { ok: true, state: await db.getState() });
        }
        const body = await readJsonBody(req);
        const clean = sanitizePlanItems(body.items);
        if (!clean) return sendJson(res, 400, { error: "items array is required" });
        await db.saveDayPlan(dayIdx, clean);
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname.startsWith("/api/notes/") && method === "PUT") {
        const dayIdx = Number(pathname.slice("/api/notes/".length));
        if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx >= syllabus.NDAYS) {
          return sendJson(res, 400, { error: "Invalid day index" });
        }
        const body = await readJsonBody(req);
        const saved = await db.saveNote(dayIdx, body.note || "");
        return sendJson(res, 200, { ok: true, dayIdx, note: saved, state: await db.getState() });
      }

      if (pathname === "/api/tasks" && method === "POST") {
        const body = await readJsonBody(req);
        const dayIdx = Number(body.dayIdx);
        const subject = String(body.subject || "DS");
        const title = String(body.title || "").trim();
        if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx >= syllabus.NDAYS) {
          return sendJson(res, 400, { error: "Invalid day index" });
        }
        if (!syllabus.SUBJ[subject]) return sendJson(res, 400, { error: "Invalid subject" });
        if (!title) return sendJson(res, 400, { error: "Task title is required" });
        const task = await db.addTask(dayIdx, subject, title);
        return sendJson(res, 201, { ok: true, task, state: await db.getState() });
      }

      if (pathname.startsWith("/api/tasks/") && (method === "PATCH" || method === "DELETE")) {
        const id = Number(pathname.slice("/api/tasks/".length));
        if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: "Invalid task id" });
        if (method === "PATCH") {
          const body = await readJsonBody(req);
          if (body.subject && !syllabus.SUBJ[body.subject]) return sendJson(res, 400, { error: "Invalid subject" });
          const task = await db.updateTask(id, body);
          if (!task) return sendJson(res, 404, { error: "Task not found" });
          return sendJson(res, 200, { ok: true, task, state: await db.getState() });
        }
        const deleted = await db.deleteTask(id);
        if (!deleted) return sendJson(res, 404, { error: "Task not found" });
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname === "/api/todos" && method === "POST") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim();
        if (!title) return sendJson(res, 400, { error: "To-Do title is required" });
        const subject = body.subject && (body.subject === "General" || syllabus.SUBJ[body.subject]) ? body.subject : "General";
        const todo = await db.addTodo({
          title,
          notes: body.notes || "",
          subject,
          priority: body.priority || "P2",
          dueDate: body.dueDate || "",
          subtasks: body.subtasks || []
        });
        return sendJson(res, 201, { ok: true, todo, state: await db.getState() });
      }

      if (pathname === "/api/todos/clear-completed" && method === "POST") {
        const cleared = await db.clearCompletedTodos();
        return sendJson(res, 200, { ok: true, cleared, state: await db.getState() });
      }

      if (pathname.startsWith("/api/todos/") && (method === "PATCH" || method === "DELETE")) {
        const id = Number(pathname.slice("/api/todos/".length));
        if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: "Invalid todo id" });
        if (method === "PATCH") {
          const body = await readJsonBody(req);
          if (body.subject && body.subject !== "General" && !syllabus.SUBJ[body.subject]) {
            return sendJson(res, 400, { error: "Invalid subject" });
          }
          const todo = await db.updateTodo(id, body);
          if (!todo) return sendJson(res, 404, { error: "To-Do not found" });
          return sendJson(res, 200, { ok: true, todo, state: await db.getState() });
        }
        const deleted = await db.deleteTodo(id);
        if (!deleted) return sendJson(res, 404, { error: "To-Do not found" });
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname === "/api/focus" && (method === "PUT" || method === "DELETE")) {
        if (method === "DELETE") {
          await db.setActiveFocus(null);
          return sendJson(res, 200, { ok: true, state: await db.getState() });
        }
        const body = await readJsonBody(req);
        const subject = body.subject && syllabus.SUBJ[body.subject] ? body.subject : "DS";
        const mode = ["pomo25", "pomo50", "stopwatch"].includes(body.mode) ? body.mode : "pomo25";
        const patch = {
          running: Boolean(body.running),
          mode,
          subject,
          taskNote: String(body.taskNote || "").trim().slice(0, 140),
          startedAt: body.running ? (body.startedAt || new Date().toISOString()) : null,
          accumulatedSec: Math.max(0, Math.floor(Number(body.accumulatedSec) || 0)),
          durationSec: Math.max(60, Math.floor(Number(body.durationSec) || (mode === "pomo50" ? 3000 : 1500)))
        };
        await db.setActiveFocus(patch);
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname === "/api/sessions" && method === "POST") {
        const body = await readJsonBody(req);
        const subject = String(body.subject || "DS");
        if (!syllabus.SUBJ[subject]) return sendJson(res, 400, { error: "Invalid subject" });
        const dayIdx = Number.isInteger(Number(body.dayIdx)) ? Number(body.dayIdx) : 0;
        const session = await db.addSession(subject, body.durationMin || 25, dayIdx, body.taskNote || "");
        return sendJson(res, 201, { ok: true, session, state: await db.getState() });
      }

      if (pathname === "/api/settings" && method === "PUT") {
        const body = await readJsonBody(req);
        await db.saveSettings(body);
        return sendJson(res, 200, { ok: true, state: await db.getState() });
      }

      if (pathname.startsWith("/api/")) {
        return sendJson(res, 404, { error: "API route not found" });
      }

      const reqPath = pathname === "/" ? "/index.html" : pathname;
      const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
      let filePath = path.join(publicDir, safeRel);
      if (!filePath.startsWith(publicDir)) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(publicDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      const content = fs.readFileSync(filePath);
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Content-Length": content.length
      });
      res.end(content);
    } catch (err) {
      if (err.message === "Invalid JSON" || err.message === "Payload too large") {
        return sendJson(res, 400, { error: err.message });
      }
      return sendJson(res, 500, { error: "Internal server error" });
    }
  };

  return { handler, db };
}

function createAppServer(options = {}) {
  const { handler, db } = createAppHandler(options);
  const server = http.createServer(handler);
  server.on("close", () => db.close());
  return { server, db };
}

module.exports = { createAppServer, createAppHandler };
