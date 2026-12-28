import type { ReactNode } from "react";
import type { Line } from "../lib/parse";

export const selectClass = "border-input bg-background h-10 w-full rounded-md border px-3 text-base";

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm">
    <span className="text-muted-foreground">{label}</span>
    {children}
  </label>
);

/** The printed amount itself, so the number read from it can be checked. */
export function cropOf(image: ImageData, line: Line | undefined): string | undefined {
  if (!line?.box) return undefined;
  const { top, right, bottom } = line.box;
  // Widened to the left to take in a ₹ that was painted out before reading.
  const left = Math.max(0, line.box.left - (bottom - top));
  const margin = 12;
  const canvas = document.createElement("canvas");
  canvas.width = right - left + margin * 2;
  canvas.height = bottom - top + margin * 2;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.putImageData(image, margin - left, margin - top, left - margin, top - margin, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
