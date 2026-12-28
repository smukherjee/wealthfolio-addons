import { CrosshairMode } from "lightweight-charts";
import { useEffect, useState } from "react";

/** The chart draws on a canvas and reads only plain colours, so theme colours are resolved to rgba. */
export function readTheme(element: HTMLElement) {
  const style = getComputedStyle(element);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const paint = canvas.getContext("2d", { willReadFrequently: true })!;
  const colour = (name: string, fallback: string, opacity = 1) => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = fallback;
    paint.fillStyle = style.getPropertyValue(name).trim() || fallback;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${((a / 255) * opacity).toFixed(3)})`;
  };
  return {
    text: colour("--muted-foreground", "#777777"),
    mark: colour("--foreground", "#777777"),
    grid: colour("--border", "#cccccc", 0.5),
    up: colour("--gain", "#2e9e5b"),
    down: colour("--loss", "#d14343"),
    upSoft: colour("--gain", "#2e9e5b", 0.35),
    downSoft: colour("--loss", "#d14343", 0.35),
    font: style.fontFamily,
  };
}

/** Changes whenever the app switches theme, so the chart is drawn again in the new colours. */
export function useThemeVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVersion((v) => v + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "data-gain-colors"],
    });
    return () => observer.disconnect();
  }, []);
  return version;
}

/** What every chart here shares. */
export const baseOptions = (colours: ReturnType<typeof readTheme>) => ({
  autoSize: true,
  layout: {
    background: { color: "transparent" },
    textColor: colours.text,
    fontFamily: colours.font,
    // The page footer carries the required credit; a link in the canvas cannot leave the sandbox.
    attributionLogo: false,
  },
  grid: { vertLines: { visible: false }, horzLines: { color: colours.grid } },
  crosshair: { mode: CrosshairMode.Normal },
  timeScale: { borderVisible: false, minBarSpacing: 0.05 },
  // Let the page scroll with the wheel and with a vertical swipe.
  handleScroll: { mouseWheel: false, vertTouchDrag: false },
  handleScale: { mouseWheel: false },
});
