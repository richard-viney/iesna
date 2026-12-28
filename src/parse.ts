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
  const headers: IesHeaders = {};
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

    // Header names aren't case-sensitive. This also means that they can't clash with
    // properties that all objects have, e.g. 'constructor'.
    const header = result[1].trim().toUpperCase();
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

/**
 * Parses the given IES document into an IesData object. Throws an
 * `IesParseError` if the document isn't valid.
 */
export function parse(source: string): IesData {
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
