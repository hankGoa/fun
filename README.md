# FunDin AI — Cloudflare private script-to-images website

## What this deploys
- Private password-protected website.
- Paste a complete Hindi/English/Hinglish script directly.
- Cloudflare Workers AI creates slide outlines and attempts one generated background image per slide.
- Browser overlays exact script-derived text on a branded 1920×1080 slide.
- Individual PNG downloads and ZIP export.

## Zero mandatory spend
This project uses Cloudflare Workers + Workers AI. Cloudflare Workers AI has account-level free daily allocation/limits which can change; generation stops or errors when quotas are exhausted. A Cloudflare account and an enabled Workers AI plan/billing setup may be required. No paid third-party AI API key is used. This is not a promise of unlimited free generation.

## Deploy
1. Create a **private** GitHub repository named `fundin-ai`.
2. Upload all project files preserving `src/worker.js`, `public/index.html`, `wrangler.toml`, `package.json`.
3. Install Node.js LTS locally.
4. In the repository folder run `npm install`.
5. Login: `npx wrangler login`.
6. Set private access password:
   `npx wrangler secret put APP_PASSWORD`
   Enter a long unique password when prompted.
7. Set session signing secret:
   `npx wrangler secret put SESSION_SECRET`
   Enter a different long random secret.
8. Deploy: `npm run deploy`.
9. The command prints the `workers.dev` URL. Open it and sign in with the APP_PASSWORD.

## Enable Workers AI
In Cloudflare Dashboard, open Workers & Pages → AI → Workers AI and enable it for the account. The `AI` binding is configured in `wrangler.toml`. Check the current model availability and free allocation for your account/region before high-volume use.

## Security
- Keep the GitHub repository private.
- Never commit `.dev.vars`, secrets, passwords, API tokens or account IDs.
- APP_PASSWORD is stored as a Cloudflare Worker secret.
- Session cookie is HttpOnly, Secure, SameSite=Strict and expires after seven days.
- The site is private by password, not restricted to a named Cloudflare Access identity. For stronger identity-based access, put Cloudflare Access in front of the Worker.

## Limitations / important
- AI-generated financial text may be imperfect. The model is instructed to preserve source figures, but always review every slide before publication.
- Flux image generation can fail on quota/model availability; slides still render with branded background.
- The website loads JSZip from cdnjs only when the ZIP button is pressed. For fully offline asset bundling, add JSZip to the build and serve locally.
- Current browser rendering uses canvas text. Hindi glyph rendering depends on the user's browser fonts; use a system with Noto Sans Devanagari installed for best output.
- This project does not fetch live market data or fact-check script claims.
