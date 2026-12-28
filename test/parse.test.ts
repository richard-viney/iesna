import { describe, expect, it } from "vitest";
import IesLights from "../ies-lights";
import * as IESNA from "../src";
import { createIesDocument } from "./create-ies-document";

describe("parse", () => {
  it("parses all test documents", () => {
    for (const light of IesLights) {
      IESNA.parse(light.data);
    }
  });

  it("parses the example document from the specification", () => {
    // From section 4 of vendor/iesna-c/spec.txt
    const iesData = IESNA.parse(`IESNA:LM-63-1995
[TEST] ABC1234 ABC Laboratories
[MANUFAC] Aardvark Lighting Inc.
[LUMCAT] SKYVIEW 123-XYZ-abs-400
[LUMINAIRE] Wide beam flood to be used without tilt
[LAMPCAT] MH-400-CLEAR
[LAMP] Metal Halide 400 watt
[BALLASTCAT] Global 16G6031-17R
[BALLAST] 400W 277V MH
[MAINTCAT] 4
[OTHER] This luminaire is useful as an indirect flood
[MORE] and to reduce light pollution in down light
[MORE] applications.
[SEARCH] POLLUTION SPORTS INDIRECT
[BLOCK]
[LUMCAT] TENNISVIEW 123-XYZ-abc-400
[LUMINAIRE] Wide beam flood for indirect applications.
[ENDBLOCK]
TILT=INCLUDE
1
13
0 15 30 45 60 75 90 105 120 135 150 165 180
1.0 .95 .94 .90 .88 .87 .98 .87 .88 .90 .94 .95 1.0
1 50000 1 5 3 1 1 .5 .6 0
1.0 1.0 495
0 22.5 45 67.5 90
0 45 90
10000 50000 25000 10000 5000
10000 35000 16000 8000 3000
10000 20000 10000 5000 1000
`);

    expect(iesData.headers.LUMCAT).toEqual([
      { value: "SKYVIEW 123-XYZ-abs-400", more: [] },
      { value: "TENNISVIEW 123-XYZ-abc-400", more: [] },
    ]);
    expect(iesData.headers.OTHER).toEqual([
      {
        value: "This luminaire is useful as an indirect flood",
        more: ["and to reduce light pollution in down light", "applications."],
      },
    ]);
    expect(iesData).toMatchObject({
      version: "IESNA:LM-63-1995",
      labels: [],
      tilt: {
        type: "include",
        lampToLuminaireGeometry: 1,
        angles: [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180],
        multipliers: [
          1, 0.95, 0.94, 0.9, 0.88, 0.87, 0.98, 0.87, 0.88, 0.9, 0.94, 0.95, 1,
        ],
      },
      lamp: { lampCount: 1, lumensPerLamp: 50000, multiplier: 1 },
      units: "feet",
      luminousOpening: { width: 0.5, length: 0.6, height: 0 },
      electricalData: {
        ballastFactor: 1,
        ballastLampPhotometricFactor: 1,
        inputWatts: 495,
      },
      photometricData: {
        photometricType: "C",
        verticalAngles: [0, 22.5, 45, 67.5, 90],
        horizontalAngles: [0, 45, 90],
        candela: [
          [10000, 50000, 25000, 10000, 5000],
          [10000, 35000, 16000, 8000, 3000],
          [10000, 20000, 10000, 5000, 1000],
        ],
      },
    });
  });

  it.each([
    [1, "C"],
    [2, "B"],
    [3, "A"],
  ])(
    "returns photometric type %i (%s) as it is in the document",
    (type, name) => {
      const angles = [-90, 0, 90];

      expect(
        IESNA.parse(
          createIesDocument(angles).replace("2 3 1 2", `2 3 ${type} 2`),
        ).photometricData,
      ).toEqual({
        photometricType: name,
        verticalAngles: [0, 90],
        horizontalAngles: angles,
        candela: [
          [10, 10],
          [20, 20],
          [30, 30],
        ],
      });
    },
  );

  it("reads the LM-63-2019 file generation type", () => {
    const source = createIesDocument([0]).replace("\n1 1 1\n", "\n0.5 1.1 9\n");

    expect(IESNA.parse(source).electricalData).toEqual({
      ballastFactor: 0.5,
      ballastLampPhotometricFactor: 1.1,
      inputWatts: 9,
    });

    for (const version of [
      "IES:LM-63-2019",
      "IES:LM-63-19",
      "ANSI/IES LM-63-19",
    ]) {
      expect(
        IESNA.parse(source.replace("IESNA:LM-63-1995", version)).electricalData,
      ).toEqual({
        ballastFactor: 0.5,
        ballastLampPhotometricFactor: 1,
        fileGenerationType: 1.1,
        inputWatts: 9,
      });
    }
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
      ["CONSTRUCTOR", [{ value: "a", more: [] }]],
      ["__PROTO__", [{ value: "b", more: [] }]],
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

  it("ignores the case of header names", () => {
    const { headers } = IESNA.parse(
      createIesDocument([0]).replace(
        "TILT",
        "[Manufac] Acme\n[more] Ltd\n[MANUFAC] Other\nTILT",
      ),
    );

    expect(headers).toEqual({
      MANUFAC: [
        { value: "Acme", more: ["Ltd"] },
        { value: "Other", more: [] },
      ],
    });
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
