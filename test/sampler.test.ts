import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import typeC90270 from "../ies-lights/type-c-90-270";
import * as IESNA from "../src";
import { createIesDocument } from "./create-ies-document";

// Creates a sampler where the planes at the given horizontal angles have values
// of 10, 20, 30, etc. at every vertical angle from 0 to 90 degrees
function createTestSampler(horizontalAngles: number[]): IESNA.IesSampler {
  return IESNA.createSampler(IESNA.parse(createIesDocument(horizontalAngles)));
}

describe("createSampler", () => {
  it("samples all test documents", () => {
    for (const light of IesLights) {
      const iesData = IESNA.parse(light.data);
      const sampler = IESNA.createSampler(iesData);
      const { verticalAngles, horizontalAngles, candela } =
        iesData.photometricData;

      // Every value in the document should be returned at its own angles
      horizontalAngles.forEach((horizontal, h) => {
        verticalAngles.forEach((vertical, v) => {
          expect(sampler.candela({ vertical, horizontal })).toBeCloseTo(
            candela[h][v] * iesData.lamp.multiplier,
          );
        });
      });
    }
  });

  // The expected values are at 0, 30, 60, etc. up to 330 degrees
  it.each([
    {
      name: "a single plane",
      angles: [0],
      expected: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    },
    {
      name: "0-90",
      angles: [0, 30, 60, 90],
      expected: [10, 20, 30, 40, 30, 20, 10, 20, 30, 40, 30, 20],
    },
    {
      name: "unevenly spaced 0-90",
      angles: [0, 30, 90],
      expected: [10, 20, 25, 30, 25, 20, 10, 20, 25, 30, 25, 20],
    },
    {
      name: "0-180",
      angles: [0, 30, 60, 90, 120, 150, 180],
      expected: [10, 20, 30, 40, 50, 60, 70, 60, 50, 40, 30, 20],
    },
    {
      name: "unevenly spaced 0-180",
      angles: [0, 60, 180],
      expected: [10, 15, 20, 22.5, 25, 27.5, 30, 27.5, 25, 22.5, 20, 15],
    },
    {
      name: "90-270",
      angles: [90, 120, 150, 180, 210, 240, 270],
      expected: [40, 30, 20, 10, 20, 30, 40, 50, 60, 70, 60, 50],
    },
    {
      name: "90-270 without 180",
      angles: [90, 150, 210, 270],
      expected: [25, 20, 15, 10, 15, 20, 25, 30, 35, 40, 35, 30],
    },
    {
      name: "0-360",
      angles: [0, 90, 180, 270, 360],
      expected: [
        10,
        10 + 10 / 3,
        10 + 20 / 3,
        20,
        20 + 10 / 3,
        20 + 20 / 3,
        30,
        30 + 10 / 3,
        30 + 20 / 3,
        40,
        40 + 10 / 3,
        40 + 20 / 3,
      ],
    },
    {
      name: "0-270 missing the 360 degree plane",
      angles: [0, 90, 180, 270],
      expected: [
        10,
        10 + 10 / 3,
        10 + 20 / 3,
        20,
        20 + 10 / 3,
        20 + 20 / 3,
        30,
        30 + 10 / 3,
        30 + 20 / 3,
        40,
        30,
        20,
      ],
    },
  ])("expands $name using its symmetry", ({ angles, expected }) => {
    const sampler = createTestSampler(angles);

    expected.forEach((candela, index) => {
      for (const turns of [-1, 0, 1]) {
        const horizontal = index * 30 + turns * 360;

        expect(sampler.candela({ vertical: 45, horizontal })).toBeCloseTo(
          candela,
        );
      }
    });
  });

  it.each([
    { name: "120", angles: [0, 120, 240] },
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
    const sampler = createTestSampler(angles);
    const lastAngle = angles[angles.length - 1];

    // Halfway between the last and first planes
    expect(
      sampler.candela({ vertical: 45, horizontal: (lastAngle + 360) / 2 }),
    ).toBeCloseTo((angles.length * 10 + 10) / 2);
  });

  it.each([
    {
      name: "is missing more than the 360 degree plane",
      angles: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270],
    },
    { name: "starts at 45 degrees", angles: [45, 180, 270] },
    { name: "has only two planes", angles: [0, 200] },
    { name: "has a single 270 degree plane", angles: [270] },
    { name: "ends before 180 degrees", angles: [0, 170] },
    { name: "ends after 360 degrees", angles: [0, 180, 370] },
    { name: "is 45 to 90 degrees", angles: [45, 90] },
    { name: "is 90 to 180 degrees", angles: [90, 180] },
    { name: "is 45 to 360 degrees", angles: [45, 180, 360] },
  ])("rejects a sweep that $name", ({ angles }) => {
    const create = (): unknown => createTestSampler(angles);

    expect(create).toThrow(IESNA.IesUnsupportedError);
    expect(create).toThrow(
      `unsupported horizontal angles from ${angles[0]} to ${angles[angles.length - 1]},`,
    );
  });

  it.each([
    { angles: [0], error: "vertical angles from 0 to 0" },
    { angles: [-10, 90], error: "vertical angles from -10 to 90" },
    { angles: [0, 190], error: "vertical angles from 0 to 190" },
  ])("rejects $error", ({ angles, error }) => {
    const iesData = IESNA.parse(createIesDocument([0]));
    iesData.photometricData.verticalAngles = angles;

    const create = (): unknown => IESNA.createSampler(iesData);

    expect(create).toThrow(IESNA.IesUnsupportedError);
    expect(create).toThrow(error);
  });

  it.each(["A", "B"] as const)("rejects photometric type %s", (type) => {
    const iesData = IESNA.parse(createIesDocument([0]));
    iesData.photometricData.photometricType = type;

    const create = (): unknown => IESNA.createSampler(iesData);

    expect(create).toThrow(IESNA.IesUnsupportedError);
    expect(create).toThrow(`Type ${type} photometric data can't be sampled`);
  });

  it("rejects candela values that don't match the angles", () => {
    const missingPlane = IESNA.parse(createIesDocument([0, 90]));
    missingPlane.photometricData.candela.pop();

    const missingValue = IESNA.parse(createIesDocument([0, 90]));
    missingValue.photometricData.candela[1].pop();

    for (const iesData of [missingPlane, missingValue]) {
      const create = (): unknown => IESNA.createSampler(iesData);

      expect(create).toThrow(IESNA.IesUnsupportedError);
      expect(create).toThrow("doesn't match the number of angles");
    }
  });

  it("returns zero for angles that aren't finite", () => {
    const sampler = createTestSampler([0, 90]);

    expect(sampler.candela({ vertical: NaN, horizontal: 0 })).toBe(0);
    expect(sampler.candela({ vertical: 0, horizontal: NaN })).toBe(0);
    expect(sampler.candela({ vertical: 0, horizontal: Infinity })).toBe(0);
  });

  it("interpolates between vertical angles", () => {
    const sampler = IESNA.createSampler(
      IESNA.parse(
        createIesDocument([0])
          .replace("1 2 1 1 2", "1 3 1 1 2")
          .replace("\n0 90\n", "\n20 40 80\n")
          .replace("\n10 10\n", "\n10 20 60\n"),
      ),
    );

    for (const [vertical, candela] of [
      [0, 0],
      [19.9, 0],
      [20, 10],
      [30, 15],
      [40, 20],
      [60, 40],
      [80, 60],
      [80.1, 0],
      [180, 0],
    ]) {
      expect(sampler.candela({ vertical, horizontal: 0 })).toBeCloseTo(candela);
    }
  });

  it("samples using the documented axes", () => {
    const sampler = createTestSampler([0, 90, 180, 270]);

    for (const [x, z, candela] of [
      [1, 0, 10],
      [1, -0, 10],
      [0, -1, 20],
      [-1, 0, 30],
      [0, 1, 40],
    ]) {
      expect(sampler.candelaTowards({ x, y: 0, z })).toBeCloseTo(candela);
      expect(sampler.candelaTowards({ x, y: -1, z })).toBeCloseTo(candela);

      // Vertical angles only go up to 90 degrees, so there is no light upwards
      expect(sampler.candelaTowards({ x, y: 0.01, z })).toBe(0);
    }

    expect(sampler.candelaTowards({ x: 0, y: -1, z: 0 })).toBeGreaterThan(0);
    expect(sampler.candelaTowards({ x: 0, y: 1, z: 0 })).toBe(0);
  });

  it("reduces illuminance with the distance squared", () => {
    const sampler = createTestSampler([0]);

    for (const distance of [0.5, 1, 2, 10]) {
      const position = { x: 0, y: -distance, z: 0 };

      expect(sampler.candelaTowards(position)).toBeCloseTo(10);
      expect(sampler.illuminance(position)).toBeCloseTo(10 / distance ** 2);
    }

    expect(sampler.illuminance({ x: 0, y: 0, z: 0 })).toBe(0);
  });

  it("scales by the multiplier and ballast factors", () => {
    const source = createIesDocument([0, 90])
      .replace("\n1 1 1 2 2", "\n1 1 3 2 2")
      .replace("\n1 1 1\n", "\n0.5 0.8 100\n");

    const sampler = IESNA.createSampler(IESNA.parse(source));

    // 3 * 0.5 * 0.8 = 1.2
    expect(sampler.candela({ vertical: 0, horizontal: 0 })).toBeCloseTo(12);
    expect(sampler.peakCandela).toBeCloseTo(24);

    // The second factor is the file generation type in LM-63-2019
    expect(
      IESNA.createSampler(
        IESNA.parse(source.replace("IESNA:LM-63-1995", "IES:LM-63-2019")),
      ).peakCandela,
    ).toBeCloseTo(30);
  });

  it("reflects a 90-270 document about the 90-270 plane", () => {
    const sampler = IESNA.createSampler(IESNA.parse(typeC90270.data));

    // Second vertical sample of each plane in the document
    for (const [horizontal, candela] of [
      [0, 3386.96],
      [90, 3445.39],
      [180, 3386.96],
      [270, 3505.45],
    ]) {
      expect(sampler.candela({ vertical: 0.5, horizontal })).toBeCloseTo(
        candela,
      );
    }
  });

  it("isn't affected by later changes to the IES data", () => {
    const iesData = IESNA.parse(createIesDocument([0, 90, 180, 270, 360]));
    const sampler = IESNA.createSampler(iesData);

    iesData.photometricData.candela[0][0] = 1000;
    iesData.photometricData.horizontalAngles[1] = 1;
    iesData.photometricData.verticalAngles[1] = 1;

    expect(sampler.candela({ vertical: 0, horizontal: 0 })).toBeCloseTo(10);
    expect(sampler.candela({ vertical: 45, horizontal: 45 })).toBeCloseTo(15);
  });

  describe("beamAngle", () => {
    // Creates a sampler with the given vertical angles, and candela values for each
    // horizontal angle
    function create(
      verticalAngles: number[],
      planes: Record<number, number[]>,
    ): IESNA.IesSampler {
      const iesData = IESNA.parse(createIesDocument([0]));

      iesData.photometricData.verticalAngles = verticalAngles;
      iesData.photometricData.horizontalAngles =
        Object.keys(planes).map(Number);
      iesData.photometricData.candela = Object.values(planes);

      return IESNA.createSampler(iesData);
    }

    it("interpolates to find where the beam ends", () => {
      const sampler = create([0, 10, 20, 90], { 0: [100, 80, 0, 0] });

      // 50 is at 10 + 10 * 30 / 80 degrees, and 10 is at 10 + 10 * 70 / 80
      expect(sampler.beamAngle()).toBeCloseTo(27.5);
      expect(sampler.beamAngle({ threshold: 0.1 })).toBeCloseTo(37.5);
      expect(sampler.beamAngle({ threshold: 1 })).toBeCloseTo(0);
    });

    it("measures the plane containing the horizontal angle", () => {
      const sampler = create([0, 10, 20, 30], {
        0: [100, 0, 0, 0],
        90: [100, 100, 100, 0],
        180: [100, 100, 0, 0],
      });

      // 5 degrees on one side and 15 degrees on the other
      expect(sampler.beamAngle()).toBeCloseTo(20);
      expect(sampler.beamAngle({ horizontal: 180 })).toBeCloseTo(20);
      expect(sampler.beamAngle({ horizontal: 90 })).toBeCloseTo(50);
      expect(sampler.beamAngle({ horizontal: -90 })).toBeCloseTo(50);
    });

    it("includes the center of a beam that is dimmer in the middle", () => {
      const sampler = create([0, 30, 60, 90], { 0: [10, 10, 100, 0] });

      expect(sampler.beamAngle()).toBeCloseTo(150);
    });

    it("measures beams that aren't centered straight down", () => {
      const upwards = create([90, 170, 180], { 0: [0, 0, 100] });
      expect(upwards.beamAngle()).toBeCloseTo(10);

      const sideways = create([0, 30, 40, 50], {
        0: [0, 0, 100, 0],
        90: [0, 0, 0, 0],
        180: [0, 0, 0, 0],
      });
      expect(sideways.beamAngle()).toBeCloseTo(10);
    });

    it("ends the beam at the last vertical angle", () => {
      expect(create([0, 90], { 0: [10, 10] }).beamAngle()).toBeCloseTo(180);
      expect(create([0, 180], { 0: [10, 10] }).beamAngle()).toBeCloseTo(360);
    });

    it("returns zero when there is no light", () => {
      expect(create([0, 90], { 0: [0, 0] }).beamAngle()).toBe(0);
    });

    it.each([0, -1, 1.1, NaN])("rejects a threshold of %d", (threshold) => {
      const sampler = create([0, 90], { 0: [10, 0] });

      expect(() => sampler.beamAngle({ threshold })).toThrow(RangeError);
    });
  });
});
