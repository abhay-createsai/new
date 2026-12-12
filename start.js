"use strict";

const { createAppServer } = require("./app-server");

const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || "0.0.0.0";
const { server } = createAppServer();

server.listen(PORT, HOST, () => {
  console.log(`Finals Tracker running at http://${HOST}:${PORT}`);
});
