import type { IesData, IesHeaders, IesTiltData } from "./ies-data";

function removeLeadingBlankLines(lines: string[]): void {
  while (lines.length > 0 && lines[0].trim() === "") {
    lines.shift();
  }
}

const tiltRegex = /^\s*TILT\s*=(.*)$/i;

// Matches the known variations of the version line, e.g. 'IESNA91',
// 'IESNA:LM-63-1995', 'IES:LM-63-2019', and 'ANSI/IESNA LM-63-2002'
const versionRegex =
  /^(ANSI\s*\/\s*)?(IES(NA)?[\s:_-]*)?LM[\s_-]*63|^IES(NA)?[\s:_-]*(86|91)\b/i;

// Reads the version line if there is one. LM-63-1986 documents don't have one,
// and instead start with either a label or the TILT line.
function readDocumentVersion(lines: string[]): string | undefined {
  if (lines.length === 0) {
    throw Error("iesna: failed reading document version");
  }

  const line = lines[0].trim();

  if (!versionRegex.test(line)) {
    return undefined;
  }

  lines.shift();

  return line;
}

// Reads all lines prior to the TILT line. Lines that aren't a '[KEYWORD] value'
// header are returned as labels, except for blank lines which are ignored.
function readDocumentHeaders(lines: string[]): {
  headers: IesHeaders;
  labels: string[];
} {
  // There is no prototype so that any header name is safe to use as a key
  const headers = Object.create(null) as IesHeaders;
  const labels: string[] = [];

  let more: string[] | undefined = undefined;

  while (lines.length > 0 && !tiltRegex.test(lines[0])) {
    const line = lines[0].trim();
    lines.shift();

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

    if (!(header in headers)) {
      headers[header] = [{ value, more }];
    } else {
      headers[header].push({ value, more });
    }
  }

  return { headers, labels };
}

function readDocumentTilt(lines: string[]): string {
  const result = lines.length > 0 ? tiltRegex.exec(lines[0]) : null;

  if (result === null) {
    throw Error("iesna: missing TILT value");
  }

  lines.shift();

  const tilt = result[1].trim();
  const keyword = tilt.toUpperCase();

  return keyword === "NONE" || keyword === "INCLUDE" ? keyword : tilt;
}

function readDocumentCandelaValues(lines: string[]): number[] {
  const buffer = [];

  for (const line of lines) {
    const elements = line.split(/[\s,]+/).filter((n) => n.length > 0);

    for (const element of elements) {
      const value = Number(element);
      if (!Number.isFinite(value)) {
        throw Error(`iesna: invalid number "${element}"`);
      }

      buffer.push(value);
    }
  }

  return buffer;
}

interface IesDocument {
  version: string | undefined;
  headers: IesHeaders;
  labels: string[];
  tilt: string;
  values: number[];
}

function readDocument(source: string): IesDocument {
  // Ignore everything after a DOS end-of-file character (Ctrl-Z)
  const [content] = source.split("\x1a", 1);

  const lines = content.split(/\r\n|\r|\n/);
  removeLeadingBlankLines(lines);

  const version = readDocumentVersion(lines);
  const { headers, labels } = readDocumentHeaders(lines);
  const tilt = readDocumentTilt(lines);
  const values = readDocumentCandelaValues(lines);

  return { version, headers, labels, tilt, values };
}

function validateAscending(name: string, angles: number[]): void {
  for (let i = 1; i < angles.length; i++) {
    if (angles[i] <= angles[i - 1]) {
      throw Error(
        `iesna: ${name} angles aren't in ascending order, found ${angles[i]} after ${angles[i - 1]}`,
      );
    }
  }
}

function parseIesData(document: IesDocument): IesData {
  let nextValueIndex = 0;

  function getNextValue(): number {
    if (nextValueIndex >= document.values.length) {
      throw Error("iesna: parsing document found too few values");
    }

    return document.values[nextValueIndex++];
  }

  function getNextCount(name: string): number {
    const count = getNextValue();

    if (!Number.isInteger(count) || count < 1) {
      throw Error(`iesna: invalid number of ${name} "${count}"`);
    }

    return count;
  }

  function getNextValues(count: number): number[] {
    const values: number[] = [];
    for (let i = 0; i < count; i++) {
      values.push(getNextValue());
    }

    return values;
  }

  function getTiltData(): IesTiltData {
    const lampToLuminaireGeometry = getNextValue();
    const count = getNextCount("tilt angles");

    return {
      lampToLuminaireGeometry,
      angles: getNextValues(count),
      multipliers: getNextValues(count),
    };
  }

  const tiltData = document.tilt === "INCLUDE" ? getTiltData() : undefined;

  const lamp = {
    lampCount: getNextValue(),
    lumensPerLamp: getNextValue(),
    multiplier: getNextValue(),
  };

  const verticalAngleCount = getNextCount("vertical angles");
  const horizontalAngleCount = getNextCount("horizontal angles");

  const photometricData = {
    goniometerType: getNextValue(),
    verticalAngles: [],
    horizontalAngles: [],
    candela: [],
  };

  const units = getNextValue();

  const dim = {
    width: getNextValue(),
    length: getNextValue(),
    height: getNextValue(),
  };

  const ballastFactor = getNextValue();
  const ballastLampPhotometricFactor = getNextValue();
  const inputWatts = getNextValue();

  // LM-63-2019 replaced the ballast-lamp photometric factor with a code for how
  // the file was generated, which must not be used to scale candela values
  const electricalData = /LM[\s_-]*63[\s_-]*(20)?19\b/i.test(
    document.version ?? "",
  )
    ? {
        ballastFactor,
        ballastLampPhotometricFactor: 1,
        fileGenerationType: ballastLampPhotometricFactor,
        inputWatts,
      }
    : { ballastFactor, ballastLampPhotometricFactor, inputWatts };

  const data: IesData = {
    version: document.version,
    headers: document.headers,
    labels: document.labels,
    tilt: document.tilt,
    ...(tiltData && { tiltData }),
    lamp,
    photometricData,
    units,
    dim,
    electricalData,
  };

  data.photometricData.verticalAngles = getNextValues(verticalAngleCount);
  data.photometricData.horizontalAngles = getNextValues(horizontalAngleCount);

  for (let i = 0; i < horizontalAngleCount; i++) {
    data.photometricData.candela.push(getNextValues(verticalAngleCount));
  }

  if (nextValueIndex !== document.values.length) {
    throw Error("iesna: parsing document found too many values");
  }

  validateAscending("vertical", data.photometricData.verticalAngles);
  validateAscending("horizontal", data.photometricData.horizontalAngles);

  return data;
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
 * Parses the given IES document into an IesData object. Throws an exception if
 * an error occurs.
 *
 * Type C photometric data is expanded to a full 360 degree horizontal sweep.
 * Type A and Type B photometric data is returned exactly as it is in the
 * document, and can't be sampled or rendered.
 */
export function parse(source: string): IesData {
  const iesDocument = readDocument(source);
  const iesData = parseIesData(iesDocument);

  const { goniometerType } = iesData.photometricData;
  if (goniometerType === 1) {
    if (iesData.photometricData.verticalAngles.length < 2) {
      throw Error("iesna: at least two vertical angles are required");
    }

    standardizeHorizontalAngles(iesData);
  } else if (goniometerType !== 2 && goniometerType !== 3) {
    throw Error(`iesna: unknown goniometer type ${goniometerType}`);
  }

  return iesData;
}
