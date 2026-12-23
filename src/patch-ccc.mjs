import { readFileSync, writeFileSync } from 'node:fs'

const path = new URL('./App.tsx', import.meta.url)
let app = readFileSync(path, 'utf8')

const oldEngine = `            <div className="cga-engine-main">
              <div>
                <div className="cga-engine-eval">{evalText}</div>
                <div className="cga-engine-caption">WHITE ADVANTAGE</div>
              </div>
              <div className="cga-engine-depth">
                <strong>{lines[0]?.depth || settings.engineDepth}</strong>
                <small>DEPTH</small>
              </div>
            </div>
            <div className="cga-engine-bar"><i style={{ width: evalBar + '%' }} /></div>
            <div className="cga-engine-subline">
              <span><i className="cga-live-dot" /> Stockfish 19 {settings.engineBuild === 'full' ? 'Full · single-thread' : 'Lite · single-thread'}</span>
              <span>{analysing ? 'Thinking…' : ready ? 'Ready' : settings.engineBuild === 'full' ? 'Loading ~94 MB…' : 'Starting'}</span>
            </div>`

const newEngine = `            <div className="cga-ccc-engines" aria-label="Engine evaluations">
              <article className="cga-ccc-engine-card is-primary">
                <div className="cga-ccc-engine-meta">
                  <strong>Stockfish</strong>
                  <span>#1 · best line</span>
                </div>
                <div className="cga-ccc-engine-eval">{evalText}</div>
                <div className="cga-ccc-engine-foot">
                  <span>d{lines[0]?.depth || settings.engineDepth}</span>
                  <span>{analysing ? 'Searching…' : ready ? 'Ready' : 'Loading…'}</span>
                </div>
              </article>
              <article className="cga-ccc-engine-card is-secondary">
                <div className="cga-ccc-engine-meta">
                  <strong>Stockfish</strong>
                  <span>#2 · alternative</span>
                </div>
                <div className="cga-ccc-engine-eval">{linesFen === fen && lines[1] ? formatEval((lines[1].score.type === 'mate' ? (lines[1].score.value > 0 ? 1 : -1) * (10000 - Math.abs(lines[1].score.value) * 10) : lines[1].score.value)) : '—'}</div>
                <div className="cga-ccc-engine-foot">
                  <span>d{lines[1]?.depth || '—'}</span>
                  <span>MultiPV 2</span>
                </div>
              </article>
            </div>
            <div className="cga-engine-bar"><i style={{ width: evalBar + '%' }} /></div>
            <div className="cga-engine-subline">
              <span><i className="cga-live-dot" /> Stockfish 19 {settings.engineBuild === 'full' ? 'Full · single-thread' : 'Lite · single-thread'}</span>
              <span>{analysing ? 'Thinking…' : ready ? 'Ready' : settings.engineBuild === 'full' ? 'Loading ~94 MB…' : 'Starting'}</span>
            </div>`

const oldTel = `          <ArenaTelemetryPanel
            analysis={analysis}
            selectedMoveIndex={reviewIdx}
            liveMoveReviews={liveMoveReviews}
            currentEval={!analysis && linesFen === fen ? liveWhiteEval : null}
            currentLine={!analysis && linesFen === fen ? (lines.find((line) => line.multipv === 1) || lines[0]) : undefined}
            cursorIndex={cursor}
            onSelectMove={goToMove}
            onSelectLivePosition={setCursor}
          />`

const newTel = `          <ArenaTelemetryPanel
            analysis={analysis}
            selectedMoveIndex={reviewIdx}
            liveMoveReviews={liveMoveReviews}
            currentEval={!analysis && linesFen === fen ? liveWhiteEval : null}
            currentLine={!analysis && linesFen === fen ? (lines.find((line) => line.multipv === 1) || lines[0]) : undefined}
            secondaryLine={!analysis && linesFen === fen ? (lines.find((line) => line.multipv === 2) || lines[1]) : undefined}
            secondaryEval={!analysis && linesFen === fen && lines[1] ? (lines[1].score.type === 'mate' ? (lines[1].score.value > 0 ? 1 : -1) * (10000 - Math.abs(lines[1].score.value) * 10) : lines[1].score.value) : null}
            cursorIndex={cursor}
            onSelectMove={goToMove}
            onSelectLivePosition={setCursor}
          />`

if (!app.includes(oldEngine)) {
  if (app.includes('cga-ccc-engines')) {
    console.log('CCC engine cards already present')
  } else {
    throw new Error('Could not find engine block to patch')
  }
} else {
  app = app.replace(oldEngine, newEngine)
  console.log('Patched dual engine cards')
}

if (!app.includes(oldTel)) {
  if (app.includes('secondaryLine=')) {
    console.log('Secondary telemetry already present')
  } else {
    throw new Error('Could not find telemetry block to patch')
  }
} else {
  app = app.replace(oldTel, newTel)
  console.log('Patched secondary telemetry')
}

writeFileSync(path, app)
console.log('App.tsx ready,', app.length, 'chars')
