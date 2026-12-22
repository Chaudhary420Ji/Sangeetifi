# Sangeetifi Auto-Update & Deployment Rule
Whenever the user requests any code change, bug fix, or new feature in future turns:
1. Keep `VITE_API_BASE_URL=https://sangeetifi-engine.onrender.com` baked into the frontend production build.
2. After finishing changes, run `npm run build` and redeploy the frontend (`dist/`) to Cloudflare Workers (`sangeetifi.baniyabinner.workers.dev`).
3. Commit and push all changes (both frontend and `server/`) to GitHub (`origin main`) so Render (`sangeetifi-engine.onrender.com`) automatically rebuilds and updates the backend.
4. Confirm once both the Cloudflare redeploy and GitHub push are complete.
