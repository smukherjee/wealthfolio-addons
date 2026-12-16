import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import * as pdfjsWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { reconstructLines, type CellLine, type PositionedText } from "./lines";

/**
 * Decrypts and reads a statement PDF in memory. The worker module is imported
 * statically and exposed as `globalThis.pdfjsWorker`, so pdfjs runs its
 * main-thread "fake worker" instead of loading a worker URL (which the
 * sandboxed addon iframe cannot do). Nothing is written anywhere; the password
 * is never logged or included in an error.
 */

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

/** pdfjs PasswordResponses: NEED_PASSWORD = 1, INCORRECT_PASSWORD = 2. */
const NEED_PASSWORD = 1;
const INCORRECT_PASSWORD = 2;

export class PdfReadError extends Error {}

function mapError(error: unknown): PdfReadError {
  const maybe = error as { name?: string; code?: number } | null;
  if (maybe?.name === "PasswordException") {
    if (maybe.code === NEED_PASSWORD) return new PdfReadError("This PDF needs its password.");
    if (maybe.code === INCORRECT_PASSWORD) return new PdfReadError("Incorrect password.");
    return new PdfReadError("The PDF password was not accepted.");
  }
  if (maybe?.name === "InvalidPDFException") {
    return new PdfReadError("This file is not a readable PDF.");
  }
  return new PdfReadError("Could not read the PDF.");
}

/** Returns the reconstructed lines of every page, in page order. */
export async function readPdfLines(data: Uint8Array, password: string): Promise<CellLine[]> {
  const loadingTask = pdfjs.getDocument({
    // pdfjs takes ownership of (and may detach) the buffer: hand it a copy.
    data: data.slice(),
    password,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  let document: Awaited<typeof loadingTask.promise>;
  try {
    document = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    throw mapError(error);
  }
  try {
    const lines: CellLine[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items: PositionedText[] = [];
      for (const item of content.items) {
        if (!("str" in item)) continue;
        items.push({
          str: item.str,
          x: Number(item.transform[4]),
          y: Number(item.transform[5]),
          width: item.width,
          height: item.height,
        });
      }
      lines.push(...reconstructLines(items));
      page.cleanup();
    }
    return lines;
  } catch (error) {
    throw mapError(error);
  } finally {
    await document.destroy().catch(() => undefined);
  }
}
