/**
 * Build of the real app for help screenshots. Identical to the main config
 * except for three things:
 *
 *   - src/lib/supabase is replaced by the in-memory stub, so pages render the
 *     fictional fixtures and nothing reaches a database;
 *   - environment files are read from this folder, which has none, so the
 *     build carries no Supabase keys and no monitoring DSN, and an error in the
 *     demo is never reported as a production error;
 *   - the link back to an inspection, in the text of an issue, names the site
 *     people use, not the demo's own address.
 */
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import path from "path";

const root = path.resolve(__dirname, "../..");

const siteAddress: Plugin = {
  name: "site-address",
  enforce: "pre",
  transform(code, id) {
    if (!id.split("?")[0].endsWith("/inspection/synthesis-card.tsx")) return;
    const origin = "${window.location.origin}";
    if (!code.includes(origin)) this.error("The link back to the inspection has moved: see siteAddress.");
    return { code: code.replace(origin, "https://avalux.pt"), map: null };
  },
};

export default defineConfig({
  root,
  envDir: __dirname,
  plugins: [
    siteAddress,
    TanStackRouterVite({
      routesDirectory: path.join(root, "src/routes"),
      generatedRouteTree: path.join(root, "src/routeTree.gen.ts"),
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: [
      { find: /^@\/lib\/supabase$/, replacement: path.join(__dirname, "supabase-mock.ts") },
      { find: "@", replacement: path.join(root, "src") },
    ],
  },
  server: { port: 5198, strictPort: true },
});
