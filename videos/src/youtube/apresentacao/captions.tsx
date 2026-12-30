// Legenda na tela (versão legendada): bloco atual da narração, embaixo e ao centro, numa pílula escura.
import { useCurrentFrame } from "remotion";
import { FPS, SANS } from "../theme";
import { CAPTIONS } from "./timeline";

export const Captions = () => {
  const t = useCurrentFrame() / FPS;
  const cap = CAPTIONS.find((c) => t >= c.start - 0.05 && t <= c.end + 0.25);
  if (!cap) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 64, display: "flex", justifyContent: "center", zIndex: 200 }}>
      <div style={{ maxWidth: 1300, padding: "14px 30px", borderRadius: 18, backgroundColor: "rgba(18,19,16,0.86)", color: "#fff", fontFamily: SANS, fontSize: 46, fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.25, textAlign: "center", boxShadow: "0 14px 40px rgba(0,0,0,0.3)" }}>{cap.text}</div>
    </div>
  );
};
