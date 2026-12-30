import {
  Body, Caption, CameraPush, Closer, DrawLine, Fundo, IrisReveal, KineticTitle, Label, MaskReveal, Rule, SiteFrame,
  smoothPath, Stage, prog, useSeconds, type VideoProps,
} from "./kit";

// Composição ESCRITA À MÃO para validar a fundação do gerador de vídeos (Plano 1): só usa o kit, nunca cor
// nem fonte. Mesmo formato que o diretor de vídeo vai produzir: um único `export const Video`.
// Exemplo com startup fictícia (Fluxa); a duração vem da timeline.

const Pulso = ({ start }: { start: number }) => {
  const t = useSeconds();
  const d = smoothPath([[90, 1200], [330, 1200], [400, 1040], [520, 1380], [600, 1200], [990, 1200]]);
  return <DrawLine d={d} progress={prog(t, start, 1.6)} papel="destaque" tema="escuro" width={12} />;
};

const Abertura = () => (
  <CameraPush start={0} end={5.2}>
    <Fundo tema="escuro" />
    <Label text="03:12 · madrugada" start={0.2} top={420} papel="destaque" tema="escuro" />
    <KineticTitle text="Sua API caiu às 3h." start={0.5} size={124} tema="escuro" top={520} entrada="slam" />
    <KineticTitle text="Você soube às 9h." start={2.4} size={124} tema="escuro" top={800} entrada="subir" enfase={["9h"]} />
    <Pulso start={3.4} />
  </CameraPush>
);

const Virada = ({ start }: { start: number }) => {
  const t = useSeconds();
  return (
    <IrisReveal start={start} at={[600, 1200]}>
      <CameraPush start={start} end={start + 6}>
        <Fundo tema="claro" />
        <KineticTitle text="A Fluxa avisa antes do primeiro cliente reclamar." start={start + 0.6} size={104} top={460} entrada="mascara" enfase={["antes"]} />
        <Rule progress={prog(t, start + 2.4, 1)} top={1060} left={90} width={600} />
        <Body text="Monitoramento de APIs com alerta no canal que o seu time já usa." start={start + 3} top={1120} />
      </CameraPush>
    </IrisReveal>
  );
};

const Site = ({ start, image }: { start: number; image: string | undefined }) => (
  <MaskReveal start={start} from="baixo">
    <CameraPush start={start} end={start + 6}>
      <Fundo tema="claro" />
      <Label text="fluxa.adremai.site" start={start + 0.3} top={300} />
      {image ? <SiteFrame file={image} start={start + 0.4} dur={5} />
        : <KineticTitle text="Três minutos para configurar." start={start + 0.4} size={110} top={700} entrada="subir" />}
    </CameraPush>
  </MaskReveal>
);

const Fecho = ({ start }: { start: number }) => (
  <MaskReveal start={start} from="cima">
    <CameraPush start={start} end={start + 7}>
      <Fundo tema="escuro" />
      <Closer start={start + 0.2} />
    </CameraPush>
  </MaskReveal>
);

export const Video = (props: VideoProps) => {
  const image = props.images[0];
  // Camadas com tempo absoluto: cada bloco nasce da anterior por máscara (sem Sequence, o tempo do kit é o do vídeo).
  return (
    <Stage props={props} tema="escuro">
      <Abertura />
      <Virada start={5} />
      <Site start={11} image={image} />
      <Fecho start={17} />
      <Caption tema="claro" visivel={false} />
    </Stage>
  );
};
