import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import typeC0270 from "../ies-lights/type-c-0-270";
import * as IESNA from "../src";

// Creates a Type C IES document with the given horizontal angles, where every
// candela value in a horizontal plane is ten times that plane's 1-based index.
function createIesDocument(horizontalAngles: number[]): string {
  return `
IESNA:LM-63-1995
TILT=NONE
1 1 1 2 ${horizontalAngles.length} 1 2 0 0 0
1 1 1
0 90
${horizontalAngles.join(" ")}
${horizontalAngles.map((_, i) => `${(i + 1) * 10} ${(i + 1) * 10}`).join("\n")}
`;
}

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

  it("closes a sweep using the 0 degree plane when all planes differ", () => {
    const { horizontalAngles, candela } = IESNA.parse(
      createIesDocument([0, 90, 180, 270]),
    ).photometricData;

    expect(horizontalAngles).toEqual([0, 90, 180, 270, 360]);
    expect(candela.map((plane) => plane[0])).toEqual([10, 20, 30, 40, 10]);
  });

  it.each([
    { name: "45", angles: [0, 45, 90, 135, 180, 225, 270, 315] },
    { name: "15", angles: Array.from({ length: 24 }, (_, i) => i * 15) },
    {
      // The final step is 32.72 but the gap to 360 is 32.73
      name: "rounded 360/11",
      angles: Array.from({ length: 11 }, (_, i) =>
        Number(((i * 360) / 11).toFixed(2)),
      ),
    },
  ])("closes a sweep with $name degree steps", ({ angles }) => {
    const { horizontalAngles, candela } = IESNA.parse(
      createIesDocument(angles),
    ).photometricData;

    expect(horizontalAngles).toEqual([...angles, 360]);
    expect(candela).toHaveLength(angles.length + 1);
    expect(candela[angles.length]).toEqual(candela[0]);
  });

  it("leaves a sweep that already ends at 360 degrees unchanged", () => {
    const { horizontalAngles, candela } = IESNA.parse(
      createIesDocument([0, 90, 180, 270, 360]),
    ).photometricData;

    expect(horizontalAngles).toEqual([0, 90, 180, 270, 360]);
    expect(candela.map((plane) => plane[0])).toEqual([10, 20, 30, 40, 50]);
  });

  it.each([
    {
      name: "is missing more than the 360 degree plane",
      angles: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270],
    },
    { name: "starts at 90 degrees", angles: [90, 180, 270] },
    { name: "has a single 270 degree plane", angles: [270] },
    { name: "ends before 180 degrees", angles: [0, 170] },
  ])("rejects a sweep that $name", ({ angles }) => {
    expect(() => IESNA.parse(createIesDocument(angles))).toThrow(
      `final horizontal angle is ${angles[angles.length - 1]}`,
    );
  });

  it.each([2, 3])("rejects a 0-270 sweep with goniometer type %i", (type) => {
    const source = typeC0270.data.replace("91 4 1 2", `91 4 ${type} 2`);

    expect(() => IESNA.parse(source)).toThrow("final horizontal angle is 270");
  });
});
