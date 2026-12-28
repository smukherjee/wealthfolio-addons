// Gets a photo or screenshot into the shape the text recognition reads best.
/** The shorter side of each reading, in the order they are tried. */
export const WIDTHS = [800, 1000, 1400] as const;
// A long screenshot keeps its width, or its small print is lost: the cap is on
// pixels, not on height.
const MAX_PIXELS = 6_500_000;

export async function prepareImage(source: Blob, targetWidth: number): Promise<ImageData> {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(targetWidth / Math.min(bitmap.width, bitmap.height), Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    data[i] = data[i + 1] = data[i + 2] = grey;
    total += grey;
  }
  // Dark-mode screenshots read far better as dark text on white.
  if (total / (width * height) < 110) {
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255 - data[i];
  }
  return image;
}
