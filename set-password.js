"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { hashPassword } = require("./auth");

const password = process.argv[2];
if (!password) {
  console.error("Usage: node set-password.js <password>");
  process.exit(1);
}

const passwordHash = hashPassword(password);
const sessionSecret = crypto.createHmac("sha256", "finals-tracker-session").update(passwordHash).digest("hex");
const outPath = path.join(__dirname, "auth.json");

fs.writeFileSync(outPath, JSON.stringify({ passwordHash, sessionSecret }, null, 2) + "\n", "utf8");
console.log("Saved salted scrypt password hash to auth.json");
