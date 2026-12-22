import { useMemo, useState } from "react";
import { X } from "lucide-react";
import type { NebulaEmbedSim } from "@/types/nebula";

interface Props {
  open: boolean;
  simulations: NebulaEmbedSim[];
  selectedProvider?: string;
  selectedKey?: string;
  onClose: () => void;
  onSelect: (sim: NebulaEmbedSim) => void;
}

type CategoryFilter = "all" | "rover" | "figure3d" | "book_sim" | "arcade" | "drone" | "rocketlab" | "satkit" | "hardware";

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "rover", label: "Rover Math" },
  { id: "figure3d", label: "3D Models" },
  { id: "book_sim", label: "Book Sandboxes" },
  { id: "arcade", label: "Arcade" },
  { id: "drone", label: "DroneBench" },
  { id: "rocketlab", label: "RocketLab" },
  { id: "satkit", label: "CubeSat" },
  { id: "hardware", label: "Hardware Labs" },
];

function SimVisualPreview({ provider, simKey }: { provider: string; simKey: string }) {
  if (provider === "rover") {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <line x1="20" y1="98" x2="220" y2="62" stroke="#653F84" strokeWidth="3" strokeLinecap="round" />
        <g transform="translate(120, 66) rotate(-10)">
          <rect x="-42" y="-22" width="84" height="22" rx="5" fill="#2D203C" stroke="#A880FF" strokeWidth="2" />
          <line x1="-22" y1="-22" x2="-22" y2="-36" stroke="#D6C7E1" strokeWidth="2.5" />
          <rect x="-32" y="-44" width="20" height="10" rx="2" fill="#653F84" stroke="#FFFFFF" strokeWidth="1.2" />
          <circle cx="-30" cy="8" r="10" fill="#140D21" stroke="#D6C7E1" strokeWidth="2.5" />
          <circle cx="0" cy="8" r="10" fill="#140D21" stroke="#D6C7E1" strokeWidth="2.5" />
          <circle cx="30" cy="8" r="10" fill="#140D21" stroke="#D6C7E1" strokeWidth="2.5" />
        </g>
      </svg>
    );
  }

  if (provider === "figure3d") {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <polygon points="120,18 166,42 166,86 120,106 74,86 74,42" fill="#1A0F26" stroke="#A880FF" strokeWidth="2" strokeLinejoin="round" />
        <polyline points="74,42 120,64 166,42" fill="none" stroke="#D6C7E1" strokeWidth="1.8" strokeLinejoin="round" />
        <line x1="120" y1="64" x2="120" y2="106" stroke="#653F84" strokeWidth="2" />
        <circle cx="120" cy="64" r="3.5" fill="#FFFFFF" />
      </svg>
    );
  }

  if (provider === "book_sim") {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <ellipse cx="120" cy="60" rx="76" ry="34" fill="none" stroke="#653F84" strokeWidth="1.75" strokeDasharray="5 4" transform="rotate(-14 120 60)" />
        <circle cx="120" cy="60" r="16" fill="#2D203C" stroke="#A880FF" strokeWidth="2.5" />
        <circle cx="120" cy="60" r="6" fill="#653F84" />
        <circle cx="188" cy="44" r="7" fill="#FFFFFF" stroke="#A880FF" strokeWidth="2" />
        <line x1="188" y1="44" x2="188" y2="20" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="188" y1="44" x2="156" y2="52" stroke="#D6C7E1" strokeWidth="2" strokeDasharray="3 3" strokeLinecap="round" />
      </svg>
    );
  }

  if (provider === "hardware" || ["uart", "i2c", "can", "spi"].includes(simKey)) {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <rect x="24" y="24" width="54" height="72" rx="8" fill="#2D203C" stroke="#A880FF" strokeWidth="2" />
        <rect x="162" y="24" width="54" height="72" rx="8" fill="#2D203C" stroke="#653F84" strokeWidth="2" />
        <path d="M 78 44 C 110 44, 130 76, 162 76" fill="none" stroke="#A880FF" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M 78 76 C 110 76, 130 44, 162 44" fill="none" stroke="#D6C7E1" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="78" y1="60" x2="162" y2="60" stroke="#16A34A" strokeWidth="2" strokeDasharray="4 4" />
        <circle cx="78" cy="44" r="4" fill="#FFFFFF" />
        <circle cx="78" cy="60" r="4" fill="#16A34A" />
        <circle cx="78" cy="76" r="4" fill="#D6C7E1" />
        <circle cx="162" cy="44" r="4" fill="#D6C7E1" />
        <circle cx="162" cy="60" r="4" fill="#16A34A" />
        <circle cx="162" cy="76" r="4" fill="#FFFFFF" />
      </svg>
    );
  }

  if (provider === "rocketlab" || simKey.includes("rocket")) {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <path
          d="M 28 96 Q 115 18 212 34"
          fill="none"
          stroke="#A880FF"
          strokeWidth="2.5"
          strokeDasharray="6 5"
        />
        <circle cx="28" cy="96" r="4" fill="#D6C7E1" />
        <circle cx="212" cy="34" r="5" fill="#16A34A" />
        <g transform="translate(116, 46) rotate(24)">
          <rect x="-8" y="-18" width="16" height="32" rx="4" fill="#FFFFFF" />
          <polygon points="0,-28 -8,-16 8,-16" fill="#A880FF" />
          <polygon points="-8,8 -14,16 -8,14" fill="#653F84" />
          <polygon points="8,8 14,16 8,14" fill="#653F84" />
        </g>
      </svg>
    );
  }

  if (provider === "drone" || simKey.includes("drone")) {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <circle cx="120" cy="60" r="38" fill="none" stroke="#2E203C" strokeWidth="2" />
        <circle cx="120" cy="60" r="20" fill="none" stroke="#653F84" strokeWidth="1.5" strokeDasharray="4 4" />
        <line x1="88" y1="36" x2="152" y2="84" stroke="#D6C7E1" strokeWidth="3" strokeLinecap="round" />
        <line x1="152" y1="36" x2="88" y2="84" stroke="#D6C7E1" strokeWidth="3" strokeLinecap="round" />
        <rect x="108" y="48" width="24" height="24" rx="6" fill="#653F84" stroke="#A880FF" strokeWidth="2" />
        <circle cx="88" cy="36" r="11" fill="none" stroke="#A880FF" strokeWidth="2" />
        <circle cx="152" cy="36" r="11" fill="none" stroke="#A880FF" strokeWidth="2" />
        <circle cx="88" cy="84" r="11" fill="none" stroke="#A880FF" strokeWidth="2" />
        <circle cx="152" cy="84" r="11" fill="none" stroke="#A880FF" strokeWidth="2" />
      </svg>
    );
  }

  if (provider === "satkit" || simKey.includes("satkit") || simKey.includes("orbit")) {
    return (
      <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
        <ellipse cx="120" cy="60" rx="88" ry="30" fill="none" stroke="#653F84" strokeWidth="1.5" strokeDasharray="5 4" />
        <rect x="94" y="34" width="52" height="52" rx="6" fill="#2D203C" stroke="#A880FF" strokeWidth="2.5" />
        <rect x="103" y="43" width="34" height="34" rx="4" fill="#1A0F26" stroke="#D6C7E1" strokeWidth="1.5" />
        <line x1="62" y1="60" x2="94" y2="60" stroke="#A880FF" strokeWidth="3" />
        <line x1="146" y1="60" x2="178" y2="60" stroke="#A880FF" strokeWidth="3" />
        <rect x="48" y="44" width="16" height="32" rx="3" fill="#653F84" />
        <rect x="176" y="44" width="16" height="32" rx="3" fill="#653F84" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 240 120" className="w-full h-28 rounded-[10px] bg-[#140D21] border border-[#2E203C]">
      <rect x="28" y="22" width="184" height="76" rx="8" fill="#1A0F26" stroke="#2E203C" strokeWidth="2" />
      <polyline
        points="42,78 74,56 104,68 136,38 168,52 198,32"
        fill="none"
        stroke="#A880FF"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="136" cy="38" r="5" fill="#FFFFFF" />
      <circle cx="198" cy="32" r="5" fill="#16A34A" />
    </svg>
  );
}

export function SimulatorPickerModal({
  open,
  simulations,
  selectedProvider,
  selectedKey,
  onClose,
  onSelect,
}: Props) {
  const [category, setCategory] = useState<CategoryFilter>("all");

  const filtered = useMemo(() => {
    if (category === "all") return simulations;
    return simulations.filter((s) => s.provider === category);
  }, [simulations, category]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[82vh] rounded-[10px] bg-card border border-border flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 px-5 border-b border-border flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold">Choose Simulator</h2>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-border flex items-center gap-2 flex-wrap shrink-0">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`h-8 px-3 rounded-[10px] text-xs font-semibold transition-colors ${
                  active
                    ? "bg-affair text-white"
                    : "bg-secondary text-foreground hover:bg-border"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No simulators available in this category.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((sim) => {
                const isSelected =
                  selectedProvider === sim.provider && selectedKey === sim.key;
                return (
                  <button
                    key={`${sim.provider}:${sim.key}`}
                    type="button"
                    onClick={() => onSelect(sim)}
                    className={`text-left p-3.5 rounded-[10px] border transition-colors flex flex-col gap-3 ${
                      isSelected
                        ? "border-primary bg-secondary"
                        : "border-border bg-background hover:border-primary"
                    }`}
                  >
                    <SimVisualPreview provider={sim.provider} simKey={sim.key} />
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground leading-snug">
                          {sim.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-[10px] bg-affair text-white text-[10px] font-semibold shrink-0">
                          {sim.module_name}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {sim.blurb}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
