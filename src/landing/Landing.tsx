import './landing.css';
import { useEffect, useRef, useState } from 'react';
import { Link } from '../router.js';
import { Icon, Logo } from '../ui/bits.js';
import { RuleTester } from './RuleTester.js';
import { Timeouts } from './Timeouts.js';
import type { Stage } from './stage.js';

const FIELDS = [
  ['Collect', 'Wed 13 Jan, 08:00-11:00', 'Kanaalweg 112, Utrecht'], ['Deliver', 'Thu 14 Jan', 'Aachener Strasse 512, Cologne'],
  ['Load', '14 pallets, 7,900 kg', 'Boxed soap'], ['Notes', 'Tail lift needed', 'Reference TB-20714'],
];
const RULES = ['Customer account is active', 'Every required detail is there', 'Dates make sense', '7,900 kg fits one truck', 'No dangerous goods', 'Not booked already'];
const LOG: [string, string, string][] = [
  ['Send booking', 'Timed out. It may or may not be saved.', 'manila'], ['Look it up', 'Found HB-2027-0036. It was saved.', 'blue'], ['Stop', 'One truck booked. Nothing sent twice.', 'green'],
];

export default function Landing() {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), stage = useRef<Stage | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { document.title = 'Waybill: freight emails, folded into bookings'; }, []);

  useEffect(() => {
    let gone = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sections = () => [...document.querySelectorAll<HTMLElement>('[data-story]')];
    const onScroll = () => {
      const mid = scrollY + innerHeight / 2;
      const c = sections().map((el) => { const r = el.getBoundingClientRect(); return r.top + scrollY + r.height / 2; });
      let s = 0;
      for (let i = 0; i < c.length - 1; i++) if (mid > c[i]) s = i + Math.min(1, (mid - c[i]) / (c[i + 1] - c[i]));
      if (mid > c[c.length - 1]) s = c.length - 1 + Math.min(1, (mid - c[c.length - 1]) / (innerHeight * 0.75));
      stage.current?.setStory(s);
    };
    // Three.js loads after the text is on screen. The letter needs its font before it is printed.
    Promise.all([import('./stage.js'), document.fonts.load('700 40px "Archivo Variable"').catch(() => null)]).then(([m]) => {
      if (gone || !canvas.current || !host.current) return;
      try { stage.current = new m.Stage(canvas.current, host.current, calm); onScroll(); } catch { setFailed(true); }
    }).catch(() => setFailed(true));
    addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll);
    return () => { gone = true; removeEventListener('scroll', onScroll); removeEventListener('resize', onScroll); stage.current?.dispose(); stage.current = null; };
  }, []);

  const toggle = () => { stage.current?.setOpen(!open); setOpen(!open); };

  return (
    <div className="landing">
      <a className="skip" href="#main">Skip to content</a>
      <header className="site-head">
        <Link to="/" aria-label="Waybill home"><Logo /></Link>
        <nav aria-label="Main">
          <a href="#how">How it works</a><a href="#rules">Test the rules</a><a href="#timeouts">Break it</a>
          <Link className="btn ink small" to="/app">Open demo</Link>
        </nav>
      </header>

      <main id="main">
        <div className="journey">
          <div className="stage" ref={host} aria-hidden="true">
            {failed ? <img className="poster" src="/og.jpg" alt="" /> : <canvas ref={canvas} />}
          </div>
          <div className="story">
            <section className="hero" data-story>
              <div className="copy">
                <h1>Freight emails, folded into bookings.</h1>
                <p className="lead">Waybill reads messy truck requests, checks them against the dispatch rules and prepares each booking. A dispatcher approves it, and it goes through exactly once.</p>
                <div className="actions">
                  <Link className="btn ink" to="/app">Open the demo</Link>
                  {!failed && <button className="btn line" onClick={toggle}><Icon name="fold" />{open ? 'Fold it back' : 'Unfold the truck'}</button>}
                </div>
              </div>
            </section>
            <section id="how" data-story>
              <div className="copy">
                <h2>Read every word that matters</h2>
                <p>The language model has one job: turn an email into fields. Each value keeps the exact words it came from, even from old replies and attachments.</p>
                <dl className="slip fields">{FIELDS.map(([k, a, b]) => <div key={k}><dt>{k}</dt><dd><strong>{a}</strong>{b}</dd></div>)}</dl>
              </div>
            </section>
            <section data-story>
              <div className="copy">
                <h2>Check it in plain code</h2>
                <p>The model never decides what gets booked. Ordinary, tested code runs the dispatch rules and gives a reason for every pass and every stop.</p>
                <ul className="slip ticks">{RULES.map((r) => <li key={r}><span className="dot green"><Icon name="check" size={15} /></span>{r}</li>)}</ul>
              </div>
            </section>
            <section data-story>
              <div className="copy">
                <h2>Book one truck, never two</h2>
                <p>When the booking system times out, the truck may or may not exist. Waybill looks before it tries again, so nobody pays for a second one.</p>
                <ol className="slip log">{LOG.map(([a, b, tone]) => <li key={a}><span className={`dot ${tone}`} /><div><strong>{a}</strong>{b}</div></li>)}</ol>
              </div>
            </section>
          </div>
        </div>

        <RuleTester />
        <Timeouts />

        <section className="closing">
          <div className="wrap">
            <h2>It's 08:30 on Monday. Twelve emails are waiting.</h2>
            <p>Clear the morning inbox yourself. The demo runs in your browser, so you can book, edit and break things freely.</p>
            <Link className="btn paper" to="/app">Open the demo</Link>
            <dl className="built">
              <div><dt>Reading</dt><dd>Claude with a strict output schema. The public demo replays recorded readings, so it needs no API key.</dd></div>
              <div><dt>Deciding</dt><dd>TypeScript rules with no model involved, tested against every email in the demo.</dd></div>
              <div><dt>Booking</dt><dd>A simulated booking system with real failure modes: timeouts, rate limits and no duplicate protection.</dd></div>
              <div><dt>Showing</dt><dd>React for the desk and Three.js for the truck, which is one sheet of hinged panels.</dd></div>
            </dl>
          </div>
        </section>
      </main>
      <footer className="site-foot"><div className="wrap">
        <span>Built by <a href="https://asevinc.com">Ahmet Sevinç</a></span>
        <span>Larkspur Haulage, its customers and their emails are fictional.</span>
        <a href="https://github.com/ahmetttsevinc">GitHub</a>
      </div></footer>
    </div>
  );
}
