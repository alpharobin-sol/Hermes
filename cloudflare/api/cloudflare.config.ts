// HERMES_API_IMAGE: the digest-pinned image pushed with `cf containers push`, set in the shell at deploy.
import { bindings, defineConfig, defineContainer, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const api = defineContainer({
  name: "hermes-api",
  schedulingPolicy: "durable-object",
  images: { base: { reference: process.env.HERMES_API_IMAGE ?? "" } },
});

export default defineConfig({
  worker: {
    name: "hermes-api",
    entrypoint,
    compatibilityDate: "2026-12-31",
    domains: ["api.hermesagg.xyz"],
    workersDev: true,
    triggers: [triggers.scheduled({ schedule: "* * * * *" })],
    env: {
      API: bindings.durableObject({ worker: "hermes-api", exportName: "ApiContainer" }),
    },
    exports: { ApiContainer: exports.durableObject({ storage: "sqlite", container: api }) },
  },
  containers: [api],
});
