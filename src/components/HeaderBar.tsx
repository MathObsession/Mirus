"use client";

import { MdComputer, MdLightMode, MdLogout, MdNightlight, MdTune } from "react-icons/md";
import { signOut } from "next-auth/react";
import type { HealthStatus } from "@/lib/types";

type Props = {
  health: HealthStatus;
  theme: "dark" | "light";
  onThemeToggle: () => void;
  onOpenCompute: () => void;
};

export default function HeaderBar({ health, theme, onThemeToggle, onOpenCompute }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">MIRUS</span>
        <span className="brand-divider" aria-hidden="true" />
        <span className="brand-context">Combinatorial Invention Studio</span>
      </div>
      <div className="topbar-center" title={health.liveScorerConfigured ? "The released C1 Bloom scorer is configured for on-demand requests and scales to zero while idle" : health.scorerSource === "released-models" ? "Discovery results were sampled and scored from the released researcher checkpoints" : "Showing the curated local blueprint fixtures"}>
        <span className="status-dot" />
        <MdComputer size={14} aria-hidden="true" />
        {health.liveScorerConfigured ? "C1 BLOOM · ON-DEMAND SCORER" : health.scorerSource === "released-models" ? "C1 BLOOM · RELEASED BANK" : "C1 BLOOM · CURATED BANK"}
      </div>
      <div className="topbar-actions">
        <button className="quiet-button" onClick={onOpenCompute}><MdTune size={15} /> Compute & API</button>
        <button className="icon-button" onClick={onThemeToggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
          {theme === "dark" ? <MdLightMode size={17} /> : <MdNightlight size={17} />}
        </button>
        <button className="icon-button" onClick={() => void signOut({ callbackUrl: "/" })} aria-label="Sign out" title="Sign out"><MdLogout size={17} /></button>
      </div>
    </header>
  );
}
