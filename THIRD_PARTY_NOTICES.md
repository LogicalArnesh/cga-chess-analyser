# Third-party notices

## Stockfish.js 19.0.2

CGA Chess Studio bundles the **Stockfish 19 lite single-threaded WebAssembly engine** from the npm package **stockfish@19.0.2**.

- Project: https://github.com/nmrugg/stockfish.js
- Package: https://www.npmjs.com/package/stockfish
- Version: 19.0.2
- Engine assets: **stockfish-19-lite-single.js** and **stockfish-19-lite-single.wasm**
- Licence: GNU General Public License, version 3.0 (GPL-3.0)

The postinstall script copies the engine's Copying.txt licence into public/STOCKFISH-GPL-3.0.txt when installing dependencies. The engine is distributed under its own licence; it is not relicensed under the CGA repository's MIT licence. Refer to the upstream project and the included licence text for the applicable terms.

## Other dependencies

CGA also uses React, React DOM, Vite, TypeScript, and chess.js. Refer to their respective package metadata for their licence terms.
