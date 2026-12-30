import type React from "react";
import type { SceneId } from "../timeline";
import { Abertura } from "./abertura";
import { Autonomo } from "./autonomo";
import { Crescimento } from "./crescimento";
import { Documentos } from "./documentos";
import { Fecho } from "./fecho";
import { Ideia } from "./ideia";
import { Noite } from "./noite";
import { Portfolio } from "./portfolio";
import { Site } from "./site";
import { Tarefas } from "./tarefas";

export const SCENE_COMPONENTS: Record<SceneId, React.FC> = {
  abertura: Abertura,
  ideia: Ideia,
  autonomo: Autonomo,
  site: Site,
  documentos: Documentos,
  tarefas: Tarefas,
  noite: Noite,
  crescimento: Crescimento,
  portfolio: Portfolio,
  fecho: Fecho,
};
