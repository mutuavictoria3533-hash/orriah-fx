# Orriah FX — Deriv-connected starter

This is the first working foundation for Orriah FX: a React/Vite frontend and a Cloudflare Worker backend implementing Deriv OAuth 2.0 Authorization Code + PKCE.

## Important
- This is Stage 1 (project foundation + OAuth connection), not a finished DBTraders-equivalent product.
- Real-money trading is NOT implemented or enabled.
- Never put Deriv access tokens, client secrets, or Cloudflare secrets in frontend code.
- Deriv's current OAuth guide says access tokens expire and does not issue refresh tokens. Users must reconnect when expired.
- Confirm that the exact callback URL below is whitelisted in your Deriv app settings.

## URLs
- Frontend: `https://orriah-tradind-bot-mutuavictoria3533-2746.vercel.app`
- Callback: `https://orriah-fx-api.mutuavictoria3533.workers.dev/oauth/callback`

## Backend setup (Cloudflare)
1. Create a KV namespace named `SESSIONS`.
2. Bind it to the Worker as `SESSIONS`.
3. Set Worker variables:
   - `DERIV_CLIENT_ID` = your Deriv App ID
   - `FRONTEND_URL` = `https://orriah-tradind-bot-mutuavictoria3533-2746.vercel.app`
   - `DERIV_REDIRECT_URI` = `https://orriah-fx-api.mutuavictoria3533.workers.dev/oauth/callback`
4. Set `SESSION_SECRET` as a Worker secret (generate a long random value).
5. Deploy the contents of `backend/` as a Cloudflare Worker.
6. In Deriv app settings, whitelist the callback URL exactly.

Example commands (from backend folder):
```bash
npx wrangler kv namespace create SESSIONS
# Put the returned namespace id into wrangler.toml
npx wrangler secret put SESSION_SECRET
npx wrangler deploy
```

## Frontend setup (Vercel)
1. Deploy the `frontend/` folder as a Vite project.
2. Set Vercel environment variable:
   - `VITE_API_BASE` = `https://orriah-fx-api.mutuavictoria3533.workers.dev`
3. Redeploy after setting the variable.

## Local frontend
```bash
cd frontend
npm install
npm run dev
```

## Test sequence
1. Open Orriah FX.
2. Select **Connect Deriv**.
3. Approve the requested `trade` permission on Deriv.
4. You should return to Orriah FX and see the connected session status.
5. Verify `/health` on the Worker returns `{ "status": "online", "app": "Orriah FX" }`.

## Security notes
- OAuth state and PKCE verifier are stored server-side in KV for the short authorization window.
- Access tokens are stored server-side in KV; browser receives only an HttpOnly session cookie.
- Cookie is Secure, HttpOnly, SameSite=Lax.
- Configure CORS to the exact frontend origin only.
- Add rate limiting, monitoring, and account ownership checks before public launch.
