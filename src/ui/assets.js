// 画像の読み込み。manifest に無いものは null（描画側でベクター代替）。
import { MANIFEST } from "../data/manifest.js";

export const IMG = { bg: {}, cg: {}, sprites: {}, icons: {} };

/** スプライトの元絵の向き（true = 右向き） */
export const FACES_RIGHT = { mel: true, sheep: true, lamb: true, dog: true, goat: false, wolf: false, wolf_nightmare: false, wolf_white: false, wolf_big: false, baku: false, witch: false, mirror_mel: false };

function load(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

export async function loadAll(onProgress) {
  const jobs = [];
  for (const group of Object.keys(IMG)) {
    for (const [id, src] of Object.entries(MANIFEST[group] || {})) {
      jobs.push(load(src).then((im) => { IMG[group][id] = im; }));
    }
  }
  let done = 0;
  await Promise.all(jobs.map((j) => j.then(() => onProgress?.(++done / jobs.length))));
}

export function url(group, id) {
  return MANIFEST[group]?.[id] || "";
}
