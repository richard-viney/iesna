import { IesParseError } from "./errors";
import type { IesData, IesHeaders, IesTilt } from "./ies-data";

const tiltRegex = /^\s*TILT\s*=(.*)$/i;

// Matches the known variations of the version line, e.g. 'IESNA91',
// 'IESNA:LM-63-1995', 'IES:LM-63-2019', and 'ANSI/IESNA LM-63-2002'
const versionRegex =
  /^(ANSI\s*\/\s*)?(IES(NA)?[\s:_-]*)?LM[\s_-]*63|^IES(NA)?[\s:_-]*(86|91)\b/i;

// Reads through the lines of an IES document
class LineReader {
  private readonly lines: string[];
  private nextIndex = 0;

  constructor(source: string) {
    // Ignore everything after a DOS end-of-file character (Ctrl-Z)
    const [content] = source.split("\x1a", 1);

    this.lines = content.split(/\r\n|\r|\n/);
  }

  // Returns the next line without moving past it
  peek(): string | undefined {
    return this.lines[this.nextIndex];
  }

  // Returns the next line and moves past it
  read(): string | undefined {
    return this.lines[this.nextIndex++];
  }

  // The 1-based number of the last line that was read
  get lineNumber(): number {
    return Math.max(1, Math.min(this.nextIndex, this.lines.length));
  }
}

// Reads the version line if there is one. LM-63-1986 documents don't have one,
// and instead start with either a label or the TILT line.
function readVersion(reader: LineReader): string | undefined {
  while (reader.peek()?.trim() === "") {
    reader.read();
  }

  const line = reader.peek()?.trim();
  if (line === undefined) {
    throw new IesParseError("document is empty", 1);
  }

  if (!versionRegex.test(line)) {
    return undefined;
  }

  reader.read();

  return line;
}

// Reads all lines prior to the TILT line. Lines that aren't a '[KEYWORD] value'
// header are returned as labels, except for blank lines which are ignored.
function readHeaders(reader: LineReader): {
  headers: IesHeaders;
  labels: string[];
} {
  // There is no prototype so that any header name is safe to use as a key
  const headers = Object.create(null) as IesHeaders;
  const labels: string[] = [];

  let more: string[] | undefined = undefined;

  for (;;) {
    const line = reader.peek()?.trim();
    if (line === undefined || tiltRegex.test(line)) {
      break;
    }

    reader.read();

    const result = /^\[([^\]]*)\](.*)$/.exec(line);
    if (result === null) {
      if (line !== "") {
        labels.push(line);
      }

      continue;
    }

    const header = result[1].trim();
    const value = result[2].trim();

    // The 'MORE' header adds information to the previous value. It's treated as
    // a label if there isn't one.
    if (header === "MORE") {
      if (more === undefined) {
        labels.push(line);
      } else {
        more.push(value);
      }

      continue;
    }

    more = [];

    (headers[header] ??= []).push({ value, more });
  }

  return { headers, labels };
}

function readTilt(reader: LineReader): string {
  const result = tiltRegex.exec(reader.read() ?? "");

  if (result === null) {
    throw new IesParseError("missing TILT line", reader.lineNumber);
  }

  const tilt = result[1].trim();
  const keyword = tilt.toUpperCase();

  return keyword === "NONE" || keyword === "INCLUDE" ? keyword : tilt;
}

// Reads the numbers that make up the remainder of an IES document. Line breaks
// between them aren't significant.
class NumberReader {
  private readonly values: number[] = [];
  private readonly lineNumbers: number[] = [];
  private readonly lastLineNumber: number;
  private nextIndex = 0;

  constructor(reader: LineReader) {
    let line: string | undefined;
    while ((line = reader.read()) !== undefined) {
      for (const element of line.split(/[\s,]+/)) {
        if (element === "") {
          continue;
        }

        const value = Number(element);
        if (!Number.isFinite(value)) {
          throw new IesParseError(
            `invalid number "${element}"`,
            reader.lineNumber,
          );
        }

        this.values.push(value);
        this.lineNumbers.push(reader.lineNumber);
      }
    }

    this.lastLineNumber = reader.lineNumber;
  }

