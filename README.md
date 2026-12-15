# CGA Chess Studio

A responsive chess analysis workspace built by **Arnesh**. CGA combines a clear, touch-friendly chessboard with local Stockfish analysis, move review, and a personal game archive.

## Highlights

- **Readable chessboard:** crisp SVG chess pieces, high-contrast board themes, legal-move hints, last-move highlights, coordinate labels, and engine arrows.
- **Natural board controls:** click/tap or drag pieces, choose a promotion piece, flip the board, undo, redo, and enter moves in SAN or UCI notation.
- **Local Stockfish 19 analysis:** single-threaded lite WebAssembly engine in a Web Worker. The engine assets are bundled with the app; no external engine CDN is required at runtime.
- **Candidate lines:** configurable MultiPV lines, live evaluation, depth display, and best-move arrows.
- **Move labels:** Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder, and Missed Win have distinct icons in the move explorer and report. These are CGA engine-based heuristics, not official Chess.com classifications.
- **AI Chess Coach:** an optional language-model assistant explains the current FEN, selected move, and validated Stockfish line. AI requests are sent only after you press Ask and may incur AI Gateway usage charges.
- **Chess.com imports:** paste a Chess.com PGN, upload `.pgn` / `.txt` files, or paste a public monthly archive API URL (`https://api.chess.com/pub/player/USERNAME/games/YYYY/MM/pgn`). Bulk monthly PGNs are split into games so you can choose the game to review.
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

The postinstall script copies the Stockfish 19 lite single-threaded JavaScript and WebAssembly files from the installed package into public/. Vite serves and builds those files with the app.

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

CGA uses the stockfish npm package, version 19.0.2, and copies the stockfish-19-lite-single build into the public assets folder. The lite build is intentionally much smaller and easier to deploy than the full engine; its evaluation strength is lower than the full Stockfish build. The single-threaded engine does not require cross-origin isolation headers.

The Stockfish engine is a separate third-party component under **GPL-3.0**. Its licence and attribution are documented in THIRD_PARTY_NOTICES.md. The CGA application code remains under the repository's MIT licence.

## Credits

**CGA Chess Studio — Developed by Arnesh.**
