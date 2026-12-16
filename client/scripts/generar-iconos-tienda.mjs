// Genera las fuentes de iconos/splash de la app de tienda desde los
// activos de marca del cliente (mascota y wordmark MARIACHI).
// Salida: client/assets/{icon,splash,splash-dark}.png
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const CLIENT = process.argv[2];
const CREAM = { r: 253, g: 246, b: 236, alpha: 1 }; // #fdf6ec

// 1) Mascota con fondo transparente: inundación desde los bordes
//    sobre los píxeles casi blancos + suavizado del canal alfa.
const mascotPath = `${CLIENT}/src/assets/mascot-recibido.webp`;
const { data, info } = await sharp(mascotPath)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, CH = info.channels;
const isWhite = (i) => data[i] >= 242 && data[i + 1] >= 242 && data[i + 2] >= 242;
const alpha = new Uint8Array(W * H).fill(255);
const seen = new Uint8Array(W * H);
const stack = [];
for (let x = 0; x < W; x++) { stack.push(x, (H - 1) * W + x); }
for (let y = 0; y < H; y++) { stack.push(y * W, y * W + W - 1); }
while (stack.length) {
  const p = stack.pop();
  if (seen[p]) continue;
  seen[p] = 1;
  const i = p * CH;
  if (!isWhite(i)) continue;
  alpha[p] = 0;
  const x = p % W, y = (p / W) | 0;
  if (x > 0) stack.push(p - 1);
  if (x < W - 1) stack.push(p + 1);
  if (y > 0) stack.push(p - W);
  if (y < H - 1) stack.push(p + W);
}
const alphaPng = await sharp(Buffer.from(alpha), {
  raw: { width: W, height: H, channels: 1 },
})
  .blur(1)
  .png()
  .toBuffer();
const mascotCut = await sharp(mascotPath)
  .ensureAlpha()
  .joinChannel(alphaPng)
  .png()
  .toBuffer();

// 2) Wordmark con alfa desde luminancia (negro sobre blanco → negro
//    con alfa), para componerlo sobre el crema sin caja blanca.
const wmPath = `${CLIENT}/src/assets/logo-wordmark.jpg`;
const wmMeta = await sharp(wmPath).metadata();
const wmAlpha = await sharp(wmPath).grayscale().negate().png().toBuffer();
const wordmark = await sharp({
  create: { width: wmMeta.width, height: wmMeta.height, channels: 3, background: { r: 0, g: 0, b: 0 } },
})
  .joinChannel(wmAlpha)
  .png()
  .toBuffer();

await mkdir(`${CLIENT}/assets`, { recursive: true });

// 3) Icono 1024×1024: crema de la casa + mascota centrada.
const mascotIcon = await sharp(mascotCut).resize(880, 880).png().toBuffer();
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: CREAM } })
  .composite([{ input: mascotIcon, left: 72, top: 72 }])
  .png()
  .toFile(`${CLIENT}/assets/icon.png`);

// 4) Splash 2732×2732: crema + mascota + wordmark debajo.
const mascotSplash = await sharp(mascotCut).resize(1080, 1080).png().toBuffer();
const wmSplash = await sharp(wordmark).resize(1560).png().toBuffer();
const wmMeta2 = await sharp(wmSplash).metadata();
await sharp({ create: { width: 2732, height: 2732, channels: 4, background: CREAM } })
  .composite([
    { input: mascotSplash, left: (2732 - 1080) / 2, top: 640 },
    { input: wmSplash, left: Math.round((2732 - wmMeta2.width) / 2), top: 1820 },
  ])
  .png()
  .toFile(`${CLIENT}/assets/splash.png`);
await sharp(`${CLIENT}/assets/splash.png`).png().toFile(`${CLIENT}/assets/splash-dark.png`);
console.log("assets listos: icon.png, splash.png, splash-dark.png");