  // The line number of the last number that was read
  get lineNumber(): number {
    return this.lineNumbers[this.nextIndex - 1] ?? this.lastLineNumber;
  }

  read(): number {
    if (this.nextIndex >= this.values.length) {
      throw new IesParseError(
        "document has too few numbers",
        this.lastLineNumber,
      );
    }

    return this.values[this.nextIndex++];
  }

  readCount(name: string): number {
    const count = this.read();

    if (!Number.isInteger(count) || count < 1) {
      throw new IesParseError(
        `invalid number of ${name} "${count}"`,
        this.lineNumber,
      );
    }

    return count;
  }

  readList(count: number): number[] {
    const values: number[] = [];
    for (let i = 0; i < count; i++) {
      values.push(this.read());
    }

    return values;
  }

  readAscendingList(name: string, count: number): number[] {
    const values: number[] = [];
    for (let i = 0; i < count; i++) {
      const value = this.read();

      if (i > 0 && value <= values[i - 1]) {
        throw new IesParseError(
          `${name} aren't in ascending order, found ${value} after ${values[i - 1]}`,
          this.lineNumber,
        );
      }

      values.push(value);
    }

    return values;
  }

  expectEnd(): void {
    if (this.nextIndex < this.values.length) {
      throw new IesParseError(
        "document has too many numbers",
        this.lineNumbers[this.nextIndex],
      );
    }
  }
}

function readTiltData(numbers: NumberReader, tilt: string): IesTilt {
  if (tilt === "NONE") {
    return { type: "none" };
  }

  if (tilt !== "INCLUDE") {
    return { type: "file", filename: tilt };
  }

  const lampToLuminaireGeometry = numbers.read();
  const count = numbers.readCount("tilt angles");

  return {
    type: "include",
    lampToLuminaireGeometry,
    angles: numbers.readAscendingList("tilt angles", count),
    multipliers: numbers.readList(count),
  };
}

// Reads a number that identifies one of the given options
function readOption<T>(
  numbers: NumberReader,
  name: string,
  options: Record<number, T | undefined>,
): T {
  const value = numbers.read();
  const option = options[value];

  if (option === undefined) {
    throw new IesParseError(`unknown ${name} "${value}"`, numbers.lineNumber);
  }

  return option;
}

function readDocument(source: string): IesData {
  const reader = new LineReader(source);

  const version = readVersion(reader);
  const { headers, labels } = readHeaders(reader);
  const tiltLine = readTilt(reader);

  const numbers = new NumberReader(reader);

  const tilt = readTiltData(numbers, tiltLine);

  const lamp = {
    lampCount: numbers.read(),
    lumensPerLamp: numbers.read(),
    multiplier: numbers.read(),
  };

  const verticalAngleCount = numbers.readCount("vertical angles");
  const horizontalAngleCount = numbers.readCount("horizontal angles");

  const photometricType = readOption(numbers, "photometric type", {
    1: "C" as const,
    2: "B" as const,
    3: "A" as const,
  });

  const units = readOption(numbers, "units", {
    1: "feet" as const,
    2: "meters" as const,
  });

  const luminousOpening = {
    width: numbers.read(),
    length: numbers.read(),
    height: numbers.read(),
  };

  const ballastFactor = numbers.read();
  const ballastLampPhotometricFactor = numbers.read();
  const inputWatts = numbers.read();

  // LM-63-2019 replaced the ballast-lamp photometric factor with a code for how
  // the file was generated, which must not be used to scale candela values
  const electricalData = /LM[\s_-]*63[\s_-]*(20)?19\b/i.test(version ?? "")
    ? {
        ballastFactor,
        ballastLampPhotometricFactor: 1,
        fileGenerationType: ballastLampPhotometricFactor,
        inputWatts,
      }
    : { ballastFactor, ballastLampPhotometricFactor, inputWatts };

  const verticalAngles = numbers.readAscendingList(
    "vertical angles",
    verticalAngleCount,
  );
  const horizontalAngles = numbers.readAscendingList(
    "horizontal angles",
    horizontalAngleCount,
  );

  const candela: number[][] = [];
  for (let i = 0; i < horizontalAngleCount; i++) {
    candela.push(numbers.readList(verticalAngleCount));
  }

  numbers.expectEnd();

  return {
    version,
    headers,
    labels,
    tilt,
    lamp,
    units,
    luminousOpening,
    electricalData,
    photometricData: {
      photometricType,
      verticalAngles,
      horizontalAngles,
      candela,
    },
  };
}

