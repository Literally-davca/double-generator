import type { CropConfig } from "../types/dobble";

export const DEFAULT_CROP: CropConfig = {
  shape: "circle",
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  aspectRatio: 1,
};

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

/**
 * Downscales huge camera photos to max 1600px on upload so IndexedDB stays fast
 * while retaining sharp 300 DPI print quality.
 */
export async function normalizeUploadedImage(file: File): Promise<{
  dataUrl: string;
  aspectRatio: number;
  filename: string;
}> {
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadHtmlImage(rawUrl);
  const maxDim = 1600;
  let w = img.naturalWidth || 512;
  let h = img.naturalHeight || 512;
  const aspectRatio = Math.max(0.4, Math.min(2.5, w / Math.max(1, h)));

  let dataUrl = rawUrl;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      dataUrl = canvas.toDataURL("image/png");
    }
  }

  const filename = file.name.replace(/\.[^.]+$/, "").trim();
  return { dataUrl, aspectRatio, filename };
}

/**
 * Bakes a non-destructive CropConfig into a crisp PNG data URL (max 640px)
 * with exact circular / square / free aspect clipping, zoom, pan, and rotation.
 */
export async function bakeCroppedImage(
  sourceDataUrl: string,
  crop: CropConfig,
  outputSize = 600,
): Promise<string> {
  const img = await loadHtmlImage(sourceDataUrl);
  const aspect =
    crop.shape === "free" ? Math.max(0.55, Math.min(1.8, crop.aspectRatio || 1)) : 1;

  const outW = aspect >= 1 ? outputSize : Math.round(outputSize * aspect);
  const outH = aspect >= 1 ? Math.round(outputSize / aspect) : outputSize;

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sourceDataUrl;

  ctx.clearRect(0, 0, outW, outH);
  ctx.save();

  if (crop.shape === "circle") {
    ctx.beginPath();
    ctx.arc(outW / 2, outH / 2, Math.min(outW, outH) / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  }

  // Cover-fit source image inside target box at zoom=1, then apply user zoom/pan/rotation
  const imgW = img.naturalWidth || 512;
  const imgH = img.naturalHeight || 512;
  const baseScale =
    crop.shape === "free"
      ? Math.min(outW / imgW, outH / imgH)
      : Math.max(outW / imgW, outH / imgH);

  const scale = baseScale * Math.max(0.5, crop.zoom);
  const drawW = imgW * scale;
  const drawH = imgH * scale;

  ctx.translate(outW / 2 + crop.offsetX * outW, outH / 2 + crop.offsetY * outH);
  ctx.rotate((crop.rotation * Math.PI) / 180);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas.toDataURL("image/png");
}
