"use strict";

const { createAppHandler } = require("../app-server");

let cached = null;

module.exports = async function vercelHandler(req, res) {
  if (!cached) {
    cached = createAppHandler();
  }
  return cached.handler(req, res);
};
