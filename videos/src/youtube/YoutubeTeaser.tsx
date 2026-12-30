// Teaser do YouTube (29/11/2026): ~1:46 em 1920×1080 a 30 fps, renderizado com --scale=2 (3840×2160).
// Spec: docs/superpowers/specs/2026-11-29-video-youtube-teaser-design.md
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../reels/kit";
import { TeaserAudio } from "./audio";
import { SCENE_COMPONENTS } from "./scenes";
import { C, FPS } from "./theme";
import { SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const YT_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

export const YoutubeTeaser: React.FC = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper }}>
      {SCENES.map((s) => {
        const Scene = SCENE_COMPONENTS[s.id];
        return (
          <Sequence key={s.id} name={s.id} from={Math.round(startOf(s.id) * FPS)} durationInFrames={Math.round(s.seconds * FPS)}>
            <Scene />
          </Sequence>
        );
      })}
      <TeaserAudio />
    </AbsoluteFill>
  );
};
