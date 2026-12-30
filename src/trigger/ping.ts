import { task } from "@trigger.dev/sdk";

// Task de verificação da conexão com o Trigger.dev: sem banco, sem rede, sem custo de IA.
export const ping = task({
  id: "ping",
  maxDuration: 60,
  run: async (payload: { message?: string }, { ctx }) => ({
    ok: true,
    echo: payload.message ?? "pong",
    runId: ctx.run.id,
    environment: ctx.environment.type,
  }),
});