// Standardizes IES data that has no horizontal sweep by repeating samples.
function standardizeHorizontalAngles0(data: IesData): void {
  data.photometricData.horizontalAngles = [
    0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180, 202.5, 225, 247.5, 270,
    292.5, 315, 337.5, 360,
  ];

  const array = data.photometricData.candela[0];

  for (let i = 1; i < data.photometricData.horizontalAngles.length; i++) {
    data.photometricData.candela.push(array);
  }
}

// Standardizes IES data that has a 90 degree horizontal sweep by reflecting
// samples about the 90 degree plane, and then about the 180 degree plane.
function standardizeHorizontalAngles90(data: IesData): void {
  reflectAboutLastHorizontalAngle(data, 90);
  reflectAboutLastHorizontalAngle(data, 180);
}

// Standardizes IES data that has a 180 degree horizontal sweep by reflecting
// samples about the 180 degree plane.
function standardizeHorizontalAngles180(data: IesData): void {
  reflectAboutLastHorizontalAngle(data, 180);
}

// Appends a reflection of the existing samples about the given angle, which
// must be the final horizontal angle. The plane at that angle isn't repeated.
function reflectAboutLastHorizontalAngle(data: IesData, angle: number): void {
  const { horizontalAngles, candela } = data.photometricData;

  horizontalAngles.push(
    ...horizontalAngles
      .slice(0, -1)
      .reverse()
      .map((horizontalAngle) => 2 * angle - horizontalAngle),
  );
  candela.push(...candela.slice(0, -1).reverse());
}

// Standardizes IES data that spans 90 to 270 degrees by reflecting samples
// about the 90-270 degree photometric plane. LM-63-1995 allowed this layout
// for Type C photometry. LM-63-2002 removed it, but files that declare
// LM-63-1995 still use it.
function standardizeHorizontalAngles270(data: IesData): void {
  const { horizontalAngles, candela } = data.photometricData;
  const leftIndices: number[] = [];
  const rightIndices: number[] = [];

  for (let i = 0; i < horizontalAngles.length; i++) {
    if (horizontalAngles[i] <= 180) {
      leftIndices.push(i);
    }

    if (horizontalAngles[i] >= 180) {
      rightIndices.push(i);
    }
  }

  leftIndices.reverse();
  rightIndices.reverse();

  data.photometricData.horizontalAngles = [
    ...leftIndices.map((index) => 180 - horizontalAngles[index]),
    ...horizontalAngles.slice(1),
    ...rightIndices.slice(1).map((index) => 540 - horizontalAngles[index]),
  ];

  data.photometricData.candela = [
    ...leftIndices.map((index) => candela[index]),
    ...candela.slice(1),
    ...rightIndices.slice(1).map((index) => candela[index]),
  ];

  // Without a measured 180 degree plane, interpolate across the seam
  // between the reflected planes on either side of 0/360 degrees.
  const reflectedAngles = data.photometricData.horizontalAngles;
  const reflectedCandela = data.photometricData.candela;
  if (reflectedAngles[0] !== 0) {
    const lastIndex = reflectedAngles.length - 1;
    const distanceTo360 = 360 - reflectedAngles[lastIndex];
    const fraction = distanceTo360 / (distanceTo360 + reflectedAngles[0]);
    const seamCandela = reflectedCandela[lastIndex].map(
      (value, index) => value + (reflectedCandela[0][index] - value) * fraction,
    );

    reflectedAngles.unshift(0);
    reflectedAngles.push(360);
    reflectedCandela.unshift(seamCandela);
    reflectedCandela.push(seamCandela);
  }
}

