import type { IesData } from "./ies-data";
import { createSampler } from "./sampler";

/**
 * The parts of a canvas that are used by `renderToCanvas()`. `HTMLCanvasElement`,
 * `OffscreenCanvas`, and canvases from the 'canvas' npm package all have these.
 *
 * This is used instead of those types so that they aren't needed in order to use
 * this library, because they don't exist in projects that only target Node.js.
 */
export interface RenderCanvas {
  readonly width: number;
  readonly height: number;

  getContext(contextId: "2d"): RenderCanvasContext | null;
}

export interface RenderCanvasContext {
  createImageData(width: number, height: number): RenderCanvasImageData;
  putImageData(imageData: RenderCanvasImageData, x: number, y: number): void;
}

export interface RenderCanvasImageData {
  readonly data: { [index: number]: number };
}

export interface RenderToCanvasOptions {
  iesData: IesData;

  canvas: RenderCanvas;

  /**
   * What is rendered. Defaults to 'wall'.
   *
   * A wall is to the side of the light, in the direction of `horizontalAngle`, with
   * the light level with the center of the canvas.
   *
   * A floor is below the light, with the light directly above the center of the
   * canvas. The direction of `horizontalAngle` is at the top of the canvas.
   *
   * A slice shows the shape of the light's beam. It is a vertical plane through the
   * light, which is at the center of the canvas, and is seen from the same direction
   * as a wall. Each point shows the illuminance of a surface there that faces the
   * light.
   */
  view?: "wall" | "floor" | "slice";

  /**
   * Distance from the light to the wall or floor. Defaults to 1.
   *
   * For a slice, this is the distance from the light that `relativeIlluminance` is
   * relative to, so it only affects brightness.
   */
  distance?: number;

  /**
   * Width of the area that is rendered, in the same units as
   * `distance`. Its height is set by the aspect ratio of the canvas. Defaults to
   * 4.
   */
  viewWidth?: number;

  /**
   * The horizontal angle, in degrees, of the direction from the light to the
   * wall, or that is at the top of the canvas for a floor. Defaults to 270.
   *
   * Only light within 90 degrees of this reaches a wall, so use different angles to
   * see all of a light that isn't symmetric.
   *
   * A slice is at right angles to this, so by default it shows horizontal angles 0
   * and 180, on the left and right respectively.
   */
  horizontalAngle?: number;

  /**
   * Returns the color of a rendered point as linear red, green, and blue values
   * in the range 0-1. These are converted to sRGB for the canvas, so a light can be
   * tinted or made brighter by multiplying them. Defaults to a shade of gray.
   *
   * `illuminance` is the illuminance at the point. For a wall or floor this is lower
   * than what is returned by `IesSampler.illuminance()`, because light hits them at an
   * angle.
   *
   * `relativeIlluminance` is the same value scaled to the range 0-1, where 1 is
   * the light's peak candela shining directly onto the closest point on the wall or
   * floor. For a slice, 1 is the light's peak candela at `distance`, and points closer
   * to the light than that can be greater than 1.
   */
  convertSampleToRGB?: (
    relativeIlluminance: number,
    illuminance: number,
  ) => [number, number, number];
}

// Converts a linear value to sRGB, which is what a canvas uses
function linearToSRGB(value: number): number {
  return value <= 0.0031308
    ? value * 12.92
    : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

function validatePositive(name: string, value: number): void {
  if (!(value > 0 && value < Infinity)) {
    throw RangeError(`iesna: ${name} must be finite and greater than zero`);
  }
}

/**
 * Renders the light described by the given IES data shining onto a wall or floor, as
 * seen from the light, or a slice through the light. The entire canvas is rendered into.
 *
 * Throws an `IesUnsupportedError` if the IES data can't be sampled, see
 * `createSampler()`.
 */
export function renderToCanvas({
  iesData,
  canvas,
  view = "wall",
  distance = 1,
  viewWidth = 4,
  horizontalAngle = 270,
  convertSampleToRGB = (value): [number, number, number] => [
    value,
    value,
    value,
  ],
}: RenderToCanvasOptions): void {
  // This is only possible when type checking isn't being used
  if (view !== "wall" && view !== "floor" && view !== "slice") {
    throw RangeError("iesna: view must be 'wall', 'floor', or 'slice'");
  }

  validatePositive("distance", distance);
  validatePositive("viewWidth", viewWidth);

  if (!Number.isFinite(horizontalAngle)) {
    throw RangeError("iesna: horizontalAngle must be finite");
  }

  const sampler = createSampler(iesData);

  const context = canvas.getContext("2d");
  if (context === null) {
    throw Error("iesna: renderToCanvas() failed getting context for canvas");
  }

  const { width, height } = canvas;
  if (width === 0 || height === 0) {
    return;
  }

  const imageData = context.createImageData(width, height);

  // Unit vector in the direction of the horizontal angle. The unit vector to the
  // right on the canvas is this rotated by 90 degrees.
  const angle = (horizontalAngle * Math.PI) / 180;
  const forwardX = Math.cos(angle);
  const forwardZ = -Math.sin(angle);
  const rightX = -forwardZ;
  const rightZ = forwardX;

  const pixelSize = viewWidth / width;

  // Converts illuminance to be relative to the peak candela at the given distance
  const relativeScale =
    sampler.peakCandela > 0 ? (distance * distance) / sampler.peakCandela : 0;

  function illuminanceAt(right: number, down: number): number {
    if (view === "slice") {
      // The light itself has no illuminance, so show it as being at its brightest
      if (right === 0 && down === 0) {
        return sampler.peakCandela / Math.pow(pixelSize / 2, 2);
      }

      return sampler.illuminance({
        x: rightX * right,
        y: -down,
        z: rightZ * right,
      });
    }

    // The surface doesn't face the light other than at its closest point, so scale by
    // the cosine of the angle that light hits it at
    const cosine =
      distance / Math.sqrt(distance * distance + right * right + down * down);

    // Moving down the canvas goes down a wall, and backwards along a floor
    const [forward, y] =
      view === "floor" ? [-down, -distance] : [distance, -down];

    return (
      cosine *
      sampler.illuminance({
        x: forwardX * forward + rightX * right,
        y,
        z: forwardZ * forward + rightZ * right,
      })
    );
  }

  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const right = (column - width / 2 + 0.5) * pixelSize;
      const down = (row - height / 2 + 0.5) * pixelSize;

      const illuminance = illuminanceAt(right, down);

      const [r, g, b] = convertSampleToRGB(
        illuminance * relativeScale,
        illuminance,
      );

      const index = (row * width + column) * 4;
      imageData.data[index] = linearToSRGB(r) * 255;
      imageData.data[index + 1] = linearToSRGB(g) * 255;
      imageData.data[index + 2] = linearToSRGB(b) * 255;
      imageData.data[index + 3] = 255;
    }
  }

  context.putImageData(imageData, 0, 0);
}
