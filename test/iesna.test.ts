import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import typeC0270 from "../ies-lights/type-c-0-270";
import typeC90270 from "../ies-lights/type-c-90-270";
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

  it.each([
    {
      name: "evenly spaced 0-90",
      angles: [0, 45, 90],
      expectedAngles: [0, 45, 90, 135, 180, 225, 270, 315, 360],
      expectedCandela: [10, 20, 30, 20, 10, 20, 30, 20, 10],
    },
    {
      name: "unevenly spaced 0-90",
      angles: [0, 30, 90],
      expectedAngles: [0, 30, 90, 150, 180, 210, 270, 330, 360],
      expectedCandela: [10, 20, 30, 20, 10, 20, 30, 20, 10],
    },
    {
      name: "evenly spaced 0-180",
      angles: [0, 90, 180],
      expectedAngles: [0, 90, 180, 270, 360],
      expectedCandela: [10, 20, 30, 20, 10],
    },
    {
      name: "unevenly spaced 0-180",
      angles: [0, 20, 50, 180],
      expectedAngles: [0, 20, 50, 180, 310, 340, 360],
      expectedCandela: [10, 20, 30, 40, 30, 20, 10],
    },
  ])(
    "reflects an $name sweep",
    ({ angles, expectedAngles, expectedCandela }) => {
      const { horizontalAngles, candela } = IESNA.parse(
        createIesDocument(angles),
      ).photometricData;

      expect(horizontalAngles).toEqual(expectedAngles);
      expect(candela.map((plane) => plane[0])).toEqual(expectedCandela);
    },
  );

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
    { name: "starts at 45 degrees", angles: [45, 180, 270] },
    { name: "has only two planes", angles: [0, 200] },
    { name: "has a single 270 degree plane", angles: [270] },
    { name: "ends before 180 degrees", angles: [0, 170] },
    { name: "is 45 to 90 degrees", angles: [45, 90] },
    { name: "is 90 to 180 degrees", angles: [90, 180] },
    { name: "is 45 to 360 degrees", angles: [45, 180, 360] },
  ])("rejects a sweep that $name", ({ angles }) => {
    expect(() => IESNA.parse(createIesDocument(angles))).toThrow(
      `unsupported horizontal angles from ${angles[0]} to ${angles[angles.length - 1]},`,
    );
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

  it("reflects a 90-270 sweep with several planes on each side", () => {
    const { horizontalAngles, candela } = IESNA.parse(
      createIesDocument([90, 120, 150, 180, 200, 230, 270]),
    ).photometricData;

    expect(horizontalAngles).toEqual([
      0, 30, 60, 90, 120, 150, 180, 200, 230, 270, 310, 340, 360,
    ]);
    expect(candela.map((plane) => plane[0])).toEqual([
      40, 30, 20, 10, 20, 30, 40, 50, 60, 70, 60, 50, 40,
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

  it("samples the 0/360 degree horizontal seam", () => {
    const iesData = IESNA.parse(createIesDocument([0, 90, 180, 270]));

    // The 0 degree plane is 10 candela, and the squared distance is 2
    for (const z of [0, -0, 1e-9, -1e-9]) {
      expect(IESNA.sample({ iesData, x: -1, y: 1, z })).toBeCloseTo(5);
    }
  });

  it("samples the final vertical angle", () => {
    const iesData = IESNA.parse(createIesDocument([0, 90, 180, 270]));

    // Vertical angles go from 0 to 90 degrees, so this is exactly on the last
    expect(IESNA.sample({ iesData, x: 1, y: 0, z: 0 })).toBeCloseTo(30);

    // Anything past the final vertical angle has no light
    expect(IESNA.sample({ iesData, x: 1, y: -0.01, z: 0 })).toBe(0);
  });

  it("parses large documents quickly", () => {
    const count = 721;
    const angles = Array.from({ length: count }, (_, i) => i / 2);
    const row = angles.join(" ");
    const { candela } = IESNA.parse(`IESNA:LM-63-2002
TILT=NONE
1 1 1 ${count} ${count} 1 2 0 0 0
1 1 1
${row}
${row}
${angles.map(() => row).join("\n")}`).photometricData;

    expect(candela).toHaveLength(count);
    expect(candela[count - 1][count - 1]).toBe(360);
  });

  it("parses TILT=INCLUDE data", () => {
    const source = createIesDocument([0, 90, 180, 270, 360]);
    const expected = IESNA.parse(source);

    expect(expected.tilt).toEqual({ type: "none" });

    expect(
      IESNA.parse(
        source.replace("TILT=NONE", "TILT=INCLUDE\n1\n3\n0 45 90\n1 0.9 0.8"),
      ),
    ).toEqual({
      ...expected,
      tilt: {
        type: "include",
        lampToLuminaireGeometry: 1,
        angles: [0, 45, 90],
        multipliers: [1, 0.9, 0.8],
      },
    });
  });

  it("returns the name of a separate TILT file", () => {
    const source = createIesDocument([0]).replace("=NONE", "=Lamp.tlt");

    expect(IESNA.parse(source).tilt).toEqual({
      type: "file",
      filename: "Lamp.tlt",
    });
  });

  it.each([
    [2, "B"],
    [3, "A"],
  ])("parses but doesn't sample photometric type %i (%s)", (type, name) => {
    const angles = [-90, 0, 90];
    const iesData = IESNA.parse(
      createIesDocument(angles).replace("2 3 1 2", `2 3 ${type} 2`),
    );

    expect(iesData.photometricData).toEqual({
      photometricType: name,
      verticalAngles: [0, 90],
      horizontalAngles: angles,
      candela: [
        [10, 10],
        [20, 20],
        [30, 30],
      ],
    });
    expect(() => IESNA.sample({ iesData, x: 1, y: 1, z: 1 })).toThrow(
      "only Type C photometric data can be sampled",
    );
  });

  it("rejects an unknown photometric type", () => {
    const source = createIesDocument([0]).replace("2 1 1 2", "2 1 4 2");

    expect(() => IESNA.parse(source)).toThrow('unknown photometric type "4"');
  });

  it("parses headers", () => {
    const source = createIesDocument([0]).replace(
      "TILT=NONE",
      `[TEST] first
[MORE] more 1
[MORE] more 2

  [MANUFAC]   Acme [NZ] Ltd
[TEST] second
unexpected text
[constructor] a
[__proto__] b
 Tilt = none`,
    );

    const { version, headers, labels, tilt } = IESNA.parse(source);

    expect(version).toBe("IESNA:LM-63-1995");
    expect(Object.entries(headers)).toEqual([
      [
        "TEST",
        [
          { value: "first", more: ["more 1", "more 2"] },
          { value: "second", more: [] },
        ],
      ],
      ["MANUFAC", [{ value: "Acme [NZ] Ltd", more: [] }]],
      ["constructor", [{ value: "a", more: [] }]],
      ["__proto__", [{ value: "b", more: [] }]],
    ]);
    expect(labels).toEqual(["unexpected text"]);
    expect(tilt).toEqual({ type: "none" });
  });

  it.each([
    "IESNA91",
    "IESNA:LM-63-1995",
    "IESNA:LM-63-2002",
    "IES:LM-63-2019",
    "IES:LM-63-19",
    "IESNA:LM63-1995",
    "ANSI/IESNA LM-63-2002",
    "ANSI/IES LM-63-19",
    "LM-63-2002",
  ])("reads version %s", (version) => {
    const source = createIesDocument([0]).replace("IESNA:LM-63-1995", version);

    expect(IESNA.parse(source)).toMatchObject({ version, labels: [] });
  });

  it("returns MORE as a label when there is no previous header", () => {
    const { headers, labels } = IESNA.parse(
      createIesDocument([0]).replace("TILT", "[MORE] a\nTILT"),
    );

    expect(Object.keys(headers)).toEqual([]);
    expect(labels).toEqual(["[MORE] a"]);
  });

  it("parses LM-63-1986 documents, which have no version line", () => {
    const source = createIesDocument([0]);

    expect(
      IESNA.parse(source.replace("IESNA:LM-63-1995", "Downlight\nAcme Ltd")),
    ).toMatchObject({
      version: undefined,
      labels: ["Downlight", "Acme Ltd"],
    });
    expect(IESNA.parse(source.replace("IESNA:LM-63-1995\n", ""))).toMatchObject(
      { version: undefined, labels: [] },
    );
  });

  it.each(["\r\n", "\r"])("parses documents with %j line endings", (ending) => {
    const source = createIesDocument([0, 90]);

    expect(IESNA.parse(source.replaceAll("\n", ending))).toEqual(
      IESNA.parse(source),
    );
  });

  it.each([
    { source: "", error: "document is empty" },
    { source: "IESNA91\n[TEST] a", error: "missing TILT line" },
    {
      source: "IESNA91\nTILT=NONE\n1 2 x",
      error: 'invalid number "x"',
    },
    {
      source: "IESNA91\nTILT=NONE\n1 Infinity",
      error: 'invalid number "Infinity"',
    },
    {
      source: "IESNA91\nTILT=NONE\n1 1e999",
      error: 'invalid number "1e999"',
    },
    { source: "IESNA91\nTILT=NONE\n1 2", error: "too few numbers" },
  ])("rejects a document with error: $error", ({ source, error }) => {
    expect(() => IESNA.parse(source)).toThrow(error);
  });

  it.each([
    { from: "10 10\n", to: "10 10 5\n", error: "too many numbers" },
    {
      from: "0 90\n",
      to: "90 0\n",
      error: "vertical angles aren't in ascending",
    },
    {
      from: "0 90\n",
      to: "0 0\n",
      error: "vertical angles aren't in ascending",
    },
    { from: "1 2 1 1 2", to: "1 0 1 1 2", error: 'vertical angles "0"' },
    { from: "1 2 1 1 2", to: "1 1.5 1 1 2", error: 'vertical angles "1.5"' },
    { from: "1 2 1 1 2", to: "1 2 -1 1 2", error: 'horizontal angles "-1"' },
  ])("rejects $to with error: $error", ({ from, to, error }) => {
    const source = createIesDocument([0]);

    expect(source).toContain(from);
    expect(() => IESNA.parse(source.replace(from, to))).toThrow(error);
  });

  it("rejects horizontal angles that aren't in ascending order", () => {
    expect(() =>
      IESNA.parse(createIesDocument([0, 270, 90, 180, 360])),
    ).toThrow(
      "horizontal angles aren't in ascending order, found 90 after 270",
    );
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

  it("scales samples by the multiplier and ballast factors", () => {
    const iesData = IESNA.parse(
      createIesDocument([0])
        .replace("\n1 1 1 2 1", "\n1 1 3 2 1")
        .replace("\n1 1 1\n", "\n0.5 0.8 100\n"),
    );

    expect(iesData.electricalData).toEqual({
      ballastFactor: 0.5,
      ballastLampPhotometricFactor: 0.8,
      inputWatts: 100,
    });

    // 10 candela scaled by 3 * 0.5 * 0.8, at a squared distance of 4
    expect(IESNA.sample({ iesData, x: 0, y: 2, z: 0 })).toBeCloseTo(3);
  });

  it.each(["IES:LM-63-2019", "IES:LM-63-19", "ANSI/IES LM-63-19"])(
    "doesn't scale samples by the file generation type for %s",
    (version) => {
      const iesData = IESNA.parse(
        createIesDocument([0])
          .replace("IESNA:LM-63-1995", version)
          .replace("\n1 1 1\n", "\n0.5 1.1 100\n"),
      );

      expect(iesData.electricalData).toEqual({
        ballastFactor: 0.5,
        ballastLampPhotometricFactor: 1,
        fileGenerationType: 1.1,
        inputWatts: 100,
      });
      expect(IESNA.sample({ iesData, x: 0, y: 1, z: 0 })).toBeCloseTo(5);
    },
  );

  it("ignores everything after a DOS end-of-file character", () => {
    const source = createIesDocument([0]);

    expect(IESNA.parse(`${source}\x1a`)).toEqual(IESNA.parse(source));
    expect(IESNA.parse(`${source}\x1a junk`)).toEqual(IESNA.parse(source));
  });

  it.each([",", ", ", "\t", "\u00a0", "  "])(
    "parses values separated by %j",
    (separator) => {
      const source = createIesDocument([0]);

      expect(
        IESNA.parse(source.replace("\n0 90\n", `\n0${separator}90\n`)),
      ).toEqual(IESNA.parse(source));
    },
  );

  it("rejects a single vertical angle", () => {
    const source = createIesDocument([0])
      .replace("1 2 1 1 2", "1 1 1 1 2")
      .replace("\n0 90\n", "\n0\n")
      .replace("10 10", "10");

    expect(() => IESNA.parse(source)).toThrow(
      "at least two vertical angles are required",
    );
  });

  it("returns undefined for headers that aren't in the document", () => {
    const { headers } = IESNA.parse(
      createIesDocument([0]).replace("TILT", "[MANUFAC] Acme\nTILT"),
    );

    expect(headers.MANUFAC?.[0].value).toBe("Acme");
    expect(headers.LAMP?.[0].value).toBeUndefined();
  });

  it.each([
    { from: "TILT=NONE", to: "TILT", line: 9 },
    { from: "\n1 1 1\n", to: "\n1 x 1\n", line: 5 },
    { from: "1 2 1 1 2", to: "1 2 1 9 2", line: 4 },
    { from: "1 2 1 1 2", to: "1 -2 1 1 2", line: 4 },
    { from: "\n0 90\n", to: "\n0\n-90\n", line: 7 },
    { from: "\n10 10\n", to: "\n10\n", line: 9 },
    { from: "\n10 10\n", to: "\n10 10\n\n10\n", line: 10 },
  ])("reports $to on line $line", ({ from, to, line }) => {
    const source = createIesDocument([0]);
    expect(source).toContain(from);

    const parse = (): unknown => IESNA.parse(source.replace(from, to));

    expect(parse).toThrow(IESNA.IesParseError);
    expect(parse).toThrow(
      expect.objectContaining({ name: "IesParseError", line }),
    );
    expect(parse).toThrow(`(line ${line})`);
  });

  it.each([
    [1, "feet"],
    [2, "meters"],
  ])("parses units %i as %s", (value, units) => {
    const source = createIesDocument([0]).replace(
      "2 1 1 2 0 0 0",
      `2 1 1 ${value} 3 4 5`,
    );

    expect(IESNA.parse(source)).toMatchObject({
      units,
      luminousOpening: { width: 3, length: 4, height: 5 },
    });
  });

  it("rejects unknown units", () => {
    const source = createIesDocument([0]).replace("2 1 1 2", "2 1 1 7");

    expect(() => IESNA.parse(source)).toThrow('unknown units "7"');
  });
});
