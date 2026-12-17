import { useState } from 'react'
import { BoardWithArrows } from './BoardWithArrows'

export type SitePage = 'home' | 'studio' | 'guides' | 'games' | 'glossary' | 'about'
type PublicPage = Exclude<SitePage, 'studio'>

type Props = {
  page: PublicPage
  onNavigate: (page: SitePage) => void
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const guides = [
  { id: 'review', category: 'GAME REVIEW', minutes: '8 MIN READ', title: 'How to review a chess game with purpose', description: 'Turn a long engine report into a short list of decisions worth studying.', body: ['Start with the story of the game, not the first red badge. Replay it once without an engine and note the moments when your plan became unclear, when a trade changed the position, or when you had to make a difficult decision.', 'Then use the engine to find the turning points. Compare your move with the top line, check the evaluation before and after, and ask what changed in the position. A move label is a pointer to a moment, not an explanation by itself.', 'Finish by choosing one lesson you can apply in your next game. A focused takeaway is easier to remember than a page of variations.'] },
  { id: 'accuracy', category: 'ENGINE BASICS', minutes: '7 MIN READ', title: 'What chess accuracy can — and cannot — tell you', description: 'Understand why accuracy is a useful summary, but never the whole story.', body: ['Accuracy is a summary of how closely the moves in a game matched the engine’s preferred choices. Different platforms can use different engines, search limits, and scoring formulas, so their percentages will not always match.', 'A single percentage hides context. One difficult defensive move can matter more than several easy opening moves, and a practical decision under time pressure may be hard to judge from a PGN alone.', 'Use accuracy to compare games reviewed with the same settings. For improvement, spend more time on the positions where you had to choose between several plans.'] },
  { id: 'sacrifices', category: 'TACTICS', minutes: '9 MIN READ', title: 'How to judge a chess sacrifice', description: 'Look beyond the material count and test what the sacrifice actually achieves.', body: ['A sacrifice gives up material to gain something else: activity, time, king safety, a lasting positional advantage, or a forcing attack. The key question is whether the compensation is concrete enough to justify the investment.', 'When checking a sacrifice, look at the opponent’s best defensive reply. If the idea only works when the opponent cooperates, it may be a practical trap rather than a sound combination.', 'Engine analysis can help test the line, but review the resulting positions too. The value of a sacrifice often depends on the activity and coordination of the pieces that remain.'] },
  { id: 'openings', category: 'OPENINGS', minutes: '8 MIN READ', title: 'Study opening ideas instead of memorising moves', description: 'Build a useful opening routine around plans, pawn structures and piece activity.', body: ['Memorising a line can help, but it is fragile when an opponent chooses an unfamiliar move. Learn the purpose of the opening moves: which central squares matter, where the pieces belong, and which pawn breaks create activity.', 'After each game, find the first position where you were unsure what to do. Compare candidate plans rather than trying to remember a long sequence of engine moves.', 'Keep a small notebook of recurring structures and typical plans. Revisiting the same ideas across several games builds recognition more reliably than collecting variations.'] },
  { id: 'blunders', category: 'IMPROVEMENT', minutes: '6 MIN READ', title: 'A practical routine for reducing blunders', description: 'Create a simple thinking check before committing to a move.', body: ['Before moving, ask what your opponent is threatening and what changed after their last move. Check checks, captures and direct attacks for both sides before choosing your plan.', 'Once you have a candidate move, imagine the opponent’s strongest reply. This brief pause catches many one-move oversights without requiring you to calculate every possible line.', 'When reviewing, group mistakes by cause: missed threat, loose piece, rushed calculation, or unclear plan. Work on the recurring cause rather than only memorising the engine’s answer.'] },
  { id: 'endgames', category: 'ENDGAMES', minutes: '8 MIN READ', title: 'Make endgame analysis easier to learn from', description: 'Focus on king activity, pawn races and the position’s concrete goals.', body: ['In many endgames, the king becomes an active piece. Compare king routes, identify passed pawns, and check which side can create a second weakness.', 'When a move changes the evaluation, replay the position and identify the practical plan. A winning endgame often depends on improving the worst piece or creating a distant passed pawn.', 'Study a few basic theoretical positions alongside your own games. The patterns make it easier to recognise when an engine line is based on a known technique.'] }
]

const classicGames = [
  { title: 'The Immortal Game', players: 'Adolf Anderssen vs Lionel Kieseritzky', year: 'London · 1851', note: 'A celebrated attacking game for studying development, initiative and coordinated pieces.' },
  { title: 'The Opera Game', players: 'Paul Morphy vs Duke Karl / Count Isouard', year: 'Paris · 1858', note: 'A compact lesson in development, open lines and making use of a lead in activity.' },
  { title: 'The Evergreen Game', players: 'Adolf Anderssen vs Jean Dufresne', year: 'Berlin · 1852', note: 'A famous attacking miniature with ideas worth replaying move by move.' },
  { title: 'The Game of the Century', players: 'Donald Byrne vs Bobby Fischer', year: 'New York · 1956', note: 'A landmark example of long-term planning, piece activity and a memorable queen sacrifice.' }
]

const glossary = [
  ['Accuracy', 'A percentage-style summary of move quality. Its exact calculation varies between platforms and engine settings.'],
  ['Best move', 'The move ranked first by the engine in the current position and search.'],
  ['Brilliant move', 'A platform-specific label often reserved for an exceptional move, commonly involving a sound sacrifice. The criteria are not universal.'],
  ['Centipawn', 'One hundredth of a pawn in engine evaluation units. It is a convenient scale for comparing positions.'],
  ['Evaluation', 'An engine estimate of the position, usually shown in pawns or as a forced mate score.'],
  ['FEN', 'Forsyth–Edwards Notation: a compact description of one chess position, including side to move and castling rights.'],
  ['MultiPV', 'An engine setting that asks for several candidate lines instead of only the top-ranked line.'],
  ['PGN', 'Portable Game Notation: a text format for a game’s moves and optional headers or comments.'],
  ['Search depth', 'A measure of how many plies the engine has searched. Depth alone does not guarantee that a result is correct.'],
  ['UCI', 'Universal Chess Interface: a protocol used by chess applications to communicate with engines.']
]

function PageFooter({ onNavigate }: { onNavigate: (page: SitePage) => void }) {
  return (
    <footer className="cga-site-footer">
      <div><strong>CGA CHESS STUDIO</strong><span>Independent chess analysis and study tools.</span></div>
      <nav aria-label="Footer navigation">
        <button type="button" onClick={() => onNavigate('studio')}>Analyzer</button>
        <button type="button" onClick={() => onNavigate('guides')}>Guides</button>
        <button type="button" onClick={() => onNavigate('games')}>Classic games</button>
        <button type="button" onClick={() => onNavigate('about')}>About</button>
      </nav>
      <small>Developed by Arnesh · © 2026 CGA Chess Studio</small>
    </footer>
  )
}

function HomePage({ onNavigate }: { onNavigate: (page: SitePage) => void }) {
  return (
    <main className="cga-public-page cga-home-page">
      <section className="cga-site-hero">
        <div className="cga-site-hero-copy">
          <div className="cga-site-eyebrow"><span className="cga-site-eyebrow-dot" /> FREE CHESS ANALYSIS & STUDY</div>
          <h1>See the ideas behind <em>every move.</em></h1>
          <p className="cga-site-lede">Review your games with a local Stockfish engine, explore candidate lines and turn critical moments into practical lessons.</p>
          <div className="cga-site-hero-actions">
            <button className="cga-button cga-button-primary cga-site-cta" type="button" onClick={() => onNavigate('studio')}>Open analysis studio <span>→</span></button>
            <button className="cga-button cga-site-secondary" type="button" onClick={() => onNavigate('guides')}>Explore chess guides</button>
          </div>
          <div className="cga-site-proof"><span><b>01</b> No account required</span><span><b>02</b> Analysis runs on your device</span><span><b>03</b> PGN & FEN support</span></div>
        </div>
        <div className="cga-site-hero-visual">
          <div className="cga-preview-topline"><span>POSITION STUDY</span><span className="cga-preview-live"><i /> READY TO EXPLORE</span></div>
          <div className="cga-preview-board"><BoardWithArrows fen={START_FEN} size={380} interactive={false} orientation="white" theme="blue" pieceSet="classic" /></div>
          <div className="cga-preview-caption"><div><span>THE BOARD</span><strong>Play through ideas</strong></div><div><span>THE ENGINE</span><strong>Compare candidate moves</strong></div></div>
          <div className="cga-preview-orbit cga-preview-orbit-one" /><div className="cga-preview-orbit cga-preview-orbit-two" />
        </div>
      </section>

      <section className="cga-value-strip" aria-label="Product highlights">
        <div><span className="cga-value-icon">♟</span><strong>Local engine</strong><small>Stockfish runs in your browser</small></div>
        <div><span className="cga-value-icon">⌁</span><strong>Game review</strong><small>Move labels and key moments</small></div>
        <div><span className="cga-value-icon">↗</span><strong>Study tools</strong><small>Lines, evaluation and reports</small></div>
        <div><span className="cga-value-icon">⇩</span><strong>Keep your work</strong><small>Save and export your games</small></div>
      </section>

      <section className="cga-site-section">
        <div className="cga-site-section-heading"><div><div className="cga-site-eyebrow">YOUR GAME, CLEARER</div><h2>Everything you need to understand a game.</h2></div><p>Useful analysis should show more than a score. CGA brings the board, engine lines and move-by-move review into one workspace.</p></div>
        <div className="cga-site-feature-grid">
          <article className="cga-site-feature-card"><span className="cga-feature-number">01 / ANALYSE</span><div className="cga-feature-icon">⌕</div><h3>Engine analysis on your device</h3><p>Use Stockfish 19 to evaluate positions, compare candidate lines and follow the top move without sending your game to a remote analysis queue.</p><span className="cga-feature-foot">STOCKFISH 19 · WEBASSEMBLY</span></article>
          <article className="cga-site-feature-card"><span className="cga-feature-number">02 / REVIEW</span><div className="cga-feature-icon">✳</div><h3>Understand move quality</h3><p>Review Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder and Missed Win labels.</p><span className="cga-feature-foot">MOVE-BY-MOVE FEEDBACK</span></article>
          <article className="cga-site-feature-card"><span className="cga-feature-number">03 / IMPORT</span><div className="cga-feature-icon">⇧</div><h3>Bring your own games</h3><p>Paste or upload PGN, load a FEN position, or import a public Chess.com monthly archive.</p><span className="cga-feature-foot">PGN · FEN · CHESS.COM</span></article>
          <article className="cga-site-feature-card"><span className="cga-feature-number">04 / IMPROVE</span><div className="cga-feature-icon">⌁</div><h3>Turn reports into lessons</h3><p>Use accuracy, centipawn-loss summaries, key moments and optional AI explanations to decide what to study next.</p><span className="cga-feature-foot">REPORTS · STUDY · EXPORTS</span></article>
        </div>
      </section>

      <section className="cga-site-how">
        <div className="cga-site-how-heading"><div className="cga-site-eyebrow">A SIMPLE WORKFLOW</div><h2>From raw moves to useful insight.</h2></div>
        <div className="cga-site-steps">
          <article><span>01</span><h3>Import a game</h3><p>Paste a PGN, upload a game file or load a position from FEN.</p></article>
          <article><span>02</span><h3>Review the moves</h3><p>Let Stockfish evaluate the positions and highlight the decisions that changed the game.</p></article>
          <article><span>03</span><h3>Study the why</h3><p>Replay alternatives, inspect candidate lines and save a report for later.</p></article>
        </div>
        <button className="cga-button cga-button-primary cga-site-inline-cta" type="button" onClick={() => onNavigate('studio')}>Start a game review <span>→</span></button>
      </section>

      <section className="cga-site-section cga-site-editorial">
        <div className="cga-site-section-heading"><div><div className="cga-site-eyebrow">LEARN THE GAME</div><h2>Guides for your next study session.</h2></div><button className="cga-site-link-button" type="button" onClick={() => onNavigate('guides')}>All chess guides <span>→</span></button></div>
        <div className="cga-site-guide-grid">
          {guides.slice(0, 3).map((guide, index) => <article className="cga-site-guide-card" key={guide.id}><div className={'cga-guide-art cga-guide-art-' + (index + 1)}><span>{String(index + 1).padStart(2, '0')}</span><i>♞</i></div><div className="cga-guide-card-body"><small>{guide.category} · {guide.minutes}</small><h3>{guide.title}</h3><p>{guide.description}</p><button type="button" className="cga-site-text-link" onClick={() => onNavigate('guides')}>Read guide <span>→</span></button></div></article>)}
        </div>
      </section>

      <section className="cga-site-classics">
        <div><div className="cga-site-eyebrow">THE GAME'S GREAT IDEAS</div><h2>Revisit the classics.</h2><p>Explore annotated-game notes and the strategic ideas that make historic games worth studying.</p><button className="cga-button cga-button-primary" type="button" onClick={() => onNavigate('games')}>Explore classic games <span>→</span></button></div>
        <div className="cga-classics-mini-list">{classicGames.slice(0, 3).map((game, index) => <div key={game.title}><span>0{index + 1}</span><div><strong>{game.title}</strong><small>{game.players}</small></div><b>↗</b></div>)}</div>
      </section>

      <section className="cga-site-faq">
        <div><div className="cga-site-eyebrow">GOOD TO KNOW</div><h2>Frequently asked questions.</h2></div>
        <div className="cga-faq-list">
          <details><summary>Do I need an account?</summary><p>No account is required to use the analysis workspace. Your saved games and preferences stay in this browser unless you export them.</p></details>
          <details><summary>Does my game get uploaded for engine analysis?</summary><p>Stockfish analysis runs locally in your browser. Public Chess.com archive imports use the app’s restricted archive endpoint to retrieve PGN data; the resulting game analysis is performed on your device.</p></details>
          <details><summary>Can I analyse a FEN position?</summary><p>Yes. Paste a FEN or upload a .fen file to inspect a single position. Full-game move classifications and accuracy require a PGN with move history.</p></details>
          <details><summary>Are move labels official Chess.com ratings?</summary><p>No. CGA labels are based on its own engine-based heuristics and settings. They are useful review signals, not official platform classifications.</p></details>
        </div>
      </section>
      <PageFooter onNavigate={onNavigate} />
    </main>
  )
}

export function PublicPages({ page, onNavigate }: Props) {
  const [selectedGuide, setSelectedGuide] = useState<string | null>(null)
  if (page === 'home') return <HomePage onNavigate={onNavigate} />

  if (page === 'guides') {
    const activeGuide = guides.find((guide) => guide.id === selectedGuide)
    return (
      <main className="cga-public-page">
        <section className="cga-page-intro"><div className="cga-site-eyebrow">THE CGA LEARNING LIBRARY</div><h1>{activeGuide ? activeGuide.title : 'Practical chess guides.'}</h1><p>{activeGuide ? activeGuide.description : 'Clear, focused notes on game review, engine feedback, tactics, openings and endgames.'}</p>{activeGuide && <button className="cga-site-text-link" type="button" onClick={() => setSelectedGuide(null)}>← Back to all guides</button>}</section>
        {activeGuide ? <article className="cga-guide-article"><div className="cga-guide-article-meta">{activeGuide.category} <span>·</span> {activeGuide.minutes}</div>{activeGuide.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}<div className="cga-guide-article-note"><strong>Put it into practice</strong><span>Open a game in CGA and apply one idea from this guide to a position you found difficult.</span><button className="cga-button cga-button-primary" type="button" onClick={() => onNavigate('studio')}>Open analysis studio →</button></div></article> : <div className="cga-full-guide-grid">{guides.map((guide, index) => <button className="cga-full-guide-card" type="button" key={guide.id} onClick={() => setSelectedGuide(guide.id)}><span className="cga-full-guide-number">{String(index + 1).padStart(2, '0')}</span><small>{guide.category} · {guide.minutes}</small><strong>{guide.title}</strong><p>{guide.description}</p><span className="cga-site-text-link">Read guide →</span></button>)}</div>}
        <PageFooter onNavigate={onNavigate} />
      </main>
    )
  }

  if (page === 'games') {
    return (
      <main className="cga-public-page">
        <section className="cga-page-intro"><div className="cga-site-eyebrow">ANNOTATED CHESS HISTORY</div><h1>Classic games, lasting ideas.</h1><p>Four well-known games to revisit for attacking patterns, development, initiative and long-term planning.</p></section>
        <div className="cga-classic-game-grid">{classicGames.map((game, index) => <article className="cga-classic-game-card" key={game.title}><div className="cga-classic-game-art"><span>0{index + 1}</span><strong>{game.year.split(' · ')[0]}</strong><i>♜</i></div><div className="cga-classic-game-body"><small>CLASSIC GAME · {game.year}</small><h2>{game.title}</h2><strong>{game.players}</strong><p>{game.note}</p></div></article>)}</div>
        <section className="cga-games-cta"><div><div className="cga-site-eyebrow">YOUR NEXT MOVE</div><h2>Study a game of your own.</h2><p>Bring a PGN into the studio and use the same move-by-move workflow to find your own turning points.</p></div><button className="cga-button cga-button-primary" type="button" onClick={() => onNavigate('studio')}>Open the analyzer →</button></section>
        <PageFooter onNavigate={onNavigate} />
      </main>
    )
  }

  if (page === 'glossary') {
    return (
      <main className="cga-public-page">
        <section className="cga-page-intro"><div className="cga-site-eyebrow">CHESS & ENGINE REFERENCE</div><h1>A clearer chess glossary.</h1><p>Plain-language definitions for the terms you will see in game analysis and engine review.</p></section>
        <div className="cga-glossary-grid">{glossary.map(([term, definition], index) => <article className="cga-glossary-entry" key={term}><span>{String(index + 1).padStart(2, '0')}</span><div><h2>{term}</h2><p>{definition}</p></div></article>)}</div>
        <PageFooter onNavigate={onNavigate} />
      </main>
    )
  }

  return (
    <main className="cga-public-page">
      <section className="cga-page-intro"><div className="cga-site-eyebrow">ABOUT CGA CHESS STUDIO</div><h1>Built for curious chess players.</h1><p>CGA is an independent chess analysis workspace developed by Arnesh, with a focus on clear board interaction, local engine review and practical study.</p></section>
      <div className="cga-about-grid">
        <article><span>01 / PURPOSE</span><h2>Analysis that stays understandable.</h2><p>The goal is to make it easier to move from an engine result to the chess idea behind it. Board navigation, candidate lines and move labels are designed to work together.</p></article>
        <article><span>02 / PRIVACY</span><h2>Your games stay in your browser for analysis.</h2><p>Stockfish evaluates positions locally. Saved games and preferences use this browser’s local storage. Export your work when you want a separate copy.</p></article>
        <article><span>03 / TECHNOLOGY</span><h2>Powered by open-source chess software.</h2><p>CGA uses chess.js for chess rules and Stockfish for engine analysis. See the project repository and third-party notices for licensing details.</p></article>
      </div>
      <section className="cga-about-cta"><div><div className="cga-site-eyebrow">READY TO REVIEW A GAME?</div><h2>Start with your latest PGN.</h2></div><button className="cga-button cga-button-primary" type="button" onClick={() => onNavigate('studio')}>Open analysis studio →</button></section>
      <PageFooter onNavigate={onNavigate} />
    </main>
  )
}
