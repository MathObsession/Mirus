"use client";

import { useEffect, useRef } from "react";

// Ordered from sparse to dense; heavier glyphs appear only in the densest region.
const RAMP = " ..::--==++xxXX##%%@@";

type Props = { className?: string };

/**
 * A pointer-reactive ASCII density field rendered to a canvas.
 * Deterministic value noise decides the glyph; glacial blue opacity encodes depth.
 * It pauses when the tab is hidden and renders once when motion is reduced.
 */
export default function AsciiField({ className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const context = node.getContext("2d");
    if (!context) return;
    // Explicit non-null types so the closures below keep the guarded narrowing.
    const canvas: HTMLCanvasElement = node;
    const ctx: CanvasRenderingContext2D = context;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: -10_000, y: -10_000, active: false };
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let cellW = 8;
    let cellH = 14;
    let fontSize = 12;
    let family = "monospace";
    let ink = "168, 197, 207";
    let elapsed = 0;
    let raf = 0;
    let last = 0;
    let visible = true;

    const hash = (x: number, y: number, seed: number) => {
      const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
      return value - Math.floor(value);
    };

    const smooth = (x: number, y: number, seed: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);
      const a = hash(xi, yi, seed);
      const b = hash(xi + 1, yi, seed);
      const c = hash(xi, yi + 1, seed);
      const d = hash(xi + 1, yi + 1, seed);
      return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
    };

    const fbm = (x: number, y: number, t: number) => {
      let sum = 0;
      let amp = 0.55;
      let freq = 1;
      for (let octave = 0; octave < 4; octave += 1) {
        sum += amp * smooth(x * freq, y * freq, t + octave * 13.1);
        freq *= 2.03;
        amp *= 0.5;
      }
      return sum;
    };

    function draw() {
      if (!cols || !rows) return;
      ctx.clearRect(0, 0, width, height);
      ctx.font = `${fontSize}px ${family}`;
      ctx.textBaseline = "top";
      const t = elapsed * 0.12;
      for (let row = 0; row < rows; row += 1) {
        const ny = row / Math.max(1, rows - 1);
        for (let col = 0; col < cols; col += 1) {
          const nx = col / Math.max(1, cols - 1);
          // Curved horizon: the field mounds in the middle and falls away at the
          // edges, so its contour bands arc against the straight gradient.
          const curve = 0.17 * (1 - Math.pow(2 * (nx - 0.5), 2));
          const warped = ny - curve * (0.65 + 0.35 * Math.sin(t * 0.3 + nx * 2.4));
          const depth = Math.pow(Math.max(0, warped), 1.35);
          const wave = Math.sin(nx * 6.1 + ny * 3.7 + t * 0.9) * 0.5 + 0.5;
          const grain = fbm(nx * 4.2, ny * 2.6 + t * 0.15, 3.7);
          let density = depth * 1.32 + grain * 0.5 + wave * 0.1 - 0.57;
          if (pointer.active) {
            const dx = (col * cellW - pointer.x) / width;
            const dy = (row * cellH - pointer.y) / height;
            density += Math.exp(-(dx * dx + dy * dy) * 9) * 0.25;
          }
          if (density <= 0.05) continue;
          // Quantize into contour bands so neighbouring rows read as one shape.
          const banded = Math.floor(density * 14) / 14;
          const index = Math.min(RAMP.length - 1, Math.floor(banded * (RAMP.length - 1)));
          const glyph = RAMP[index];
          if (glyph === " ") continue;
          // Very light texture: a whisper of a field behind the type.
          const alpha = Math.min(0.193, 0.032 + density * 0.15);
          ctx.fillStyle = `rgba(${ink}, ${alpha.toFixed(3)})`;
          ctx.fillText(glyph, col * cellW, row * cellH);
        }
      }
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fontSize = width < 640 ? 10 : 12;
      family = getComputedStyle(canvas).fontFamily || "monospace";
      const color = getComputedStyle(canvas).color;
      const channels = color.match(/\d+(?:\.\d+)?/g);
      if (channels && channels.length >= 3) ink = `${channels[0]}, ${channels[1]}, ${channels[2]}`;
      ctx.font = `${fontSize}px ${family}`;
      cellW = Math.max(6, Math.ceil(ctx.measureText("M").width));
      cellH = Math.round(fontSize * 1.15);
      cols = Math.ceil(width / cellW);
      rows = Math.ceil(height / cellH);
      draw();
    }

    function loop(now: number) {
      raf = window.requestAnimationFrame(loop);
      if (document.hidden || !visible) return;
      if (now - last < 66) return; // about 15 fps keeps this light on an 8 GB Mac
      elapsed += (now - last) / 1000;
      last = now;
      draw();
    }

    // Listen on the whole hero stage so overlaid headline content never blocks
    // the pointer interaction.
    const surface = (canvas.closest(".hero-stage") as HTMLElement | null) ?? canvas;

    function onPointer(event: PointerEvent) {
      const rect = surface.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.active = true;
    }

    function onLeave() {
      pointer.active = false;
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    // Stop the animation entirely while the hero is scrolled off screen.
    const visibility = new IntersectionObserver(
      ([entry]) => { visible = entry.isIntersecting; },
      { rootMargin: "120px" },
    );
    visibility.observe(canvas);
    surface.addEventListener("pointermove", onPointer, { passive: true });
    surface.addEventListener("pointerleave", onLeave);
    resize();
    if (!motionQuery.matches) {
      raf = window.requestAnimationFrame((now) => {
        last = now;
        raf = window.requestAnimationFrame(loop);
      });
    }

    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
      visibility.disconnect();
      surface.removeEventListener("pointermove", onPointer);
      surface.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
