// Ícones de app genéricos por função (nenhuma marca real nem imitação): quadrado arredondado colorido + glifo.
import type React from "react";
import { TOOLS, type Glyph } from "./copy";

/** Cores vivas e variadas da "pilha de ferramentas" (só no caos; o Adremai é calmo). */
export const ICON_COLORS = ["#5b6cff", "#1f9d74", "#e0574b", "#f0a92e", "#7a5af8", "#14a3c7", "#d9467e", "#3d8b3d", "#ef6c2f", "#4458d6", "#8a6d3b", "#2b9aa0", "#6d6f78", "#c14f9c"];

export const toolColor = (i: number) => ICON_COLORS[i % ICON_COLORS.length];
export const toolIndex = (name: string) => TOOLS.findIndex((t) => t[0] === name);

const PATHS: Record<Glyph, React.ReactNode> = {
  globe: (<><circle cx={12} cy={12} r={8} /><path d="M4 12h16M12 4c2.5 2.6 2.5 13.4 0 16M12 4c-2.5 2.6-2.5 13.4 0 16" /></>),
  people: (<><circle cx={9} cy={9} r={3} /><circle cx={16.5} cy={10} r={2.3} /><path d="M3.5 19c.8-3.2 3-4.8 5.5-4.8s4.7 1.6 5.5 4.8M14.5 15c2.6-.4 4.6.9 5.5 3.6" /></>),
  mail: (<><rect x={3.5} y={6} width={17} height={12} rx={2} /><path d="M4 7l8 6 8-6" /></>),
  calendar: (<><rect x={4} y={5.5} width={16} height={14} rx={2} /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>),
  chart: (<><path d="M5 19V11M10 19V6M15 19v-5M20 19V9" /></>),
  grid: (<><rect x={4} y={5} width={16} height={14} rx={1.5} /><path d="M4 10h16M4 14.5h16M10 5v14" /></>),
  search: (<><circle cx={10.5} cy={10.5} r={5.5} /><path d="M15 15l4.5 4.5" /></>),
  image: (<><rect x={4} y={5} width={16} height={14} rx={2} /><path d="M4.5 17l5-5 4 4 2.5-2.5 3.5 3.5" /><circle cx={15.5} cy={9} r={1.4} /></>),
  megaphone: (<><path d="M4 10v4h3l7 4V6l-7 4H4z" /><path d="M17 9.5c1.3.8 1.3 4.2 0 5" /></>),
  kanban: (<><rect x={4} y={5} width={4.5} height={14} rx={1} /><rect x={9.75} y={5} width={4.5} height={9} rx={1} /><rect x={15.5} y={5} width={4.5} height={11} rx={1} /></>),
  doc: (<><path d="M7 3.5h7l4 4v13H7z" /><path d="M14 3.5v4h4M9.5 12h6M9.5 15.5h6" /></>),
  form: (<><rect x={4} y={5} width={4} height={4} rx={1} /><rect x={4} y={14} width={4} height={4} rx={1} /><path d="M11 7h9M11 16h9" /></>),
  link: (<><path d="M10 14l4-4M8.5 11.5l-2 2a3 3 0 004 4l2-2M15.5 12.5l2-2a3 3 0 00-4-4l-2 2" /></>),
  camera: (<><rect x={3.5} y={7} width={17} height={12} rx={2} /><path d="M8.5 7l1.5-2.5h4L15.5 7" /><circle cx={12} cy={13} r={3.3} /></>),
};

export const AppIcon = ({ glyph, color, size = 72, style }: { glyph: Glyph; color: string; size?: number; style?: React.CSSProperties }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.26, background: `linear-gradient(150deg, ${color} 0%, ${color} 55%, color-mix(in srgb, ${color} 78%, #000) 100%)`, boxShadow: `0 ${size * 0.12}px ${size * 0.3}px rgba(25,27,24,0.18), inset 0 1px 0 rgba(255,255,255,0.25)`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, ...style }}>
    <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[glyph]}
    </svg>
  </div>
);

/** Ícone de uma ferramenta pelo índice em TOOLS. */
export const ToolIcon = ({ i, size = 72, style }: { i: number; size?: number; style?: React.CSSProperties }) => (
  <AppIcon glyph={TOOLS[i % TOOLS.length][1]} color={toolColor(i)} size={size} style={style} />
);
