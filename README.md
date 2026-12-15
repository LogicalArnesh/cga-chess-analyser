# CGA Chess Studio

A responsive chess analysis workspace built by **Arnesh**. CGA combines a clear, touch-friendly chessboard with local Stockfish analysis, move review, and a personal game archive.

## Highlights

- **Readable chessboard:** crisp SVG chess pieces, high-contrast board themes, legal-move hints, last-move highlights, coordinate labels, and engine arrows.
- **Natural board controls:** click/tap or drag pieces, choose a promotion piece, flip the board, undo, redo, and enter moves in SAN or UCI notation.
- **Local Stockfish 19 analysis:** choose Lite (about 1.7 MB) for fast startup or Full (about 94 MB) for the larger neural network. Both run as single-threaded WebAssembly workers, and Full is downloaded only after you select it.
- **Candidate lines:** configurable MultiPV lines, live evaluation, depth display, and best-move arrows.
- **Move labels:** Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder, and Missed Win have distinct icons in the move explorer and report. These are CGA engine-based heuristics, not official Chess.com classifications.
- **AI Chess Coach:** an optional language-model assistant explains the current FEN, selected move, and validated Stockfish line. AI requests are sent only after you press Ask and may incur AI Gateway usage charges.
- **Chess.com imports:** paste a Chess.com PGN, upload `.pgn` / `.txt` files, or paste a public monthly archive API URL (`https://api.chess.com/pub/player/USERNAME/games/YYYY/MM/pgn`). Bulk monthly PGNs are split into games so you can choose the game to review. Non-standard variants such as Chess960 are labelled in the picker and rejected clearly; CGA currently analyses standard chess only.
- **Save and revisit:** save ordinary board sessions and analysed games to the browser's local game library; reopen or delete saved games. Saving from a move-review screen preserves the complete analysed game.
- **FEN positions:** paste a Chess.com FEN or upload a `.fen` file to load and evaluate a single position with Stockfish. FEN describes one position, not the move history, so full-game move classifications and accuracy require PGN.
- **Annotated PGN handling:** clock/evaluation comments and user comments are ignored for move replay, and side variations are removed from the parser input so the main line can be analysed. The original PGN text is retained in the saved report/export.
- **Exports:** download the current game as PGN, current position as FEN, game data as JSON, or an analysed report as PDF / annotated PGN.
- **Appearance settings:** tournament green, classic brown, ocean blue, and violet boards; classic, bold, and minimal piece outlines.
- **Responsive layout:** desktop three-column workspace with an adaptive tablet and phone layout.

The public Chess.com archive importer is served by `api/chess-com-archive.ts`. It only accepts the official `api.chess.com` monthly PGN path and fetches the archive server-side; it does not accept arbitrary URLs.

## Run locally

Use Node.js 22 or later.

~~~bash
npm install
npm run dev
~~~

The postinstall script copies both the Stockfish 19 Lite and Full single-threaded JavaScript and WebAssembly files from the pinned npm package into `public/`. The Full engine is a separate static asset and is not downloaded by visitors until they select it in Studio settings.

## Production build

~~~bash
npm run build
npm run preview
~~~

The build script runs the TypeScript project build before Vite creates the production bundle.

The AI Coach uses the Vercel AI SDK and AI Gateway (`openai/gpt-5.6-terra` by default). Vercel deployments can authenticate through project OIDC; local development requires `AI_GATEWAY_API_KEY`. Set `AI_CHESS_MODEL` to choose a different supported Gateway model. Keep all credentials on the server; never add them to browser environment variables.

## Saved data and privacy

Saved games, saved analyses, and preferences are stored in this browser using localStorage. They are not synced to a server or automatically shared between devices. Export PGN / JSON / PDF files to keep a separate copy. Clearing this browser's site data can remove locally saved games.

## Engine notes

CGA uses the `stockfish` npm package, pinned to version `19.0.2`. The default `stockfish-19-lite-single` build is about 1.7 MB. The optional `stockfish-19-single` Full build is about 94 MB and uses the larger neural network for stronger analysis. Both are single-threaded, so neither requires cross-origin isolation headers or `SharedArrayBuffer`. Full is downloaded only when selected and is cached by the browser. CI checks that all four engine assets exist and that the Full WASM file is within the deployment size budget.

The Stockfish engine is a separate third-party component under **GPL-3.0**. Its licence and attribution are documented in THIRD_PARTY_NOTICES.md. The CGA application code remains under the repository's MIT licence.

## Credits

**CGA Chess Studio — Developed by Arnesh.**


## Crystal Blue premium studio

- Crystal-blue marbled board tiles and matching deep-ocean interface surfaces inspired by the supplied board reference.
- A redesigned multi-page PDF report: game overview, side-by-side accuracy and average CPL, move-quality counts, key moments, fair-play context and a complete move-by-move table.
- A complete move table inside the app. Select any move to navigate the board to that position.
- AI provider configuration for Gemini, OpenAI, OrcaRouter, OpenRouter and Groq. Each key can be validated against the provider model endpoint, its model list loaded, and its priority moved up/down. Failed requests cascade to the next validated provider.
- Provider keys are kept in application memory only and are not persisted in localStorage. Reloading the page clears them. Keys auto-validate and discover models on leaving the input field; the same fallback list powers the Coach and AI-written full-game report.
- Email delivery through server-wide SMTP using either Nexora or NEXUS AI environment-variable names, with an optional server-side Resend fallback. Reports are sent from the configured CGA sender with the branded PDF attached.
- Fair-play context compares the recorded game moves with the Stockfish top line. It is a review signal only: a single PGN cannot establish cheating or intent. Clock times, multiple games and platform-side evidence are not available to a standalone PGN analysis.
- Reports and app chrome include CGA Chess Studio / CGA Analyser by Arnesh copyright attribution.

