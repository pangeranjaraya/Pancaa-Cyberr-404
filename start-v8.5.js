const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
require('dotenv').config();

const configFile = path.join(__dirname, 'config', 'local.json');

function loadLocalConfig() {
  try {
    if (!fs.existsSync(configFile)) return;
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    for (const [key, value] of Object.entries(cfg)) {
      if (process.env[key] === undefined && value !== undefined && value !== null && String(value) !== '') {
        process.env[key] = String(value);
      }
    }
  } catch (err) {
    console.warn('⚠️ config/local.json tidak dapat dibaca:', err.message);
  }
}

function start() {
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    stdio: 'inherit',
    env: process.env
  });
  child.on('exit', code => process.exit(code ?? 0));
}

loadLocalConfig();

if (!process.env.SESSION_SECRET || !process.env.GITHUB_CLIENT_SECRET || !process.env.SPOTIFY_CLIENT_SECRET) {
  console.log('\n⚙️ Konfigurasi V8.5 belum lengkap. Menjalankan setup-v8.5.js...\n');
  const setup = spawn(process.execPath, [path.join(__dirname, 'setup-v8.5.js')], {
    stdio: 'inherit',
    env: process.env
  });
  setup.on('exit', code => {
    if (code !== 0) process.exit(code ?? 1);
    start();
  });
} else {
  start();
}
