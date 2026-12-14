// Shared by the built-in templates. Put in front of each one by the renderer.
// Everything a template draws must depend only on the time it is given: no clocks, no timers,
// no Math.random(). That is what makes frame N the same picture on every render.
const V = window.VIBE;
const P = V.params;
/** one "design pixel": templates are drawn for a 1080-line picture and scaled to the real one */
const U = (V.height / 1080) * (P.scale ?? 1);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeIn = (x) => Math.pow(clamp(x), 3);
const easeOutBack = (x) => { const c = 1.70158; const y = clamp(x) - 1; return 1 + (c + 1) * y * y * y + c * y * y; };
/** frame number of a time, the same rounding everywhere so events land on exact frames */
const frameOf = (seconds) => Math.round(seconds * V.fps);
/** 0 → 1 over the first `inS` seconds, 1 → 0 over the last `outS` */
const envelope = (t, inS, outS) => Math.min(clamp(t / inS), clamp((V.durationSeconds - t) / outS));
/** true while the opening or closing fade is running */
const fading = (t, inS, outS) => t < inS + 0.05 || t > V.durationSeconds - outS - 0.05;
/** a repeatable stand-in for Math.random() */
function seeded(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
function el(tag, style, text) { const node = document.createElement(tag); if (style) node.style.cssText = style; if (text !== undefined) node.textContent = text; return node; }
/** Pins a box to one of nine places on the screen, inside a margin. */
function anchor(node, position, margin = 64 * U) {
  const [v, h] = position === "center" ? ["center", "center"] : position.includes("-") ? position.split("-") : ["top", "bottom"].includes(position) ? [position, "center"] : ["center", position];
  node.style.position = "absolute";
  const tx = h === "center" ? "-50%" : "0";
  const ty = v === "center" ? "-50%" : "0";
  if (h === "left") node.style.left = margin + "px"; else if (h === "right") node.style.right = margin + "px"; else node.style.left = "50%";
  if (v === "top") node.style.top = margin + "px"; else if (v === "bottom") node.style.bottom = margin + "px"; else node.style.top = "50%";
  node.dataset.base = `translate(${tx}, ${ty})`;
  node.style.transform = node.dataset.base;
  node.style.transformOrigin = `${h === "center" ? "50%" : h} ${v === "center" ? "50%" : v}`;
  return { h, v };
}
/** Squares or circles thrown outward from a point, falling as they go. `age` is seconds since the burst. */
function drawBurst(ctx, x, y, age, options) {
  const life = options.life ?? 0.9;
  if (age < 0 || age > life) return;
  const random = seeded(options.seed ?? 7);
  const k = age / life;
  for (let i = 0; i < options.count; i++) {
    const angle = random() * Math.PI * 2;
    const speed = (0.35 + random() * 0.65) * options.reach;
    const size = (0.5 + random() * 0.8) * options.size * (1 - 0.6 * k);
    const px = x + Math.cos(angle) * speed * easeOut(k);
    const py = y + Math.sin(angle) * speed * easeOut(k) + options.reach * 0.6 * k * k;
    ctx.globalAlpha = 1 - easeIn(k);
    ctx.fillStyle = options.colors[i % options.colors.length];
    if (options.shape === "circle") { ctx.beginPath(); ctx.arc(px, py, size / 2, 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), Math.round(size), Math.round(size));
  }
  ctx.globalAlpha = 1;
}
function fullCanvas() {
  const canvas = el("canvas", "position:absolute;left:0;top:0");
  canvas.width = V.width; canvas.height = V.height;
  document.body.appendChild(canvas);
  return canvas.getContext("2d");
}
/** "#rrggbb" or "#rrggbbaa" as a CSS colour, its opacity multiplied by `alpha` */
const tone = (hex, alpha = 1) => { const n = (i) => parseInt(hex.slice(i, i + 2), 16); return `rgba(${n(1)},${n(3)},${n(5)},${(hex.length === 9 ? n(7) / 255 : 1) * clamp(alpha)})`; };
/** "#rrggbb" made lighter (k above 1) or darker (below 1) */
const shade = (hex, k) => { const n = (i) => parseInt(hex.slice(i, i + 2), 16); const f = (v) => Math.round(clamp(k <= 1 ? v * k : v + (255 - v) * (k - 1), 0, 255)); return `rgb(${f(n(1))},${f(n(3))},${f(n(5))})`; };
/**
 * A square of grey specks, for grain and TV noise. It is solid, and laid on thinly as a whole:
 * specks that each had their own transparency would make the video file many times larger.
 */
function speckTile(seed, size = 384) {
  const tile = el("canvas"); tile.width = tile.height = size;
  const c = tile.getContext("2d"); const image = c.createImageData(size, size); const random = seeded(seed * 7919 + 13);
  for (let i = 0; i < image.data.length; i += 4) { image.data[i] = image.data[i + 1] = image.data[i + 2] = random() * 255; image.data[i + 3] = 255; }
  c.putImageData(image, 0, 0);
  return tile;
}
/** Fills the picture with a tile, shifted so repeats do not line up from one to the next. */
function tileOver(ctx, tile, seed, scale, alpha) {
  const random = seeded(seed * 104729 + 5); const step = tile.width * scale;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.imageSmoothingEnabled = false;
  const ox = -Math.floor(random() * step), oy = -Math.floor(random() * step);
  for (let y = oy; y < V.height; y += step) for (let x = ox; x < V.width; x += step) ctx.drawImage(tile, x, y, step, step);
  ctx.restore();
}
