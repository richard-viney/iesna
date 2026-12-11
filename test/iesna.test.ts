import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import typeC90270 from "../ies-lights/type-c-90-270";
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
  it("reflects a 90-270 horizontal sweep about the 90-270 plane", () => {
    const { photometricData } = IESNA.parse(typeC90270.data);

    expect(photometricData.horizontalAngles).toEqual([0, 90, 180, 270, 360]);
    // Second vertical sample of each source plane: 90=3445.39, 180=3386.96,
    // 270=3505.45. The 0 and 360 planes mirror the 180 plane.
    expect(photometricData.candela.map((plane) => plane[1])).toEqual([
      3386.96, 3445.39, 3386.96, 3505.45, 3386.96,
    ]);
  });

  it("interpolates the seam when a 90-270 sweep skips 180 degrees", () => {
    const iesData = IESNA.parse(`IESNA:LM-63-1995
TILT=NONE
1 500 1 2 4 1 2 0 0 0
1 1 5
0 90
90 150 225 270
10 10
20 20
45 45
50 50`);

    expect(iesData.photometricData.horizontalAngles).toEqual([
      0, 30, 90, 150, 225, 270, 315, 360,
    ]);
    expect(iesData.photometricData.candela.map((plane) => plane[0])).toEqual([
      30, 20, 10, 20, 45, 50, 45, 30,
    ]);

    const azimuth = (15 * Math.PI) / 180;
    const radius = Math.sqrt(3) / 2;
    const x = -radius * Math.cos(azimuth);
    const z = radius * Math.sin(azimuth);
    expect(IESNA.sample({ iesData, x, y: 0.5, z: -z })).toBeCloseTo(25);
    expect(IESNA.sample({ iesData, x, y: 0.5, z })).toBeCloseTo(35);
  });

  it.each([2, 3])("rejects a 90-270 sweep with goniometer type %i", (type) => {
    const source = typeC90270.data.replace("181 3 1 2", `181 3 ${type} 2`);

    expect(() => IESNA.parse(source)).toThrow("final horizontal angle is 270");
  });
});
