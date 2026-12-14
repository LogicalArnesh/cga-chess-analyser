# CGA — Chess Game Analyser

Stockfish analysis for phone and desktop: live **green best-move arrows**, accuracy, classifications, player names, and PDF/PGN/JSON export.

## Features

- Live Stockfish MultiPV with **SVG arrows** on the board
- Drag/tap pieces or type SAN/UCI (`e4`, `Nf3`, `e2e4`)
- Full-game PGN analysis (Chess.com paste/upload)
- Accuracy %, average CPL, brilliant / great / blunder counts
- Player names (White / Black) saved for reports
- Download **PGN**, **JSON**, and **PDF** report
- Undo/Redo history so positions do not snap back
- Optional AI API key field (stored only in your browser)
- Data stored in **localStorage** (no server database required)

## Run

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## License

MIT
