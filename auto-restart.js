"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = __dirname;
const ENV_FILE = path.join(ROOT, ".env");
const RESTART_DELAY = 2000;
const ENV_CHECK = 1000;

let child = null;
let stopping = false;
let restarting = false;
let timer = null;
let envSignature = getEnvSignature();

function log(msg) {
  console.log(`[PANCAA V4.6] ${msg}`);
}

function getEnvSignature() {
  try {
    const s = fs.statSync(ENV_FILE);
    return `${s.size}:${s.mtimeMs}`;
  } catch (_) {
    return "MISSING";
  }
}

function startApp() {
  if (stopping) return;
  restarting = false;
  log("🚀 Menjalankan npm start...");

  child = spawn("npm", ["start"], {
    cwd: ROOT,
    shell: true,
    stdio: "inherit",
    env: { ...process.env }
  });

  child.on("error", (err) => {
    child = null;
    log(`❌ Gagal menjalankan npm start: ${err.message}`);
    scheduleRestart();
  });

  child.on("exit", (code, signal) => {
    child = null;
    if (stopping) return;
    log(`⚠️ npm start berhenti (code=${code ?? "null"}, signal=${signal ?? "null"}).`);
    scheduleRestart();
  });
}

function scheduleRestart() {
  if (stopping || timer) return;
  timer = setTimeout(() => {
    timer = null;
    startApp();
  }, RESTART_DELAY);
}

function restart(reason) {
  if (stopping || restarting) return;
  restarting = true;
  log(`🔄 Restart: ${reason}`);

  if (!child) {
    setTimeout(startApp, RESTART_DELAY);
    return;
  }

  try { child.kill("SIGTERM"); } catch (_) {}
  setTimeout(() => {
    if (restarting && child) {
      try { child.kill("SIGKILL"); } catch (_) {}
    }
  }, 5000);
}

setInterval(() => {
  const current = getEnvSignature();
  if (current !== envSignature) {
    envSignature = current;
    restart("file .env berubah");
  }
}, ENV_CHECK);

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  if (timer) clearTimeout(timer);
  log(`🛑 ${signal} diterima.`);
  if (child) {
    try { child.kill("SIGTERM"); } catch (_) {}
  }
  setTimeout(() => process.exit(0), 1500);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

log("========================================");
log(" PANCAA CODINGG V4.6");
log(" AUTO RESTART + AUTO .ENV RELOAD");
log("========================================");
startApp();
