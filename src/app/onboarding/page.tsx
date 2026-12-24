"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MdArrowBack, MdArrowForward } from "react-icons/md";
import AsciiField from "@/components/landing/AsciiField";
import AsciiMorph from "@/components/AsciiMorph";
import { localProfileKey, readProfile, writeProfile } from "@/lib/localProfile";

const OCCUPATIONS = ["Student", "Software engineer", "Founder", "Designer", "Researcher", "Other"];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [username, setUsername] = useState("");
  const [occupation, setOccupation] = useState("");
  const [error, setError] = useState("");
  const [storageKey, setStorageKey] = useState<string | null>(null);

  // Profiles are per account: a different GitHub account starts onboarding again.
  useEffect(() => {
    let active = true;
    void localProfileKey().then((key) => {
      if (!active) return;
      setStorageKey(key);
      if (readProfile(key)?.done) router.replace("/studio");
    });
    return () => { active = false; };
  }, [router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      if (username.trim().length < 2) { setError("Enter a username with at least 2 characters."); return; }
      setError("");
      setStep(1);
      return;
    }
    if (!occupation) { setError("Choose your occupation."); return; }
    if (!storageKey) return;
    writeProfile(storageKey, { username: username.trim().slice(0, 40), occupation, done: true });
    router.push("/studio");
  }

  return <main className="onboard-page">
    <AsciiField className="onboard-field" />
    <header className="onboard-top">
      <Link className="onboard-brand" href="/">MIRUS</Link>
      <span className="onboard-progress">{step + 1} / 2</span>
    </header>

    <section className="onboard-body" aria-labelledby="onboard-title">
      <div className="onboard-ascii"><AsciiMorph /></div>
      <p className="onboard-kicker">{step === 0 ? "STEP ONE · IDENTITY" : "STEP TWO · CONTEXT"}</p>
      <h1 id="onboard-title">{step === 0 ? "Choose your username" : "What do you do?"}</h1>
      <p className="onboard-sub">{step === 0 ? "This is how you appear in the Studio. It stays on this device." : "It shapes your defaults. Nothing is uploaded by this page."}</p>

      <form className="onboard-form" onSubmit={submit}>
        {step === 0
          ? <input id="username" value={username} onChange={(event) => setUsername(event.target.value)} maxLength={40} placeholder="your-name" autoComplete="username" aria-label="Username" autoFocus />
          : <div className="onboard-occupations" role="group" aria-label="Occupation">
              {OCCUPATIONS.map((item) => <button type="button" key={item} className={occupation === item ? "active" : ""} aria-pressed={occupation === item} onClick={() => setOccupation(item)}>{item}</button>)}
            </div>}
        {error && <p className="onboard-error" role="alert">{error}</p>}
        <div className="onboard-actions">
          {step === 1 && <button type="button" className="onboard-back" onClick={() => { setError(""); setStep(0); }}><MdArrowBack size={14} /> Back</button>}
          <button className="onboard-primary" type="submit">{step === 0 ? "Next" : "Enter the Studio"} <MdArrowForward size={15} /></button>
        </div>
      </form>
    </section>

    <footer className="onboard-foot">© 2026 Mirus · your profile stays on this device</footer>

    <style>{`
      .onboard-page { position: fixed; inset: 0; z-index: 40; overflow-y: auto; display: flex; flex-direction: column; padding: clamp(20px, 4vw, 40px); background: var(--ice-white); color: var(--obsidian); font-family: var(--font-chakra), var(--font-sans); }
      .onboard-field { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--steel-blue); opacity: .55; }
      .onboard-top, .onboard-body, .onboard-foot { position: relative; z-index: 1; }
      .onboard-top { display: flex; align-items: center; justify-content: space-between; }
      .onboard-brand { font: 20px var(--font-pixel); color: var(--obsidian); text-decoration: none; }
      .onboard-progress { color: var(--deep-slate); font: 9px var(--font-mono); letter-spacing: .12em; }
      .onboard-body { width: min(560px, 100%); margin: auto; padding: clamp(28px, 5vw, 48px) 0; }
      .onboard-ascii { color: var(--deep-slate); font: clamp(30px, 7vw, 44px) var(--font-pixel); letter-spacing: .04em; }
      .onboard-kicker { margin: 26px 0 12px; color: var(--deep-slate); font: 9px var(--font-mono); letter-spacing: .14em; }
      .onboard-body h1 { margin: 0; font: clamp(30px, 5.4vw, 46px)/1.04 var(--font-pixel); letter-spacing: -.03em; }
      .onboard-sub { margin: 12px 0 24px; color: var(--deep-slate); font-size: 13px; line-height: 1.65; }
      .onboard-form { display: flex; flex-direction: column; gap: 12px; }
      .onboard-form input { width: 100%; min-height: 48px; padding: 10px 13px; background: color-mix(in srgb, var(--ice-white) 80%, transparent); color: var(--obsidian); border: 1px solid var(--steel-blue); border-radius: 12px; font-size: 14px; }
      .onboard-form input:focus { outline: 2px solid var(--glacial-blue); outline-offset: 1px; }
      .onboard-occupations { display: flex; flex-wrap: wrap; gap: 8px; }
      .onboard-occupations button { min-height: 40px; padding: 0 14px; background: color-mix(in srgb, var(--ice-white) 70%, transparent); border: 1px solid var(--steel-blue); border-radius: 11px; color: var(--deep-slate); font: 500 11px var(--font-chakra); cursor: pointer; }
      .onboard-occupations button.active { background: var(--obsidian); border-color: var(--obsidian); color: var(--ice-white); }
      .onboard-error { margin: 0; color: var(--obsidian); font: 10px var(--font-mono); }
      .onboard-actions { display: flex; gap: 8px; margin-top: 10px; }
      .onboard-primary, .onboard-back { min-height: 46px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; border-radius: 12px; font: 600 11px var(--font-mono); letter-spacing: .05em; text-transform: uppercase; cursor: pointer; }
      .onboard-primary { padding: 0 18px; background: var(--obsidian); border: 1px solid var(--obsidian); color: var(--ice-white); }
      .onboard-primary:hover { background: var(--deep-slate); }
      .onboard-back { padding: 0 14px; background: transparent; border: 1px solid var(--steel-blue); color: var(--deep-slate); }
      .onboard-foot { margin: 0; color: var(--steel-blue); font: 9px var(--font-mono); letter-spacing: .05em; }
    `}</style>
  </main>;
}
