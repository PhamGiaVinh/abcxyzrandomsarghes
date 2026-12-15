import type { CSSProperties } from "react";

import chip100 from "@/components/tracker/lotus/lotus/chip-100.webp";
import chip500 from "@/components/tracker/lotus/lotus/chip-500.webp";
import chip5k from "@/components/tracker/lotus/lotus/chip-5k.webp";
import chip25k from "@/components/tracker/lotus/lotus/chip-25k.webp";

const POT_CHIPS = [chip25k, chip5k, chip500];
function ChipColumn({ w, allIn = false, src }: { w: string; allIn?: boolean; src?: string }) {
  return <img alt="" draggable={false} className="tracker-chip-column" data-all-in={allIn || undefined}
    style={{width:w,height:"auto"}} src={src ?? (allIn ? chip25k : chip100)} />;
}

export function AwardChips({ column }: { column: number }) {
  return <ChipColumn w="14px" src={POT_CHIPS[column]} />;
}

export function PotChips({ compact = false }: { compact?: boolean }) {
  return <span aria-hidden="true" className="inline-flex items-end gap-[2px]">{POT_CHIPS.slice(0,2).map(src => <ChipColumn key={src} src={src} w={compact ? "15px" : "19px"} />)}</span>;
}

export function CenterPotStack({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div data-testid="felt-center-pot-stack" className="flex flex-col items-center"><PotChips compact={compact} /><strong className="tracker-pot-total">{label}</strong></div>;
}

export function ChipStack({
  label,
  allIn = false,
  sizeStyle,
}: {
  label: string;
  allIn?: boolean;
  sizeStyle?: CSSProperties;
}) {
  const w = (sizeStyle?.width as string) ?? "14px";
  const fontSize = (sizeStyle?.fontSize as string) ?? "8px";

  return (
    <div className="tracker-bet-pulse flex flex-col items-center" style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,.55))" }}>
      <ChipColumn w={w} allIn={allIn} />
      <div
        className="tracker-num mt-0.5 whitespace-nowrap font-bold leading-none"
        style={
          allIn
            ? { fontSize, background: "rgb(184,31,31)", border: "0.8px solid rgba(255,150,150,0.9)", color: "#fff", borderRadius: "9999px", padding: "1px 5px" }
            : { fontSize, background: "rgba(0,0,0,0.65)", border: "1px solid hsl(146 62% 56% / 0.45)", color: "hsl(146 62% 56%)", borderRadius: "6px", padding: "1px 5px" }
        }
      >
        {label}
      </div>
    </div>
  );
}