// Returns whether the IES data is a full Type C horizontal sweep that is only
// missing its closing 360 degree plane, e.g. 0/90/180/270. If the gap to 360
// degrees is larger than the preceding step then other planes are missing too,
// and the sweep can't be closed without making up data. At least three planes are
// needed to describe a full sweep.
function isMissingHorizontalAngle360(data: IesData): boolean {
  const { horizontalAngles } = data.photometricData;
  const lastAngle = horizontalAngles[horizontalAngles.length - 1];
  const lastStep = lastAngle - horizontalAngles[horizontalAngles.length - 2];

  // Allow for angles that were rounded when written, e.g. 360/11 degree steps
  const tolerance = 0.1;

  return (
    horizontalAngles.length >= 3 &&
    horizontalAngles[0] === 0 &&
    lastAngle < 360 &&
    360 - lastAngle <= lastStep + tolerance
  );
}

// Standardizes IES data that is missing the closing plane of a full horizontal
// sweep by adding the 360 degree plane, which is the same direction as the 0
// degree plane. LM-63-2002 (section 5.18) requires Type C horizontal angles to
// start at 0 and end at 0, 90, 180 or 360. EULUMDAT (LDT) omits the 360 degree
// plane of a full sweep, and some converted files appear to carry over those
// planes directly.
function standardizeHorizontalAngles360(data: IesData): void {
  data.photometricData.horizontalAngles.push(360);
  data.photometricData.candela.push(data.photometricData.candela[0]);
}

// Some Type C IES documents contain incomplete horizontal angles. This includes
// documents that only sweep 90 degrees horizontal and others that only contain
// a single horizontal sweep. This function standardizes the passed IES document
// to include a complete 360 degree horizontal sweep.
function standardizeHorizontalAngles(data: IesData): void {
  const { horizontalAngles } = data.photometricData;
  const firstHorizontalAngle = horizontalAngles[0];
  const lastHorizontalAngle = horizontalAngles[horizontalAngles.length - 1];

  if (firstHorizontalAngle === 0 && lastHorizontalAngle === 0) {
    standardizeHorizontalAngles0(data);
  } else if (firstHorizontalAngle === 0 && lastHorizontalAngle === 90) {
    standardizeHorizontalAngles90(data);
  } else if (firstHorizontalAngle === 0 && lastHorizontalAngle === 180) {
    standardizeHorizontalAngles180(data);
  } else if (firstHorizontalAngle === 90 && lastHorizontalAngle === 270) {
    standardizeHorizontalAngles270(data);
  } else if (isMissingHorizontalAngle360(data)) {
    standardizeHorizontalAngles360(data);
  } else if (firstHorizontalAngle !== 0 || lastHorizontalAngle !== 360) {
    throw Error(
      `iesna: unsupported horizontal angles from ${firstHorizontalAngle} to ${lastHorizontalAngle}, ` +
        "expected 0 to 0/90/180/360, 90 to 270, or a full sweep from 0 " +
        "missing only the 360 degree plane",
    );
  }
}

/**
 * Parses the given IES document into an IesData object. Throws an
 * `IesParseError` if the document isn't valid.
 *
 * Type C photometric data is expanded to a full 360 degree horizontal sweep.
 * Type A and Type B photometric data is returned exactly as it is in the
 * document, and can't be sampled or rendered.
 */
export function parse(source: string): IesData {
  const iesData = readDocument(source);

  if (iesData.photometricData.photometricType === "C") {
    if (iesData.photometricData.verticalAngles.length < 2) {
      throw Error("iesna: at least two vertical angles are required");
    }

    standardizeHorizontalAngles(iesData);
  }

  return iesData;
}
