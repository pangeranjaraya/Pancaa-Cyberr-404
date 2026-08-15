const express = require("express");
const crypto = require("crypto");
const qs = require("querystring");
const config = require("./spotify-config");
const router = express.Router();

// V8.0: Spotify OAuth memakai express-session yang sama dengan GitHub.
// Ini mencegah state hilang karena cookie/session terpisah dari session utama.
function spotifySession(req) {
  req.session.spotify = req.session.spotify || {};
  return req.session.spotify;
}

function basic() {
  return "Basic " + Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
}

function configured() {
  return Boolean(config.clientId && config.clientSecret && !String(config.clientSecret).startsWith("ISI_"));
}

router.get("/auth/spotify", (req, res) => {
  if (!configured()) {
    return res.status(503).send("Spotify OAuth belum dikonfigurasi. Jalankan npm start/setup lalu isi Spotify Client Secret.");
  }

  const state = crypto.randomBytes(32).toString("hex");
  const s = spotifySession(req);
  s.oauthState = state;
  s.startedAt = Date.now();
  // Bersihkan token lama ketika memulai authorization baru.
  delete s.accessToken;
  delete s.refreshToken;
  delete s.expiresAt;

  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: config.redirectUri,
    scope: config.scopes,
    state
  });

  req.session.save(err => {
    if (err) {
      console.error("Spotify OAuth session save error:", err);
      return res.status(500).send("Gagal menyimpan session Spotify. Silakan coba lagi.");
    }
    res.redirect("https://accounts.spotify.com/authorize?" + params.toString());
  });
});

router.get("/auth/spotify/callback", async (req, res) => {
  try {
    const s = spotifySession(req);
    const returnedState = String(req.query.state || "");

    if (req.query.error) {
      delete s.oauthState;
      await new Promise(resolve => req.session.save(() => resolve()));
      return res.redirect("/?spotify=cancelled#music");
    }

    if (!req.query.code || !returnedState || returnedState !== s.oauthState) {
      console.warn("Spotify OAuth state mismatch", {
        hasSessionState: !!s.oauthState,
        hasQueryState: !!returnedState
      });
      return res.status(400).send(`
        <html><head><meta charset="utf-8"><title>Spotify OAuth</title></head>
        <body style="font-family:Arial;background:#090b12;color:#fff;display:grid;place-items:center;min-height:100vh">
          <div style="max-width:520px;padding:28px;border:1px solid #333;border-radius:18px;background:#111522">
            <h2>Spotify OAuth belum valid</h2>
            <p>Callback Spotify hanya valid setelah kamu memulai login dari website.</p>
            <p>Jangan membuka URL <code>/auth/spotify/callback</code> secara manual.</p>
            <a href="/auth/spotify" style="color:#8ab4ff">Mulai Login Spotify lagi</a>
          </div>
        </body></html>`);
    }

    delete s.oauthState;

    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: basic(),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: qs.stringify({
        grant_type: "authorization_code",
        code: req.query.code,
        redirect_uri: config.redirectUri
      })
    });

    const d = await r.json();
    if (!r.ok) {
      console.error("Spotify token exchange:", d);
      return res.status(400).send("Login Spotify gagal: " + (d.error_description || d.error || "Token tidak diterima."));
    }

    s.accessToken = d.access_token;
    s.refreshToken = d.refresh_token || s.refreshToken;
    s.expiresAt = Date.now() + Number(d.expires_in || 3600) * 1000;
    s.connectedAt = new Date().toISOString();

    await new Promise((resolve, reject) => req.session.save(err => err ? reject(err) : resolve()));

    // Selalu kembali ke halaman utama yang sudah memakai stylesheet/scripts.
    res.redirect("/?spotify=connected#music");
  } catch (e) {
    console.error("Spotify OAuth callback:", e);
    res.status(500).send("Login Spotify gagal: " + e.message);
  }
});

async function token(req) {
  const s = req.session.spotify;
  if (!s) return null;
  if (s.accessToken && Date.now() < Number(s.expiresAt || 0) - 60000) return s.accessToken;
  if (!s.refreshToken) return null;

  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: basic(),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: qs.stringify({ grant_type: "refresh_token", refresh_token: s.refreshToken })
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error_description || d.error || "Token refresh failed");
  s.accessToken = d.access_token;
  s.expiresAt = Date.now() + Number(d.expires_in || 3600) * 1000;
  if (d.refresh_token) s.refreshToken = d.refresh_token;
  await new Promise(resolve => req.session.save(() => resolve()));
  return s.accessToken;
}

async function api(req, res, endpoint, opt = {}) {
  try {
    const t = await token(req);
    if (!t) return res.status(401).json({ error: "Spotify login diperlukan" });
    const r = await fetch("https://api.spotify.com/v1/" + endpoint, {
      ...opt,
      headers: { Authorization: `Bearer ${t}`, ...(opt.headers || {}) }
    });
    const d = await r.json().catch(() => ({}));
    res.status(r.status).json(d);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

router.get("/api/spotify/status", (req, res) => {
  const s = req.session.spotify;
  res.json({ connected: !!(s?.accessToken || s?.refreshToken), connectedAt: s?.connectedAt || null });
});
router.get("/api/spotify/token", async (req, res) => {
  try {
    const t = await token(req);
    if (!t) return res.status(401).json({ error: "Spotify login diperlukan" });
    res.json({ access_token: t });
  } catch (e) {
    res.status(401).json({ error: e.message });
  }
});
router.post("/api/spotify/logout", async (req, res) => {
  delete req.session.spotify;
  await new Promise(resolve => req.session.save(() => resolve()));
  res.json({ ok: true });
});
router.get("/api/spotify/search", (req, res) => api(req, res, `search?type=track&limit=20&q=${encodeURIComponent(String(req.query.q || ""))}`));
router.get("/api/spotify/top-tracks", (req, res) => {
  const range = ["short_term", "medium_term", "long_term"].includes(req.query.time_range) ? req.query.time_range : "long_term";
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  return api(req, res, `me/top/tracks?time_range=${range}&limit=${limit}`);
});
router.get("/api/spotify/audio-features/:id", (req, res) => api(req, res, `audio-features/${encodeURIComponent(req.params.id)}`));
router.get("/api/spotify/me", (req, res) => api(req, res, "me"));
router.put("/api/spotify/player/play", (req, res) => api(req, res, `me/player/play${req.query.device_id ? `?device_id=${encodeURIComponent(req.query.device_id)}` : ""}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body || {}) }));
router.put("/api/spotify/player/pause", (req, res) => api(req, res, "me/player/pause", { method: "PUT" }));
router.post("/api/spotify/player/next", (req, res) => api(req, res, "me/player/next", { method: "POST" }));
router.post("/api/spotify/player/previous", (req, res) => api(req, res, "me/player/previous", { method: "POST" }));

module.exports = router;
