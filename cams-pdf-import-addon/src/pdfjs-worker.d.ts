// pdfjs-dist ships no typings for the worker module; it is only handed to
// pdfjs as `globalThis.pdfjsWorker` (main-thread fake worker).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