### AI provider and email setup

Open **Settings → AI providers**. Add any providers you want to use; CGA validates each key and loads chat models when you leave the key field. Choose a model and arrange fallback priority. The same validated providers power the AI Chess Coach and the optional written game report. Keys are never written to browser storage.

For email, add the new sender address and App Password to the CGA Vercel project as server-side environment variables, then redeploy. Open **Email report**, run **Check SMTP / email connection**, enter the recipient and send. The app never asks visitors to enter an SMTP password; the same server sender is used for all users.

AI provider and email API requests are external and may incur provider charges. CGA does not bundle or provide these third-party API accounts.

### Fair-play interpretation

CGA reports top-engine-move alignment as a transparent statistic per player, including the number of moves in the sample. It deliberately does not output a cheating probability or label a player as a cheater. Engine match rate and accuracy alone are not proof of misconduct.


## Clock-aware and live move review

CGA reads the mainline PGN clock annotations \`[%clk]\` (remaining clock), \`[%emt]\` (elapsed move time), and an optional \`[%timestamp]\`. Where a PGN includes a TimeControl header, CGA estimates elapsed move time from consecutive clock values and the time increment. Side-variation annotations are ignored so the clock data remains aligned to the played mainline. Absolute timestamps are shown only when present in the source PGN; CGA does not invent them.

When moves are made directly on the board, CGA captures the current Stockfish evaluation/top line, then waits for Stockfish to evaluate the resulting position before assigning a live move-quality label. The move explorer keeps the played SAN and review status; the destination square can show its label. The live labels reuse CGA's heuristics and are not official Chess.com labels. Book/Brilliant/Great labels are not inferred without the underlying evidence needed for those categories.

**Full Stockfish 19 is now the default** for new installs. Existing installs still using the old default Lite setting migrate to Full once; a later explicit selection of Lite is preserved. First Full startup downloads the larger neural-network build and may take longer.

## Server-wide report email

CGA uses Nodemailer SMTP, matching the variable names of Nexora and NEXUS AI. Configure these on the CGA project in Vercel → Settings → Environment Variables (Production; Preview too if needed), then redeploy.

Nexora naming:
- \`NEXORA_SMTP_HOST\`
- \`NEXORA_SMTP_PORT\` (465 or 587)
- \`NEXORA_SMTP_USER\`
- \`NEXORA_SMTP_PASSWORD\`
- \`NEXORA_SMTP_SECURE\` (\`true\` for 465; \`false\` for 587)
- \`NEXORA_EMAIL_FROM\`

NEXUS AI naming:
- \`SMTP_HOST\`
- \`SMTP_PORT\`
- \`SMTP_SECURE\`
- \`SMTP_USER\`
- \`SMTP_APP_PASSWORD\`
- \`EMAIL_FROM\`

For Gmail, use an App Password rather than the regular account password. The SMTP check runs Nodemailer's \`transporter.verify()\` and sends no email. Optional \`RESEND_API_KEY\` and a server-configured sender can be used as a fallback. Do not enter SMTP secrets in the browser, commit them to GitHub, or send them in chat. CGA's email API has a basic per-instance rate limit; add authentication or abuse protection before exposing reports to a large anonymous audience.


## NEXUS shared encrypted provider-key vault

CGA uses the existing NEXUS Platform Turso/libSQL database **only as storage**. CGA does not require a NEXUS user account, email, password, or paid NEXUS plan.

The CGA admin unlock is separate from NEXUS identity. Set a server-only `CGA_ADMIN_PASSWORD` (at least 16 characters) in the `cgaproduction` Vercel project. The app exchanges it for a short-lived, HttpOnly, Secure, SameSite admin cookie. The password itself is never stored in the database or returned to the browser. Admin unlock attempts are rate-limited.

The shared `cga_provider_keys` table stores independent records for each provider key. There is no one-key-per-provider constraint: multiple Gemini, OpenAI, OrcaRouter, OpenRouter, and Groq keys can be added, individually labelled, ordered, enabled, and removed. Each key is encrypted server-side using the NEXUS-compatible AES-256-GCM format. The browser receives metadata only; plaintext keys are decrypted inside server functions when an authorized AI request uses them.

CGA's AI Coach and written game report use the shared key list in fallback order. The shared vault is admin-only; stored keys are not made available to anonymous visitors. Temporary keys can still be validated and used in the current tab without being saved. External provider usage remains subject to each provider's own pricing, quotas, and terms.

Configure these server-only variables on the **cgaproduction Vercel project** (Production; add Preview/Development too when needed):

- `TURSO_DATABASE_URL` — same NEXUS database URL as the `nexusai` project.
- `TURSO_AUTH_TOKEN` — copy the sensitive token directly from NEXUS Vercel settings. Never paste it into chat or commit it.
- `SECRETS_ENCRYPTION_KEY` — same NEXUS encryption secret, so CGA can encrypt/decrypt secrets using the NEXUS-compatible format.
- `CGA_ADMIN_PASSWORD` — a new CGA-only admin passcode of at least 16 characters. Do not reuse your NEXUS password.

CGA creates the `cga_provider_keys` table and indexes automatically on the first successful database request. It does not read or modify NEXUS user sessions or the NEXUS `user_api_keys` table.

**Stockfish startup recovery:** Full remains the default. If the Full worker fails to initialise within its startup window, the app switches to Lite automatically so the board can still analyse positions. PGN game review also retries with Lite and records the engine actually used in the report.
