import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import typeC0270 from "../ies-lights/type-c-0-270";
import * as IESNA from "../src";

describe("IESNA", () => {
  it("parses all test documents", () => {
    for (const light of IesLights) {
      IESNA.parse(light.data);
    }
  });

  it("renders all test documents", () => {
    const canvas = createCanvas(100, 100) as unknown as HTMLCanvasElement;

    for (const light of IesLights) {
      const iesData = IESNA.parse(light.data);
      IESNA.renderToCanvas({ iesData, canvas });
    }
  });

  it("closes a 0-270 horizontal sweep with the 0 degree plane", () => {
    const iesData = IESNA.parse(typeC0270.data);
    const { horizontalAngles, verticalAngles, candela } =
      iesData.photometricData;

    expect(horizontalAngles).toEqual([0, 90, 180, 270, 360]);
    // Second vertical sample of each source plane: 0=3035.34, 90=3098.71,
    // 180=3035.34, 270=3098.71. The 360 plane repeats the 0 plane.
    expect(candela.map((plane) => plane[1])).toEqual([
      3035.34, 3098.71, 3035.34, 3098.71, 3035.34,
    ]);
    expect(candela[4]).toEqual(candela[0]);

    const coordinate = Math.sqrt(3 / 8);
    const verticalIndex = verticalAngles.indexOf(60);
    const expected =
      (candela[3][verticalIndex] + candela[0][verticalIndex]) / 2;
    expect(
      IESNA.sample({ iesData, x: -coordinate, y: 0.5, z: coordinate }),
    ).toBeCloseTo(expected);
  });

  it.each([2, 3])("rejects a 0-270 sweep with goniometer type %i", (type) => {
    const source = typeC0270.data.replace("91 4 1 2", `91 4 ${type} 2`);

    expect(() => IESNA.parse(source)).toThrow("final horizontal angle is 270");
  });
});
