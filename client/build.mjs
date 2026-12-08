// Compilación del cliente (Bun.build + plugin de Tailwind).
// Equivalente local de `buildClient()` del SDK de Muse: mismo punto
// de entrada, mismo outdir (client/dist), mismo modo producción y
// mismo esquema de nombres de assets. Se corre con:
//   bun run build:client
// y también lo corre el Dockerfile de Render.

import { $ } from "bun";
import tailwindPlugin from "bun-plugin-tailwind";
import { basename, join } from "node:path";
import { cp, rm } from "node:fs/promises";

// 1) Regenerar client/src/fields.ts desde los esquemas zod del
//    servidor (atributos de input que App.tsx esparce en sus <input>).
await $`bun ./scripts/gen-fields.ts`;

// 2) Limpiar y compilar.
const OUTDIR = "./client/dist";
await rm(OUTDIR, { force: true, recursive: true });
const result = await Bun.build({
  entrypoints: ["./client/index.html"],
  outdir: OUTDIR,
  minify: true,
  // División en trozos: los import() dinámicos (mapa, vistas del
  // personal) salen en archivos aparte que el navegador pide solo
  // cuando se necesitan; el resto compartido va en trozos comunes.
  splitting: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("buildClient() failed; see logged diagnostics");
}

// 3) Re-prefijar las URLs de assets: Bun emite los assets importados
//    como ./<nombre>-<hash>.<ext> aunque el archivo viva en assets/;
//    el JS/CSS generado debe apuntar a ./assets/<nombre>-<hash>.<ext>.
const assetFiles = result.outputs
  .filter((output) => output.kind === "asset")
  .map((output) => basename(output.path));
for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) await Bun.write(output.path, text);
}

// 4) Copiar los archivos públicos (manifest PWA, icono) a dist/ e
//    inyectar sus <link> en el HTML compilado (Bun los trataría como
//    assets si estuvieran en el HTML de origen).
await cp("./client/public", join(OUTDIR), { recursive: true });
const builtIndex = join(OUTDIR, "index.html");
let indexHtml = await Bun.file(builtIndex).text();
indexHtml = indexHtml.replace(
  "</head>",
  '    <link rel="icon" type="image/x-icon" href="/favicon.ico" />\n    <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />\n    <link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png" />\n    <link rel="icon" href="/icon.webp" />\n    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />\n    <meta name="apple-mobile-web-app-title" content="Mariachi Delivery" />\n    <link rel="manifest" href="/manifest.webmanifest" />\n  </head>',
);
await Bun.write(builtIndex, indexHtml);
console.log("Cliente compilado en ./client/dist");
