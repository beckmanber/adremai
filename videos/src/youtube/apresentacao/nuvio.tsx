// Startup fictícia "Nuvio" (agenda inteligente para clínicas): a mesma dos Reels (`DEMO_BUSINESS`), escolhida pelo
// fundador para o vídeo longo (01/12/2026). Paleta e símbolo próprios, diferentes dos do Adremai.
export const NUVIO = { blue: "#2c5a86", sky: "#cfe2f1", cream: "#f6f0e6", ink: "#14212f", coral: "#e8866a" } as const;

/** Símbolo da Nuvio: uma nuvem arredondada que forma um "n". `draw` (0–1) desenha o traço. */
export const NuvioMark = ({ size = 48, draw = 1, bg = true }: { size?: number; draw?: number; bg?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 100 100">
    {bg ? <rect width={100} height={100} rx={24} fill={NUVIO.blue} /> : null}
    <path d="M26 72 L26 50 C26 34 40 28 50 34 C56 24 74 26 76 42 C76 50 76 60 76 72" fill="none" stroke={bg ? NUVIO.cream : NUVIO.blue} strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
    <circle cx={51} cy={72} r={6.5 * Math.min(1, Math.max(0, (draw - 0.85) / 0.15))} fill={NUVIO.coral} />
  </svg>
);
