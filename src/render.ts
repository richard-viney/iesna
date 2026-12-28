import type { IesData } from "./ies-data";
import { createSampler } from "./sampler";

export interface RenderToCanvasOptions {
  iesData: IesData;

  canvas: HTMLCanvasElement | OffscreenCanvas;

  /**
   * Distance from the light to the wall that is rendered. Defaults to 1.
   */
  distance?: number;

  /**
   * Width of the area of the wall that is rendered, in the same units as
   * `distance`. Its height is set by the aspect ratio of the canvas. Defaults to
   * 4.
   */
  viewWidth?: number;

  /**
   * The horizontal angle, in degrees, of the direction from the light to the
   * wall. Only light within 90 degrees of this reaches the wall, so use different
   * angles to see all of a light that isn't symmetric. Defaults to 270.
   */
  horizontalAngle?: number;

  /**
   * Returns the color of a point on the wall as linear red, green, and blue values
   * in the range 0-1. These are converted to sRGB for the canvas, so a light can be
   * tinted or made brighter by multiplying them. Defaults to a shade of gray.
   *
   * `illuminance` is the illuminance of the wall. This is lower than what is
   * returned by `IesSampler.illuminance()` when light hits the wall at an angle.
   *
   * `relativeIlluminance` is the same value scaled to the range 0-1, where 1 is
   * the light's peak candela shining directly onto the closest point on the wall.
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
 * Renders the light described by the given IES data shining onto a wall, as seen
 * from the light. The light is level with the center of the canvas, and the entire
 * canvas is rendered into.
 *
 * Throws an `IesUnsupportedError` if the IES data can't be sampled, see
 * `createSampler()`.
 */
export function renderToCanvas({
  iesData,
  canvas,
  distance = 1,
  viewWidth = 4,
  horizontalAngle = 270,
  convertSampleToRGB = (value): [number, number, number] => [
    value,
    value,
    value,
  ],
}: RenderToCanvasOptions): void {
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

  // Horizontal unit vector from the light to the wall. The unit vector to the
  // right along the wall is this rotated by 90 degrees.
  const angle = (horizontalAngle * Math.PI) / 180;
  const forwardX = Math.cos(angle);
  const forwardZ = -Math.sin(angle);
  const rightX = -forwardZ;
  const rightZ = forwardX;

  const pixelSize = viewWidth / width;

  // Converts illuminance to be relative to the brightest it could be on the wall
  const relativeScale =
    sampler.peakCandela > 0 ? (distance * distance) / sampler.peakCandela : 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const right = (x - width / 2 + 0.5) * pixelSize;
      const down = (y - height / 2 + 0.5) * pixelSize;

      // The wall doesn't face the light other than at its closest point, so scale
      // by the cosine of the angle that light hits it at
      const cosine =
        distance / Math.sqrt(distance * distance + right * right + down * down);

      const illuminance =
        cosine *
        sampler.illuminance({
          x: forwardX * distance + rightX * right,
          y: -down,
          z: forwardZ * distance + rightZ * right,
        });

      const [r, g, b] = convertSampleToRGB(
        illuminance * relativeScale,
        illuminance,
      );

      const index = (y * width + x) * 4;
      imageData.data[index] = linearToSRGB(r) * 255;
      imageData.data[index + 1] = linearToSRGB(g) * 255;
      imageData.data[index + 2] = linearToSRGB(b) * 255;
      imageData.data[index + 3] = 255;
    }
  }

  context.putImageData(imageData, 0, 0);
}
