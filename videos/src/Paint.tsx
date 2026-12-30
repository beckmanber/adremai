// Respingos de tinta com física simples: gotas em trajetória balística sob gravidade,
// esticadas na direção da velocidade enquanto voam e achatadas em manchas ao tocar o chão.
// Coordenadas no mundo da palavra (origem na linha de base), então a câmera afasta as manchas junto com as letras.

/** Laranja da Claude. */
export const CLAUDE_ORANGE = "#D97757";

/** Gravidade em px/s² no mundo da palavra (mesma ordem de grandeza da queda do ponto). */
const G = 9000;

/** Gerador determinístico: o mesmo respingo em todo render. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

type Drop = {
  vx: number;
  vy: number;
  r: number;
  /** Profundidade no chão: a gota pousa um pouco à frente da linha de base (y positivo = mais perto da câmera). */
  floor: number;
};

export type SplashSpec = {
  /** Instante do impacto, em segundos. */
  at: number;
  /** Ponto de origem das gotas (mundo da palavra; y negativo = acima do chão). */
  x: number;
  y: number;
  count: number;
  seed: number;
  /** Faixa de velocidade inicial (px/s). */
  speed: [number, number];
  /** Faixa de ângulo acima da horizontal, em graus. */
  angle: [number, number];
  /** Faixa de raio das gotas (px). */
  radius: [number, number];
  /** 0 = espalha para os dois lados; 1 = só para a direita. */
  forward?: number;
};

function drops(spec: SplashSpec): Drop[] {
  const rand = rng(spec.seed);
  const lerp = ([a, b]: [number, number]) => a + (b - a) * rand();
  return Array.from({ length: spec.count }, () => {
    const side = rand() < (spec.forward ?? 0) * 0.5 + 0.5 ? 1 : -1;
    const theta = (lerp(spec.angle) * Math.PI) / 180;
    const v = lerp(spec.speed);
    // Gotas maiores saem mais devagar (mais massa, menos energia por volume).
    const r = lerp(spec.radius);
    const slow = 1 - 0.35 * ((r - spec.radius[0]) / Math.max(1, spec.radius[1] - spec.radius[0]));
    return {
      vx: side * v * Math.cos(theta) * slow,
      vy: -v * Math.sin(theta) * slow,
      r,
      floor: 10 + rand() * 34,
    };
  });
}

/** Gotas em voo e manchas no chão de um respingo, no instante t. */
export const Splash = ({ spec, t }: { spec: SplashSpec; t: number }) => {
  const dt = t - spec.at;
  if (dt <= 0) return null;
  return (
    <>
      {drops(spec).map((d, i) => {
        // y(τ) = y0 + vy·τ + G·τ²/2; pousa quando atinge a altura do chão dela.
        const floorY = d.floor;
        const a = G / 2;
        const b = d.vy;
        const c = spec.y - floorY;
        const landT = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
        const flying = dt < landT;
        const tau = Math.min(dt, landT);
        const x = spec.x + d.vx * tau;
        const y = spec.y + d.vy * tau + a * tau * tau;

        if (flying) {
          const vy = d.vy + G * tau;
          const speed = Math.hypot(d.vx, vy);
          const stretch = 1 + Math.min(1.6, speed / 2600);
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: x - d.r,
                top: y - d.r,
                width: d.r * 2,
                height: d.r * 2,
                borderRadius: "50%",
                backgroundColor: CLAUDE_ORANGE,
                rotate: `${Math.atan2(vy, d.vx)}rad`,
                scale: `${stretch} ${1 / Math.sqrt(stretch)}`,
              }}
            />
          );
        }

        // Ao pousar, a gota se espalha rápido e para: mancha achatada pela perspectiva do chão.
        const spread = Math.min(1, (dt - landT) / 0.06);
        const w = d.r * 2 * (1 + 0.5 * spread);
        const h = d.r * 2 * (1 - 0.62 * spread);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - w / 2 + Math.sign(d.vx) * d.r * 0.3 * spread,
              top: floorY - h / 2,
              width: w,
              height: h,
              borderRadius: "50%",
              backgroundColor: CLAUDE_ORANGE,
            }}
          />
        );
      })}
    </>
  );
};

/**
 * Poça sob o ponto no impacto: espalha rápido e, pela tensão superficial, recolhe de volta para a gota
 * (é o que permite o quique). `retract` = [início, fim] do recolhimento, em segundos.
 */
export const Puddle = ({
  x,
  at,
  size,
  t,
  retract,
  reach = 0.85,
}: {
  x: number;
  at: number;
  size: number;
  t: number;
  retract: [number, number];
  reach?: number;
}) => {
  const dt = t - at;
  if (dt <= 0 || t >= retract[1]) return null;
  const spread = 1 - Math.exp(-dt / 0.045);
  const back = t <= retract[0] ? 1 : 1 - ((t - retract[0]) / (retract[1] - retract[0])) ** 0.7;
  const w = size * (0.6 + reach * spread) * back;
  const h = w * 0.16;
  return (
    <div
      style={{
        position: "absolute",
        left: x - w / 2,
        top: -h / 2,
        width: w,
        height: h,
        borderRadius: "50%",
        backgroundColor: CLAUDE_ORANGE,
      }}
    />
  );
};
