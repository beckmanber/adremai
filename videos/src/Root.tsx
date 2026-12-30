import { Composition, staticFile, Still } from "remotion";
import { Video as MarcaExemplo } from "./marca/Exemplo";
import { EXEMPLO_PROPS } from "./marca/exemplo-props";
import type { VideoProps } from "./marca/kit";
import { LogoIntro } from "./LogoIntro";
import { REEL_C1_SECONDS, ReelC1 } from "./reels/ReelC1";
import { REEL_C2_SECONDS, ReelC2 } from "./reels/ReelC2";
import { REEL_C3_SECONDS, ReelC3 } from "./reels/ReelC3";
import { REEL_C3_HOOK_SECONDS, ReelC3Hook } from "./reels/ReelC3Hook";
import { calculateReelMetadata, ReelCover, ReelEditorial, type ReelEditorialProps } from "./editorial/ReelEditorial";
import { SAMPLE_SCRIPT } from "../../src/lib/content/sample";
import { CAROUSEL_SIZE, CarouselSlideView, type CarouselProps } from "./carousel/Carousel";
import { O_QUE_E_O_ADREMAI } from "./carousel/o-que-e-o-adremai";
import { STORY_SIZE, StoryView, type StoryProps } from "./story/Story";
import { YoutubeTeaser, YT_DURATION_FRAMES } from "./youtube/YoutubeTeaser";
import { DORES_DURATION_FRAMES, YoutubeDores } from "./youtube/dores/YoutubeDores";
import { ESCALA_DURATION_FRAMES, YoutubeEscala } from "./youtube/escala/YoutubeEscala";
import { FUNIL_DURATION_FRAMES, YoutubeFunil } from "./youtube/funil/YoutubeFunil";
import { TEMPO_DURATION_FRAMES, YoutubeTempo } from "./youtube/tempo/YoutubeTempo";
import { TEASER2_DURATION_FRAMES, YoutubeTeaser2 } from "./youtube/teaser2/YoutubeTeaser2";
import { ANUNCIOS_DURATION_FRAMES, YoutubeAnuncios } from "./youtube/anuncios/YoutubeAnuncios";
import { APRESENTACAO_FRAMES, YoutubeApresentacao } from "./youtube/apresentacao/YoutubeApresentacao";
import { InstagramCover, type ThumbProps, YoutubeThumb } from "./youtube/thumbs/Thumbs";
import { YoutubeBanner } from "./youtube/thumbs/Banner";
import { EC_FPS, EC_FRAMES, EditorialCinetico, EditorialCineticoCapa } from "./testes/editorial-cinetico/EditorialCinetico";
import { ENA_FPS, ENA_FRAMES, EmpresaNoAr, EmpresaNoArCapa } from "./reels/empresa-no-ar/EmpresaNoAr";


const SAMPLE_PROPS: ReelEditorialProps = { script: SAMPLE_SCRIPT, seed: "exemplo", narration: null };

/** Último roteiro gerado pelo laboratório (videos/public/ultimo-roteiro.json, fora do git), para revisar no Studio. */
const ultimoMetadata: typeof calculateReelMetadata = async (opts) => {
  const res = await fetch(staticFile("ultimo-roteiro.json")).catch(() => null);
  const last = res?.ok ? ((await res.json().catch(() => null)) as Partial<ReelEditorialProps> | null) : null;
  const props = last?.script ? { ...opts.props, script: last.script, seed: last.seed ?? opts.props.seed, narration: last.narration ?? null } : opts.props;
  return { ...(await calculateReelMetadata({ ...opts, props })), props };
};

