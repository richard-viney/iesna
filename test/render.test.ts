import { createCanvas } from "canvas";
import { describe, expect, expectTypeOf, it } from "vitest";
import IesLights from "../ies-lights";
import * as IESNA from "../src";
import { createIesDocument } from "./create-ies-document";

// Renders a document and returns a function that gets the RGB values of a pixel
function render(
  source: string,
  options: Partial<IESNA.RenderToCanvasOptions> = {},
  [width, height] = [10, 10],
): (x: number, y: number) => number[] {
  const canvas = createCanvas(width, height);

  IESNA.renderToCanvas({
    iesData: IESNA.parse(source),
    canvas,
    ...options,
  });

  const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);

  return (x, y) => {
    const index = (y * width + x) * 4;

    expect(data[index + 3]).toBe(255);

    return Array.from(data.slice(index, index + 3));
  };
}

// Has the same candela in all directions
const uniformLight = createIesDocument([0]).replace("\n0 90\n", "\n0 180\n");

describe("renderToCanvas", () => {
  it("accepts browser canvases", () => {
    // This is checked by the type checker
    expectTypeOf<
      HTMLCanvasElement | OffscreenCanvas
    >().toExtend<IESNA.RenderCanvas>();
  });

  it("renders all test documents", () => {
    for (const light of IesLights) {
      render(light.data, {}, [100, 100]);
    }
  });

  it("renders centered on the canvas", () => {
    const pixel = render(uniformLight);

    expect(pixel(4, 4)[0]).toBeGreaterThan(pixel(3, 4)[0]);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        expect(pixel(x, y)).toEqual(pixel(9 - x, y));
        expect(pixel(x, y)).toEqual(pixel(x, 9 - y));
      }
    }
  });

  it("renders relative to the peak candela by default", () => {
    // The center pixel is directly in front of the light
    for (const distance of [0.5, 1, 20]) {
      expect(render(uniformLight, { distance }, [11, 11])(5, 5)).toEqual([
        255, 255, 255,
      ]);
    }
  });

  it("converts to sRGB by default", () => {
    // The outer pixels have a relative illuminance of 1 / 2^1.5 = 0.3536
    const pixel = render(uniformLight, { viewWidth: 3 }, [3, 1]);

    expect(pixel(0, 0)).toEqual([160, 160, 160]);
    expect(pixel(1, 0)).toEqual([255, 255, 255]);

    // Low values are in the linear part of sRGB, this is 1 / 101^1.5 = 0.000985
    expect(render(uniformLight, { viewWidth: 30 }, [3, 1])(0, 0)).toEqual([
      3, 3, 3,
    ]);
  });

  it("converts colors from convertSampleToRGB to sRGB", () => {
    const pixel = render(uniformLight, {
      convertSampleToRGB: () => [0.5, 2, -1],
    });

    expect(pixel(0, 0)).toEqual([188, 255, 0]);
  });

  it("uses the same units for distance and view width", () => {
    const pixel = render(uniformLight, { distance: 1, viewWidth: 3 });
    const scaledPixel = render(uniformLight, { distance: 10, viewWidth: 30 });

    for (let x = 0; x < 10; x++) {
      expect(scaledPixel(x, 3)).toEqual(pixel(x, 3));
    }
  });

  it("passes relative and actual illuminance to convertSampleToRGB", () => {
    const samples: number[][] = [];

    // The three pixels are at -2, 0, and 2 along the wall
    const pixel = render(
      uniformLight,
      {
        distance: 2,
        viewWidth: 6,
        convertSampleToRGB: (relativeIlluminance, illuminance) => {
          samples.push([relativeIlluminance, illuminance]);
          return [0, 2, -1];
        },
      },
      [3, 1],
    );

    expect(samples).toEqual([
      // Light hits the outer pixels at 45 degrees
      [expect.closeTo(0.5 * Math.SQRT1_2), expect.closeTo(1.25 * Math.SQRT1_2)],
      [expect.closeTo(1), expect.closeTo(2.5)],
      [expect.closeTo(0.5 * Math.SQRT1_2), expect.closeTo(1.25 * Math.SQRT1_2)],
    ]);
    expect(pixel(0, 0)).toEqual([0, 255, 0]);
  });

  it.each([
    { horizontalAngle: undefined, left: 360, center: 270, right: 180 },
    { horizontalAngle: 0, left: 90, center: 0, right: 270 },
    { horizontalAngle: 90, left: 180, center: 90, right: 0 },
    { horizontalAngle: 180, left: 270, center: 180, right: 90 },
    { horizontalAngle: 270, left: 360, center: 270, right: 180 },
  ])(
    "renders in the direction of horizontal angle $horizontalAngle",
    ({ horizontalAngle, left, center, right }) => {
      const source = createIesDocument([0, 90, 180, 270]).replace(
        "\n0 90\n",
        "\n0 180\n",
      );
      const sampler = IESNA.createSampler(IESNA.parse(source));
      const candela = (horizontal: number): number =>
        sampler.candela({ vertical: 90, horizontal });

      const actual: number[] = [];
      render(
        source,
        {
          horizontalAngle,
          distance: 1,
          // The outer pixels are nearly 90 degrees from the center
          viewWidth: 3e6,
          convertSampleToRGB: (_, illuminance) => {
            const x = (actual.length - 1) * 1e6;
            actual.push(illuminance * Math.pow(1 + x * x, 1.5));
            return [0, 0, 0];
          },
        },
        [3, 1],
      );

      expect(actual).toEqual([
        expect.closeTo(candela(left), 3),
        expect.closeTo(candela(center), 3),
        expect.closeTo(candela(right), 3),
      ]);
    },
  );

  it.each([
    { horizontalAngle: 0, top: 0, right: 270, bottom: 180, left: 90 },
    { horizontalAngle: 90, top: 90, right: 0, bottom: 270, left: 180 },
    { horizontalAngle: 270, top: 270, right: 180, bottom: 90, left: 0 },
  ])(
    "renders a floor with horizontal angle $horizontalAngle at the top",
    ({ horizontalAngle, top, right, bottom, left }) => {
      const source = createIesDocument([0, 90, 180, 270]);
      const sampler = IESNA.createSampler(IESNA.parse(source));

      // The pixels next to the center are 2 along the floor, which is 2 below
      const samples: number[] = [];
      render(
        source,
        {
          view: "floor",
          horizontalAngle,
          distance: 2,
          viewWidth: 6,
          convertSampleToRGB: (_, illuminance) => {
            samples.push(illuminance);
            return [0, 0, 0];
          },
        },
        [3, 3],
      );

      const expected = (horizontal: number): unknown =>
        expect.closeTo(
          (sampler.candela({ vertical: 45, horizontal }) / 8) * Math.SQRT1_2,
        );

      expect([samples[1], samples[5], samples[7], samples[3]]).toEqual([
        expected(top),
        expected(right),
        expected(bottom),
        expected(left),
      ]);
      expect(samples[4]).toBeCloseTo(
        sampler.candela({ vertical: 0, horizontal: 0 }) / 4,
      );
    },
  );

  it("lights a floor from directly above", () => {
    // Only has light within 10 degrees of straight down
    const spotlight = uniformLight.replace("\n0 180\n", "\n0 10\n");

    const floor = render(spotlight, { view: "floor" }, [11, 11]);
    expect(floor(5, 5)).toEqual([255, 255, 255]);
    expect(floor(0, 0)).toEqual([0, 0, 0]);

    const wall = render(spotlight, { view: "wall" }, [11, 11]);
    expect(wall(5, 5)).toEqual([0, 0, 0]);
  });

  it.each([
    { horizontalAngle: undefined, left: 0, right: 180 },
    { horizontalAngle: 0, left: 90, right: 270 },
    { horizontalAngle: 90, left: 180, right: 0 },
  ])(
    "renders a slice at horizontal angle $horizontalAngle",
    ({ horizontalAngle, left, right }) => {
      // Has more light going up than down, and the same light straight up and straight
      // down in every plane
      const source = createIesDocument([0, 90, 180, 270])
        .replace("1 1 1 2 4", "1 1 1 4 4")
        .replace("\n0 90\n", "\n0 45 135 180\n")
        .replace(/^(\d+) \1$/gm, "5 $1 1$1 6");
      const sampler = IESNA.createSampler(IESNA.parse(source));

      const samples: number[][] = [];
      render(
        source,
        {
          view: "slice",
          horizontalAngle,
          distance: 3,
          viewWidth: 6,
          convertSampleToRGB: (...sample) => {
            samples.push(sample);
            return [0, 0, 0];
          },
        },
        [3, 3],
      );

      // The pixels are 2 apart, with the light at the center
      const expected = (
        vertical: number,
        horizontal: number,
        distanceSquared: number,
      ): unknown[] => {
        const illuminance =
          sampler.candela({ vertical, horizontal }) / distanceSquared;

        return [
          expect.closeTo((illuminance * 9) / sampler.peakCandela),
          expect.closeTo(illuminance),
        ];
      };

      expect(samples).toEqual([
        expected(135, left, 8),
        expected(180, 0, 4),
        expected(135, right, 8),
        expected(90, left, 4),
        [expect.closeTo(9), expect.closeTo(sampler.peakCandela)],
        expected(90, right, 4),
        expected(45, left, 8),
        expected(0, 0, 4),
        expected(45, right, 8),
      ]);
    },
  );

  it("renders a light with no output as black", () => {
    const pixel = render(uniformLight.replace("\n10 10\n", "\n0 0\n"));

    expect(pixel(5, 5)).toEqual([0, 0, 0]);

    const slice = render(
      uniformLight.replace("\n10 10\n", "\n0 0\n"),
      { view: "slice" },
      [11, 11],
    );
    expect(slice(5, 5)).toEqual([0, 0, 0]);
  });

  it("does nothing when the canvas is empty", () => {
    const unexpectedCall = (): never => {
      throw Error("unexpected call");
    };

    const canvas = {
      width: 0,
      height: 10,
      getContext: () => ({
        createImageData: unexpectedCall,
        putImageData: unexpectedCall,
      }),
    };

    IESNA.renderToCanvas({
      iesData: IESNA.parse(uniformLight),
      canvas,
    });
  });

  it.each([
    { distance: 0 },
    { distance: -1 },
    { distance: NaN },
    { viewWidth: 0 },
    { viewWidth: Infinity },
    { horizontalAngle: NaN },
  ])("rejects options %j", (options) => {
    expect(() => render(uniformLight, options)).toThrow(RangeError);
  });

  it("rejects an unknown view", () => {
    const view = "ceiling" as "floor";

    expect(() => render(uniformLight, { view })).toThrow(RangeError);
  });

  it("rejects photometric data that can't be sampled", () => {
    expect(() => render(createIesDocument([45, 90]))).toThrow(
      IESNA.IesUnsupportedError,
    );
  });
});
