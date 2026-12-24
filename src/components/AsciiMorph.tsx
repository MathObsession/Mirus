"use client";

import { useEffect, useRef, useState } from "react";

const GLYPHS = "+-.:=#*%xXoO";
const MARK = "Mirus";
const INNER = 5;
const KEY = "mirus.ascii.seed.v1";
const HOLD_MS = 1_100;
const STEP_MS = 430;

function randomInner() {
  let text = "";
  for (let i = 0; i < INNER; i += 1) text += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  return text;
}

function cachedSeed() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && saved.length === INNER) return saved;
    const fresh = randomInner();
    localStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return randomInner();
  }
}

function morph(from: string, to: string) {
  const frames: string[] = [];
  const current = from.split("");
  const order = [...Array(from.length).keys()].sort(() => Math.random() - 0.5);
  for (const index of order) {
    if (current[index] === to[index]) continue;
    current[index] = to[index];
    frames.push(current.join(""));
  }
  return frames;
}

export default function AsciiMorph() {
  const [frame, setFrame] = useState(`[${MARK}]`);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let cancelled = false;
    let source = cachedSeed();
    let queue: Array<{ text: string; wait: number }> = [];

    function plan() {
      const forward = morph(source, MARK);
      queue = [
        { text: `[${source}]`, wait: HOLD_MS },
        ...forward.map((text) => ({ text: `[${text}]`, wait: STEP_MS })),
        { text: `[${MARK}]`, wait: HOLD_MS },
        ...[...forward.slice(0, -1)].reverse().map((text) => ({ text: `[${text}]`, wait: STEP_MS })),
        { text: `[${source}]`, wait: HOLD_MS },
      ];
    }

    function step() {
      if (cancelled) return;
      if (!queue.length) {
        source = randomInner();
        try { localStorage.setItem(KEY, source); } catch { /* cache is optional */ }
        plan();
      }
      const next = queue.shift();
      if (!next) return;
      setFrame(next.text);
      timer.current = window.setTimeout(step, next.wait);
    }

    plan();
    const first = queue.shift();
    if (first) {
      setFrame(first.text);
      timer.current = window.setTimeout(step, first.wait);
    }
    return () => {
      cancelled = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  // 7ch reserves the longest frame, so the layout never shifts while it animates.
  return (
    <span className="ascii-morph" aria-label="Mirus" style={{ display: "inline-block", width: "7ch", whiteSpace: "pre" }}>
      {frame}
    </span>
  );
}
