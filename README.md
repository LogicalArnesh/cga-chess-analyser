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
- Provider keys are kept in application memory only and are not persisted in localStorage. Reloading the page clears them. Provider APIs may charge for usage.
- Email delivery through Resend: validate the Resend key, use a sender address on a verified domain, enter a recipient and send the branded PDF as an attachment.
- Fair-play context compares the recorded game moves with the Stockfish top line. It is a review signal only: a single PGN cannot establish cheating or intent. Clock times, multiple games and platform-side evidence are not available to a standalone PGN analysis.
- Reports and app chrome include CGA Chess Studio / CGA Analyser by Arnesh copyright attribution.

### AI provider and email setup

Open **Settings → AI providers**. Add any providers you want to use, press **Test & load models**, choose a model returned by the provider, and arrange the fallback order. Only successful, validated entries are sent to the coach endpoint. Keys are never stored in browser storage.

For email, open the report's **Email report** panel. Use a Resend API key and an address belonging to a verified Resend domain. Verify the key, enter the recipient and send. The API key remains only in memory in the browser. Email delivery requires a configured, verified sender domain.

AI provider and email API requests are external and may incur provider charges. CGA does not bundle or provide these third-party API accounts.

### Fair-play interpretation

CGA reports top-engine-move alignment as a transparent statistic per player, including the number of moves in the sample. It deliberately does not output a cheating probability or label a player as a cheater. Engine match rate and accuracy alone are not proof of misconduct.