export const RemotionRoot = () => {
  return (
    <>
      {/* Gerador de vídeos (Plano 1): composição escrita à mão sobre o kit neutro, com marca fictícia. */}
      <Composition id="MarcaExemplo" component={MarcaExemplo} width={1080} height={1920} fps={30} durationInFrames={24 * 30}
        defaultProps={EXEMPLO_PROPS} calculateMetadata={({ props }: { props: VideoProps }) => ({ durationInFrames: Math.round(props.timeline.duration * 30) })} />
      {/* Primeiro post do Instagram, opção A: feed 4:5 com a frase embaixo. */}
      <Composition
        id="LogoIntro"
        component={LogoIntro}
        durationInFrames={480}
        fps={60}
        width={1080}
        height={1350}
        defaultProps={{ tagline: "seu cofundador de IA" }}
      />
      {/* Opção B: quadrado, só a marca. */}
      <Composition
        id="LogoIntroQuadrado"
        component={LogoIntro}
        durationInFrames={480}
        fps={60}
        width={1080}
        height={1080}
        defaultProps={{ tagline: null }}
      />
      {/* Opção C: quadrado com o ponto em tinta laranja da Claude e respingos. */}
      <Composition
        id="LogoIntroTinta"
        component={LogoIntro}
        durationInFrames={480}
        fps={60}
        width={1080}
        height={1080}
        defaultProps={{ tagline: null, paint: true }}
      />
      {/* Reels 9:16 com mais motion. */}
      <Composition id="ReelC1" component={ReelC1} durationInFrames={REEL_C1_SECONDS * 60} fps={60} width={1080} height={1920} />
      <Composition id="ReelC2" component={ReelC2} durationInFrames={Math.round(REEL_C2_SECONDS * 60)} fps={60} width={1080} height={1920} />
      <Composition id="ReelC3" component={ReelC3} durationInFrames={Math.round(REEL_C3_SECONDS * 60)} fps={60} width={1080} height={1920} />
      {/* C3 com gancho de abertura (uma composição por frase). */}
      <Composition
        id="ReelC3GanchoIgual"
        component={ReelC3Hook}
        durationInFrames={Math.round(REEL_C3_HOOK_SECONDS * 60)}
        fps={60}
        width={1080}
        height={1920}
        defaultProps={{ lines: ["Empreender nunca", "mais vai ser igual."] }}
      />
      <Composition
        id="ReelC3GanchoSozinho"
        component={ReelC3Hook}
        durationInFrames={Math.round(REEL_C3_HOOK_SECONDS * 60)}
        fps={60}
        width={1080}
        height={1920}
        defaultProps={{ lines: ["Empreender sozinho", "ficou no passado."] }}
      />
      {/* Instagram autônomo (D42): reel e capa montados a partir do roteiro estruturado e validado. */}
      <Composition
        id="ReelEditorial"
        component={ReelEditorial}
        durationInFrames={900}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={SAMPLE_PROPS}
        calculateMetadata={calculateReelMetadata}
      />
      <Composition
        id="ReelUltimoGerado"
        component={ReelEditorial}
        durationInFrames={900}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={SAMPLE_PROPS}
        calculateMetadata={ultimoMetadata}
      />
      {/* Teaser do YouTube (29/11/2026): 16:9, desenhado em 1080p e renderizado com --scale=2 (4K). */}
      {/* Capas dos vídeos do YouTube: thumbnail 1280×720 e capa do Instagram 1080×1920 (prop video). */}
      <Still id="YoutubeBanner" component={YoutubeBanner} width={2560} height={1440} defaultProps={{ guides: false }} />
      <Still id="YoutubeThumb" component={YoutubeThumb} width={1280} height={720} defaultProps={{ video: "teaser" } satisfies ThumbProps} />
      <Still id="InstagramCover" component={InstagramCover} width={1080} height={1920} defaultProps={{ video: "teaser" } satisfies ThumbProps} />
      <Composition id="YoutubeApresentacao" component={YoutubeApresentacao} durationInFrames={APRESENTACAO_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ captions: false, withAudio: true }} />
      <Composition id="YoutubeAnuncios" component={YoutubeAnuncios} durationInFrames={ANUNCIOS_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeTeaser2" component={YoutubeTeaser2} durationInFrames={TEASER2_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeTempo" component={YoutubeTempo} durationInFrames={TEMPO_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeFunil" component={YoutubeFunil} durationInFrames={FUNIL_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeEscala" component={YoutubeEscala} durationInFrames={ESCALA_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeDores" component={YoutubeDores} durationInFrames={DORES_DURATION_FRAMES} fps={30} width={1920} height={1080} defaultProps={{ withAudio: true }} />
      <Composition id="YoutubeTeaser" component={YoutubeTeaser} durationInFrames={YT_DURATION_FRAMES} fps={30} width={1920} height={1080} />
      {/* Carrossel 4:5: um Still por slide (prop index); o render exporta cada um como JPEG. */}
      <Still id="Carrossel" component={CarouselSlideView} {...CAROUSEL_SIZE} defaultProps={{ slides: O_QUE_E_O_ADREMAI, index: 0, handle: "@adremai" } satisfies CarouselProps} />
      {/* Teste de editorial cinético (08/12/2026): "O que é o Adremai" refeito. */}
      <Composition id="TesteEditorialCinetico" component={EditorialCinetico} durationInFrames={EC_FRAMES} fps={EC_FPS} width={1080} height={1920} />
      <Still id="TesteEditorialCineticoCapa" component={EditorialCineticoCapa} width={1080} height={1920} />
      <Composition id="ReelEmpresaNoAr" component={EmpresaNoAr} durationInFrames={ENA_FRAMES} fps={ENA_FPS} width={1080} height={1920} />
      <Still id="ReelEmpresaNoArCapa" component={EmpresaNoArCapa} width={1080} height={1920} />
      <Still id="ReelCapa" component={ReelCover} width={1080} height={1920} defaultProps={SAMPLE_PROPS} />
      {/* Stories 9:16 dos destaques do perfil e as capas dos destaques. */}
      <Still id="Story" component={StoryView} {...STORY_SIZE} defaultProps={{ frame: { kind: "afirmacao", kicker: "Comece aqui", title: ["Oi. Eu sou", "o Adremai."], accent: "Adremai" }, theme: "entrega" } satisfies StoryProps} />
    </>
  );
};
