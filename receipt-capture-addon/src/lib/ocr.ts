// Text recognition that runs on the device; the image never leaves it.
import { createOCREngine, type OCREngine } from "tesseract-wasm";
import { engine, model } from "virtual:ocr-assets";
import { AMOUNT_ONLY, withoutArrow, type Line } from "./parse.ts";
import { firstGlyph, isRupee, shapeOf, type Shape } from "./rupee.ts";

async function unpack(base64: string): Promise<Uint8Array<ArrayBuffer>> {
  const packed = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let loading: Promise<OCREngine> | undefined;

async function load(): Promise<OCREngine> {
  const [wasmBinary, trained] = await Promise.all([unpack(engine), unpack(model)]);
  const ocr = await createOCREngine({ wasmBinary });
  ocr.loadModel(trained);
  return ocr;
}

function drawnShapes(characters: string): Shape[] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return ["400", "700"].flatMap((weight) =>
    [...characters].map((character) => {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, 128, 128);
      context.fillStyle = "#000";
      context.font = `${weight} 90px system-ui, Helvetica, sans-serif`;
      context.fillText(character, 20, 96);
      const image = context.getImageData(0, 0, 128, 128);
      return shapeOf(image, firstGlyph(image, { left: 0, top: 0, right: 128, bottom: 128 })!);
    }),
  );
}

function read(ocr: OCREngine, unit: "line" | "word"): Line[] {
  return ocr
    .getTextBoxes(unit)
    .map(({ text, rect }) => ({ text: text.trim(), height: rect.bottom - rect.top, box: rect }))
    .filter((line) => line.text);
}

/** Paints out each ₹ that leads an amount, so the next reading has digits only. */
function eraseRupees(image: ImageData, words: Line[]): ImageData | undefined {
  const rupee = drawnShapes("₹");
  const digits = drawnShapes("0123456789");
  let copy: ImageData | undefined;
  for (const { text, box } of words) {
    // A lone character is a quantity or a rating, not a sign with its amount.
    if (!box || text.length < 2 || !AMOUNT_ONLY.test(withoutArrow(text))) continue;
    const glyph = firstGlyph(image, box);
    if (!glyph || !isRupee(shapeOf(image, glyph), rupee, digits)) continue;
    copy ??= new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
    for (let y = glyph.top; y < glyph.bottom; y += 1) {
      copy.data.fill(255, (y * image.width + glyph.left) * 4, (y * image.width + glyph.right) * 4);
    }
  }
  return copy;
}

export async function readLines(image: ImageData): Promise<Line[]> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  const ocr = await loading;
  try {
    ocr.loadImage(image);
    const lines = read(ocr, "line");
    const cleaned = eraseRupees(image, read(ocr, "word"));
    if (!cleaned) return lines;
    ocr.loadImage(cleaned);
    return read(ocr, "line");
  } finally {
    ocr.clearImage();
  }
}
