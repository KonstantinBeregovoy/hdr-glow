import { useEffect, useRef, useState, type RefObject } from "react";
import { logError } from "../log";
import type { ImageWorker } from "../tool/imageWorker";
import type { MaskParams } from "../tool/mask";
import { PREVIEW_DELAY } from "./config";

type Inputs = {
  workerRef: RefObject<ImageWorker | null>;
  bitmap: ImageBitmap | null;
  pixelsVersion: number;
  params: MaskParams;
  onError: (message: string) => void;
};

type Job = { bitmap: ImageBitmap; params: MaskParams };

/**
 * Draws the glow mask, as gray, into a canvas whenever the colors or sliders change.
 * One mask is computed at a time, always for the newest values, so the mask keeps
 * up with a slider while it is being dragged and old requests never pile up.
 */
export function useMaskPreview({ workerRef, bitmap, pixelsVersion, params, onError }: Inputs) {
  const maskCanvas = useRef<HTMLCanvasElement>(null);
  const [coverage, setCoverage] = useState<number | null>(null);
  // Bumped whenever the mask canvas is redrawn, so the simulation follows it.
  const [maskVersion, setMaskVersion] = useState(0);
  const { colors, tolerance, softness } = params;

  // The newest values not yet sent to the worker.
  const waiting = useRef<Job | null>(null);
  const running = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      waiting.current = null;
    };
  }, []);

  const drawMask = async (job: Job) => {
    try {
      const preview = await workerRef.current?.preview(job.params);
      const canvas = maskCanvas.current;
      // A mask of the previous picture must not appear under the new one.
      const replaced = waiting.current !== null && waiting.current.bitmap !== job.bitmap;
      if (!mounted.current || replaced || !preview || !canvas) return;
      canvas.width = preview.width;
      canvas.height = preview.height;
      canvas
        .getContext("2d")!
        .putImageData(new ImageData(preview.pixels, preview.width, preview.height), 0, 0);
      setCoverage(preview.coverage);
      setMaskVersion((version) => version + 1);
    } catch (caught) {
      logError("computing the mask failed", caught);
      if (mounted.current && !waiting.current) onError("Could not compute the glow mask.");
    }
  };

  const run = async () => {
    if (running.current) return;
    running.current = true;
    while (waiting.current) {
      await new Promise((resolve) => window.setTimeout(resolve, PREVIEW_DELAY));
      const job = waiting.current;
      waiting.current = null;
      if (job) await drawMask(job);
    }
    running.current = false;
  };

  useEffect(() => {
    if (!bitmap) return;
    waiting.current = { bitmap, params: { colors, tolerance, softness } };
    void run();
    // run only touches refs and state setters, so it is left out on purpose.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [bitmap, pixelsVersion, colors, tolerance, softness]);

  return { maskCanvas, coverage, maskVersion, resetCoverage: () => setCoverage(null) };
}
