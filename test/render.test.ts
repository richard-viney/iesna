import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import * as IESNA from "../src";
import { createIesDocument } from "./create-ies-document";

describe("renderToCanvas", () => {
  it("renders all test documents", () => {
    const canvas = createCanvas(100, 100) as unknown as HTMLCanvasElement;

    for (const light of IesLights) {
      const iesData = IESNA.parse(light.data);
      IESNA.renderToCanvas({ iesData, canvas });
    }
  });

  it("renders centered on the canvas", () => {
    const size = 10;
    const canvas = createCanvas(size, size);

    IESNA.renderToCanvas({
      iesData: IESNA.parse(
        createIesDocument([0]).replace("\n0 90\n", "\n0 180\n"),
      ),
      canvas: canvas as unknown as HTMLCanvasElement,
      convertSampleToRGB: (sample) => [sample / 10, 0, 0],
    });

    const { data } = canvas.getContext("2d").getImageData(0, 0, size, size);
    const pixel = (x: number, y: number): number => data[(y * size + x) * 4];

    expect(pixel(4, 4)).toBeGreaterThan(pixel(3, 4));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        expect(pixel(x, y)).toBe(pixel(size - 1 - x, y));
        expect(pixel(x, y)).toBe(pixel(x, size - 1 - y));
      }
    }
  });
});
