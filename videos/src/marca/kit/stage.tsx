import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { AbsoluteFill, cancelRender, continueRender, delayRender, staticFile, useCurrentFrame } from "remotion";
import { BrandProvider, cor, useBrand, type Tema, type VideoProps } from "./brand";

// Palco 1080×1920. Área segura do Reel: a interface do Instagram cobre o rodapé e a lateral direita.
export const W = 1080;
export const H = 1920;
export const SAFE = { top: 220, bottom: 1920 - 380, left: 90, right: 1080 - 150 } as const;

function useKitFonts(fonts: VideoProps["fonts"]) {
  const [handle] = useState(() => delayRender("fontes da marca"));
  useEffect(() => {
    Promise.all(fonts.map(async (f) => {
      const face = new FontFace(f.family, `url(${staticFile(`fonts/${f.file}`)})`, { weight: f.weight, style: f.style });
      document.fonts.add(await face.load());
    })).then(() => continueRender(handle)).catch((e) => cancelRender(e instanceof Error ? e : new Error(`fonte da marca não carregou: ${String(e)}`)));
    // Fonte da marca que não carrega CANCELA o render: cair na fonte genérica seria vídeo fora da marca.
  }, [fonts, handle]);
}

/** Raiz de todo vídeo: fornece a marca ao kit e carrega as fontes do pacote. */
export const Stage = ({ props, tema = "claro", children }: { props: VideoProps; tema?: Tema; children: ReactNode }) => {
  useKitFonts(props.fonts);
  return (
    <BrandProvider value={props}>
      <AbsoluteFill data-video-stage="" style={{ backgroundColor: cor(props.brand, "fundo", tema), overflow: "hidden" }}>{children}</AbsoluteFill>
    </BrandProvider>
  );
};

/** Fundo de um bloco num tema (alternar claro e escuro entre blocos). */
export const Fundo = ({ tema, children }: { tema: Tema; children?: ReactNode }) => {
  const b = useBrand();
  return <AbsoluteFill style={{ backgroundColor: cor(b, "fundo", tema) }}>{children}</AbsoluteFill>;
};

/** Marcador lido pelo render (onBrowserLog) para o relatório de estouro do QA. */
export const QA_MARK = "__VIDEO_QA__";
// Capturado ao carregar o kit, antes da composição (que não pode usar console): o relatório não pode ser silenciado.
const report = console.log.bind(console);

/**
 * Mede o elemento a cada quadro pela GEOMETRIA DE LAYOUT no palco (offsetLeft/Top/Width/Height), que ignora câmera e
 * animações de entrada: só acusa texto mais largo que a própria caixa ou caixa fora da área segura do Reel.
 */
export function useOverflowProbe(ref: RefObject<HTMLElement | null>, element: string) {
  const frame = useCurrentFrame();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let x = 0;
    let y = 0;
    // Soma até o palco: o Remotion pode posicionar a página fora da tela nos primeiros quadros de cada aba.
    for (let n: HTMLElement | null = el; n && !n.hasAttribute("data-video-stage"); n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
    const out = Math.max(el.scrollWidth - el.clientWidth, SAFE.left - x, x + el.offsetWidth - SAFE.right, SAFE.top - y, y + el.offsetHeight - SAFE.bottom, 0);
    if (out > 2) report(QA_MARK + JSON.stringify({ frame, element, overflowPx: Math.round(out) }));
  }, [frame, ref, element]);
}
