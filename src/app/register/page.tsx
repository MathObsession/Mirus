"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { MdArrowBack } from "react-icons/md";
import AsciiMorph from "@/components/AsciiMorph";

export default function RegisterPage() {
  return <main className="auth-page">
    <section className="auth-aside">
      <Link className="auth-brand" href="/">MIRUS</Link>
      <div className="auth-aside-copy">
        <p className="auth-kicker">COMBINATORIAL INVENTION STUDIO</p>
        <h1>Build things nobody has built yet</h1>
        <p className="auth-aside-text">Mirus recombines proven technical mechanisms into buildable app blueprints and ranks the blind spots a field has left open.</p>
        <div className="auth-ascii"><AsciiMorph /></div>
      </div>
      <p className="auth-fine">© 2026 Mirus · GenHacks 2026</p>
    </section>
    <section className="auth-main">
      <Link className="auth-back" href="/"><MdArrowBack size={14} /> Back to home</Link>
      <div className="auth-form">
        <p className="auth-kicker">ACCOUNT</p>
        <h2>Sign in or create your account</h2>
        <p className="auth-sub">One GitHub sign-in covers both. You will choose a username and occupation next.</p>
        <button className="auth-primary" onClick={() => void signIn("github", { callbackUrl: "/onboarding" })}>Continue with GitHub</button>
        <p className="auth-note">We read only your public GitHub profile. No repositories are cloned.</p>
      </div>
      <p className="auth-fine">We respect your privacy. No spam, ever.</p>
    </section>
    <style>{`
      .auth-page { position: fixed; inset: 0; z-index: 40; overflow-y: auto; display: grid; grid-template-columns: minmax(280px, .85fr) minmax(0, 1.15fr); background: var(--ice-white); color: var(--obsidian); font-family: var(--font-chakra), var(--font-sans); }
      .auth-aside { position: relative; display: flex; flex-direction: column; justify-content: space-between; gap: 32px; padding: clamp(26px, 4vw, 48px); background: var(--glacial-blue); border-right: 1px solid var(--steel-blue); overflow: hidden; }
      .auth-brand { font: 22px var(--font-pixel); color: var(--obsidian); text-decoration: none; }
      .auth-kicker { margin: 0 0 14px; color: var(--deep-slate); font: 9px var(--font-mono); letter-spacing: .14em; }
      .auth-aside h1 { margin: 0; max-width: 420px; font: clamp(30px, 3.6vw, 46px)/1.04 var(--font-pixel); letter-spacing: -.03em; }
      .auth-aside-text { max-width: 380px; margin: 18px 0 0; color: var(--deep-slate); font-size: 13px; line-height: 1.7; }
      .auth-ascii { margin-top: clamp(24px, 5vw, 56px); color: var(--obsidian); font: clamp(26px, 3.4vw, 42px) var(--font-pixel); letter-spacing: .04em; }
      .auth-fine { margin: 0; color: var(--deep-slate); font: 9px var(--font-mono); letter-spacing: .05em; }
      .auth-main { display: flex; flex-direction: column; justify-content: space-between; gap: 32px; padding: clamp(26px, 4vw, 48px); }
      .auth-back { display: inline-flex; align-items: center; gap: 7px; align-self: flex-start; color: var(--deep-slate); text-decoration: none; font: 10px var(--font-mono); letter-spacing: .06em; }
      .auth-back:hover { color: var(--obsidian); }
      .auth-form { width: min(460px, 100%); margin: 0 auto; }
      .auth-form h2 { margin: 0; font: clamp(26px, 3.4vw, 40px)/1.08 var(--font-pixel); letter-spacing: -.03em; }
      .auth-sub { margin: 14px 0 26px; color: var(--deep-slate); font-size: 13px; line-height: 1.7; }
      .auth-primary { width: 100%; min-height: 48px; border: 1px solid var(--obsidian); border-radius: 12px; corner-shape: squircle; background: var(--obsidian); color: var(--ice-white); font: 600 11px var(--font-mono); letter-spacing: .06em; text-transform: uppercase; cursor: pointer; transition: background .16s ease; }
      .auth-primary:hover { background: var(--deep-slate); }
      .auth-note { margin: 16px 0 0; color: var(--steel-blue); font: 9px/1.6 var(--font-mono); }
      .auth-main > .auth-fine { text-align: center; }
      @media (max-width: 860px) { .auth-page { grid-template-columns: 1fr; } .auth-aside { border-right: 0; border-bottom: 1px solid var(--steel-blue); } .auth-ascii { margin-top: 18px; } }
    `}</style>
  </main>;
}
