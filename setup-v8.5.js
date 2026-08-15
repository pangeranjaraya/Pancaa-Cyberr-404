const fs = require('fs');
const path = require('path');
const readline = require('readline');
const crypto = require('crypto');

const dir = path.join(__dirname, 'config');
const file = path.join(dir, 'local.json');
fs.mkdirSync(dir, { recursive: true });

function ask(question, fallback = '') {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, answer => {
      rl.close();
      resolve(answer.trim() || fallback);
    });
  });
}

function askHidden(question, fallback = '') {
  return new Promise(resolve => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode?.(true);
    stdin.resume();
    const onData = chunk => {
      const c = chunk.toString();
      if (c === '\u0003') process.exit(130);
      if (c === '\r' || c === '\n') {
        stdin.setRawMode?.(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(value || fallback);
        return;
      }
      if (c === '\u007f') value = value.slice(0, -1);
      else value += c;
    };
    stdin.on('data', onData);
  });
}

(async () => {
  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║       PANCA CODINGG V8.5 PREMIUM         ║');
  console.log('║       PUBLIC INTERNET SERVER SETUP       ║');
  console.log('╚══════════════════════════════════════════╝\n');

  let old = {};
  try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}

  const appUrl = await ask(
    'Public URL (contoh https://PancaCyberr404.my.id): ',
    old.APP_URL || 'http://127.0.0.1:3000'
  );
  const githubId = await ask('GitHub Client ID: ', old.GITHUB_CLIENT_ID || '');
  const githubSecret = await askHidden('GitHub Client Secret: ', old.GITHUB_CLIENT_SECRET || '');
  const spotifyId = await ask('Spotify Client ID: ', old.SPOTIFY_CLIENT_ID || '');
  const spotifySecret = await askHidden('Spotify Client Secret: ', old.SPOTIFY_CLIENT_SECRET || '');
  const sessionSecret = old.SESSION_SECRET || crypto.randomBytes(48).toString('hex');
  const callbackBase = appUrl.replace(/\/$/, '');

  const cfg = {
    ...old,
    NODE_ENV: old.NODE_ENV || 'production',
    PORT: old.PORT || '3000',
    APP_URL: callbackBase,
    PUBLIC_URL: callbackBase,
    SESSION_SECRET: sessionSecret,
    GITHUB_CLIENT_ID: githubId,
    GITHUB_CLIENT_SECRET: githubSecret,
    GITHUB_CALLBACK_URL: `${callbackBase}/auth/github/callback`,
    SPOTIFY_CLIENT_ID: spotifyId,
    SPOTIFY_CLIENT_SECRET: spotifySecret,
    SPOTIFY_REDIRECT_URI: `${callbackBase}/auth/spotify/callback`
  };

  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  console.log('\n✓ V8.5 config tersimpan di config/local.json');
  console.log(`✓ Public URL: ${cfg.APP_URL}`);
  console.log(`✓ GitHub callback: ${cfg.GITHUB_CALLBACK_URL}`);
  console.log(`✓ Spotify callback: ${cfg.SPOTIFY_REDIRECT_URI}`);
  console.log('\nJalankan kembali: npm start\n');
})().catch(err => {
  console.error('Setup gagal:', err);
  process.exit(1);
});
