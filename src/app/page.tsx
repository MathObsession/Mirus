import Link from "next/link";
import { MdArrowForward, MdArrowOutward, MdMenu } from "react-icons/md";
import AsciiField from "@/components/landing/AsciiField";

const STEPS = [
  {
    index: "01",
    title: "State the problem",
    body: "Say who the app is for and what they need to finish: a nurse coordinating handoffs, a student fixing algebra steps, a team hunting flaky tests. The Studio keeps the idea inside that subject.",
  },
  {
    index: "02",
    title: "Sample the space",
    body: "A released Transformer proposes combinations of Technical Primitives, and a dual encoder scores each one for Viability and Blind-Spot fit. No external LLM ranks a candidate.",
  },
  {
    index: "03",
    title: "Build the Core Engine",
    body: "The best combination becomes a blueprint: two or three core mechanisms, optional extensions, a 48-hour MVP scope, starter files, and a co-pilot that can edit the project with you.",
  },
] as const;

const MODES = [
  {
    tag: "Mode 1",
    name: "Local Private · DELL 9B",
    meta: "SLOW · PRIVATE · LOWER CAPABILITY · LOWER RELIABILITY",
    body: "Private generation on your own Windows hardware, for briefs you would rather not send to a hosted API.",
  },
  {
    tag: "Mode 2",
    name: "Fast, Limited · Host Pool",
    meta: "FAST · LIMITED · 1 GENERATION / WEEK",
    body: "Hosted generation with automatic failover. One successful project per rolling week.",
  },
  {
    tag: "Mode 3",
    name: "Unlimited · BYOK",
    meta: "UNLIMITED · YOUR KEY · LOCAL VAULT",
    body: "Use your own key from OpenAI, Anthropic, Gemini, OpenRouter, Groq, or any compatible endpoint. Keys stay in this browser.",
  },
] as const;

const STACK = ["Next.js", "Deployxa", "OpenCode", "Azure", "Tailscale", "Render"] as const;

const MARQUEE = [
  ["273", "Technical Primitives"],
  ["10,000", "Ranked Blueprints"],
  ["3–7", "Mechanisms per Idea"],
  ["2", "Scores per Blueprint"],
  ["C1 BLOOM", "Released Weights"],
  ["DEPLOYXA", "Production Hosting"],
  ["OPENCODE", "Isolated Sandboxes"],
  ["BYOK", "Bring your own key"],
] as const;

export default function LandingPage() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link className="landing-brand" href="/" aria-label="Mirus home">
          <span className="landing-wordmark">MIRUS</span>
        </Link>
        <nav className="landing-links" aria-label="Landing navigation">
          <a href="#method">Method</a>
          <a href="#compute">Compute</a>
          <a href="https://github.com/MathObsession/Mirus" target="_blank" rel="noreferrer">GitHub <MdArrowOutward size={12} aria-hidden="true" /></a>
        </nav>
        <details className="landing-menu">
          <summary aria-label="Open menu"><MdMenu size={20} aria-hidden="true" /></summary>
          <nav className="landing-menu-panel" aria-label="Compact navigation">
            <a href="#method">Method</a>
            <a href="#compute">Compute</a>
            <a href="https://github.com/MathObsession/Mirus" target="_blank" rel="noreferrer">GitHub <MdArrowOutward size={13} aria-hidden="true" /></a>
            <Link href="/register">Register <MdArrowForward size={14} aria-hidden="true" /></Link>
          </nav>
        </details>
        <div className="landing-auth-links">
          <Link className="landing-signin" href="/register">Sign in</Link>
          <Link className="cta-primary cta-small" href="/register">Register</Link>
        </div>
      </header>

      <main>
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="hero-stage">
            <AsciiField className="hero-ascii" />
            <div className="hero-center">
              <h1 id="hero-title" className="hero-title">Invent where nobody is looking</h1>
              <p className="hero-tagline">Most AI tools give you the most probable answer. Mirus looks into the gaps around them to help you find something new.</p>
              <div className="hero-actions">
                <Link className="cta-primary" href="/studio">
                  Open the Studio <MdArrowForward size={16} aria-hidden="true" />
                </Link>
                <a className="cta-secondary" href="#method">Read the method</a>
              </div>
            </div>
            <div className="proof-marquee" aria-label="Mirus platform facts">
              <div className="proof-track">
                {[0, 1].map((group) => (
                  <div className="proof-group" key={group} aria-hidden={group === 1 ? true : undefined}>
                    {MARQUEE.map(([value, label]) => (
                      <span key={value}><b>{value}</b><small>{label}</small></span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="method" className="landing-section" aria-labelledby="method-title">
          <div className="landing-wrap">
            <div className="section-head">
              <div>
                <h2 id="method-title" className="section-title">Recombine proven mechanisms, then rank the blind spots</h2>
              </div>
              <p className="section-lede">
                Mirus is a Combinatorial Invention Engine. It does not claim to invent new fundamental
                science: it finds useful intersections that existing communities are not exploring.
              </p>
            </div>
            <ol className="method-list">
              {STEPS.map((step) => (
                <li className="method-row" key={step.index}>
                  <span className="method-index">{step.index}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="compute" className="landing-section" aria-labelledby="compute-title">
          <div className="landing-wrap">
            <div className="section-head">
              <div>
                <p className="landing-eyebrow">COMPUTE &amp; API</p>
                <h2 id="compute-title" className="section-title">Code generation modes</h2>
              </div>
              <p className="section-lede">
                Pick the mode that fits your privacy, speed, and budget. Every mode returns a runnable
                starter you can edit.
              </p>
            </div>
            <div className="mode-table">
              {MODES.map((mode) => (
                <section className="mode-row" key={mode.tag} aria-label={mode.name}>
                  <span className="mode-tag">{mode.tag}</span>
                  <div>
                    <h3>{mode.name}</h3>
                    <p className="mode-meta">{mode.meta}</p>
                  </div>
                  <p className="mode-body">{mode.body}</p>
                </section>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-section landing-final" aria-labelledby="final-title">
          <div className="landing-wrap">
            <div className="final-panel">
              <div>
                <p className="landing-eyebrow">THE STUDIO IS OPEN</p>
                <h2 id="final-title">Bring a problem<br />Leave with a blueprint</h2>
                <p className="section-lede">
                  No sign-up wall. The first run works locally with curated blueprints, a simulated
                  sandbox, and exports you own.
                </p>
              </div>
              <Link className="cta-primary" href="/studio">
                Open the Studio <MdArrowForward size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-wrap">
          <div className="footer-grid">
            <div className="footer-brand">
              <div className="landing-wordmark">MIRUS</div>
              <p>Combinatorial invention for buildable software.</p>
            </div>
            <div className="footer-col">
              <h4>Product</h4>
              <Link href="/studio">Studio</Link>
              <a href="#method">Method</a>
              <a href="#compute">Compute</a>
            </div>
            <div className="footer-col">
              <h4>Project</h4>
              <a href="https://github.com/MathObsession/Mirus" target="_blank" rel="noreferrer">GitHub</a>
              <span>GenHacks 2026</span>
              <span>AI, Agentic Systems &amp; Dev Tools</span>
            </div>
            <div className="footer-col">
              <h4>Running on</h4>
              {STACK.map((name) => <span key={name}>{name}</span>)}
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 MIRUS · BUILT ON THE RELEASED RESEARCH CHECKPOINTS</span>
            <span>DISCOVERY RESEARCH: A. H. ARTILES ET AL. · ARXIV:2603.01092 · MIT</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
