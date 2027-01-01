import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { responseStoreServiceBinding } from "./cloudflare.config.ts";
import { fileURLToPath } from "node:url";
import { responseStoreAdapter } from "@vinext/cloudflare/cache/response-store-adapter";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";

export default defineConfig({
  // rpc-websockets (under @solana/web3.js) exports only "browser" and "node"
  // builds; the Worker takes its browser build.
  resolve: {
    alias: {
      "rpc-websockets": fileURLToPath(
        new URL("./node_modules/rpc-websockets/dist/index.browser.mjs", import.meta.url),
      ),
    },
  },
  plugins: [
    vinext({
      cache: responseStoreAdapter(),
      images: { optimizer: imagesOptimizer() },
    }),
    cloudflare({
      auxiliaryWorkers: [{ config: responseStoreServiceBinding }],
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
