// Vercel adapter: runs the same request handler as server.js inside a serverless function.
// Records are kept in /tmp, so they last only as long as the function instance: fine for a demo, not for real data.
import { createApp } from "../server.js";

let app;
export default function handler(req, res) {
  if (!app) app = createApp({ ...process.env, DATA_DIR: "/tmp/ashabol-data", LOG_QUIET: process.env.LOG_QUIET || "1" });
  app.server.emit("request", req, res);
}
