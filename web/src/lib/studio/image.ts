/** Prepares a screenshot for Design Review in the browser: checks it is a real PNG/JPEG, scales it to at most 1600px. */

const MAX_SIDE = 1600;
const MAX_FILE = 20 * 1024 * 1024;
const MAX_SEND = 3.8 * 1024 * 1024;

export async function prepareScreenshot(file: File): Promise<{ dataUrl: string; width: number; height: number; resized: boolean } | { error: string }> {
  if (file.size > MAX_FILE) return { error: "That image is larger than 20 MB." };
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const jpeg = head[0] === 0xff && head[1] === 0xd8;
  if (!png && !jpeg) return { error: "Upload a PNG or JPEG screenshot." };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { error: "This image could not be opened." };
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  let dataUrl = canvas.toDataURL(png ? "image/png" : "image/jpeg", 0.9);
  // Large PNG screenshots become JPEG; quality drops only until it fits.
  for (const quality of [0.9, 0.8, 0.7]) {
    if (dataUrl.length * 0.75 <= MAX_SEND) break;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  if (dataUrl.length * 0.75 > MAX_SEND) return { error: "The image is still larger than 4 MB after scaling it down." };
  return { dataUrl, width, height, resized: scale < 1 };
}
