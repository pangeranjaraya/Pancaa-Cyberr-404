# Panca Codingg V8.5 Premium — Public Internet Deployment

V8.5 keeps the V8.0 frontend/plugins and upgrades the server configuration for public hosting.

## Important
`127.0.0.1` is only for the same device. For users anywhere on the internet, run this project on an internet-reachable server (VPS/hosting) and point your domain DNS to that server.

The application listens on `0.0.0.0`, while HTTPS should be terminated by your hosting provider or a reverse proxy such as Caddy/Nginx.

## Domain requested
The project is preconfigured for:
`https://PancaCyberr404.my.id`

This does NOT register the domain or change DNS. You must own/control the domain and point its DNS record to the server where V8.5 runs.

## OAuth callback URLs
GitHub:
`https://PancaCyberr404.my.id/auth/github/callback`

Spotify:
`https://PancaCyberr404.my.id/auth/spotify/callback`

These exact callback URLs must also be registered in the corresponding provider dashboards.

## Start
```bash
npm install
npm start
```

For first run, `setup-v8.5.js` creates `config/local.json` with the public URL and OAuth settings.

## Health check
After deployment:
`https://PancaCyberr404.my.id/api/health`

It should return JSON with `ok: true` and version `8.5.0`.

## HTTPS
Do not hard-code an HTTPS certificate into Express for normal hosting. Let the VPS/hosting reverse proxy or managed platform handle TLS. Express receives the original HTTPS scheme through the trusted proxy setting.
