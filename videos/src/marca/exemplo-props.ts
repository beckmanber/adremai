import type { VideoProps } from "./kit";

// Props de pré-visualização do Exemplo no Remotion Studio (startup FICTÍCIA Fluxa). Espelha
// tests/fixtures/video/marca-ficticia.json depois de passar por videoBrandFrom.
export const EXEMPLO_PROPS: VideoProps = {
  brand: {
    cores: { fundo: "#f4f6f5", texto: "#1b2121", primaria: "#0e5a5a", destaque: "#e8674a", suave: "#5e6b6a", escuro: { fundo: "#0f1414", texto: "#eef2f1" } },
    fonteTitulo: "Space Grotesk",
    fonteTexto: "IBM Plex Sans",
    raioPx: 8,
    simboloSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M4 32 L20 32 L26 18 L38 46 L44 32 L60 32" fill="none" stroke="#0E5A5A" stroke-width="5"/></svg>',
    nome: "Fluxa",
    siteUrl: "https://fluxa.adremai.site",
  },
  timeline: { duration: 24, words: [], audio: null },
  fonts: [],
  images: [],
};
