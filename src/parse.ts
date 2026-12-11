import type { IesData, IesHeaders } from "./ies-data";

function removeLeadingBlankLines(lines: string[]): void {
  while (lines.length > 0 && lines[0].trim() === "") {
    lines.shift();
  }
}

function readDocumentVersion(lines: string[]): string {
  const version = lines.shift()?.trim();

  if (version === undefined) {
    throw Error("iesna: failed reading document version");
  }

  return version;
}

function readDocumentHeaders(lines: string[]): IesHeaders {
  const headers: IesHeaders = {};

  let more: string[] | undefined = undefined;

  while (lines.length > 0) {
    const result = /^\[(.*)\](.*)$/g.exec(lines[0]);
    if (result === null) {
      break;
    }

    lines.shift();

    const header = result[1].trim();
    const value = result[2].trim();

    // The 'MORE' header adds information to the previous value
    if (header === "MORE") {
      if (more === undefined) {
        throw Error("iesna: MORE header appeared without a previous value");
      }

      more.push(value);

      continue;
    }

    more = [];

    if (!(header in headers)) {
      headers[header] = [{ value, more }];
    } else {
      headers[header].push({ value, more });
    }
  }

  return headers;
}

function readDocumentTilt(lines: string[]): string {
  const result = /TILT\s*=\s*(.*)/.exec(lines[0]);

  if (result === null) {
    throw Error("iesna: missing TILT value");
  }

  lines.shift();

  return result[1].trim();
}

function readDocumentCandelaValues(lines: string[]): number[] {
  const buffer = [];

  while (true) {
    const line = lines.shift();
    if (line === undefined) {
      break;
    }

    const elements = line
      .replace(/(\t|,)/g, " ")
      .split(" ")
      .map((n) => n.trim())
      .filter((n) => n.length > 0);

    for (const element of elements) {
      const value = Number(element);
      if (isNaN(value)) {
        throw Error(`iesna: non-numeric candela value "${element}"`);
      }

      buffer.push(value);
    }
  }

  return buffer;
}

interface IesDocument {
  version: string;
  headers: IesHeaders;
  tilt: string;
  values: number[];
}

function readDocument(source: string): IesDocument {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  removeLeadingBlankLines(lines);

  const version = readDocumentVersion(lines);
  const headers = readDocumentHeaders(lines);
  const tilt = readDocumentTilt(lines);
  const values = readDocumentCandelaValues(lines);

  return { version, headers, tilt, values };
}

function parseIesData(document: IesDocument): IesData {
  function getNextValue(): number {
    const value = document.values.shift();

    if (value === undefined) {
      throw Error("iesna: parsing document found too few values");
    }

    return value;
  }

  const lamp = {
    lampCount: getNextValue(),
    lumensPerLamp: getNextValue(),
    multiplier: getNextValue(),
  };

  const verticalAngleCount = getNextValue();
  const horizontalAngleCount = getNextValue();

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

  const electricalData = {
    ballastFactor: getNextValue(),
    ballastLampPhotometricFactor: getNextValue(),
    inputWatts: getNextValue(),
  };

  const data: IesData = {
    version: document.version,
    headers: document.headers,
    tilt: document.tilt,
    lamp,
    photometricData,
    units,
    dim,
    electricalData,
  };

  // Unpack vertical angles
  for (let i = 0; i < verticalAngleCount; i++) {
    data.photometricData.verticalAngles.push(getNextValue());
  }

  // Unpack horizontal angles
  for (let i = 0; i < horizontalAngleCount; i++) {
    data.photometricData.horizontalAngles.push(getNextValue());
  }

  // Unpack candela values
  for (let i = 0; i < horizontalAngleCount; i++) {
    data.photometricData.candela.push([]);
    for (let j = 0; j < verticalAngleCount; j++) {
      data.photometricData.candela[i].push(getNextValue());
    }
  }

  return data;
}

// Standardizes IES data that has no horizontal sweep by repeating samples.
function standardizeHorizontalAngles0(data: IesData): void {
  data.photometricData.horizontalAngles = [
    0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180, 202.5, 225, 247.5, 270,
    292.5, 315, 337.5, 360,
  ];

  if (data.photometricData.candela.length === 0) {
    throw Error("iesna: incomplete candela data");
  }

  const array = data.photometricData.candela[0];

  for (let i = 1; i < data.photometricData.horizontalAngles.length; i++) {
    data.photometricData.candela.push(array);
  }
}

// Standardizes IES data that has a 90 degree horizontal sweep by repeating
// samples.
function standardizeHorizontalAngles90(data: IesData): void {
  data.photometricData.horizontalAngles = [
    ...data.photometricData.horizontalAngles,
    ...data.photometricData.horizontalAngles.map((angle) => angle + 90),
    ...data.photometricData.horizontalAngles.map((angle) => angle + 180),
    ...data.photometricData.horizontalAngles.map((angle) => angle + 270),
  ];

  data.photometricData.candela = [
    ...data.photometricData.candela,
    ...[...data.photometricData.candela].reverse(),
    ...data.photometricData.candela,
    ...[...data.photometricData.candela].reverse(),
  ];
}

// Standardizes IES data that has a 180 degree horizontal sweep by repeating
// samples.
function standardizeHorizontalAngles180(data: IesData): void {
  data.photometricData.horizontalAngles = [
    ...data.photometricData.horizontalAngles,
    ...data.photometricData.horizontalAngles.map((angle) => angle + 180),
  ];

  data.photometricData.candela.push(
    ...[...data.photometricData.candela].reverse(),
  );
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

// Some IES documents contain incomplete horizontal angles. This includes
// documents that only sweep 90 degrees horizontal and others that only contain
// a single horizontal sweep. This function standardizes the passed IES document
// to include a complete 360 degree horizontal sweep.
function standardizeHorizontalAngles(data: IesData): void {
  const { goniometerType, horizontalAngles } = data.photometricData;
  const firstHorizontalAngle = horizontalAngles[0];
  const lastHorizontalAngle = horizontalAngles[horizontalAngles.length - 1];

  if (lastHorizontalAngle === 0) {
    standardizeHorizontalAngles0(data);
  } else if (lastHorizontalAngle === 90) {
    standardizeHorizontalAngles90(data);
  } else if (lastHorizontalAngle === 180) {
    standardizeHorizontalAngles180(data);
  } else if (lastHorizontalAngle === 270 && goniometerType === 1) {
    if (firstHorizontalAngle !== 90) {
      throw Error(
        `iesna: final horizontal angle is 270, expected first horizontal angle to be 90 but got ${firstHorizontalAngle}`,
      );
    }

    standardizeHorizontalAngles270(data);
  } else if (lastHorizontalAngle !== 360) {
    const expectedAngles =
      goniometerType === 1 ? "0/90/180/270/360" : "0/90/180/360";
    throw Error(
      `iesna: final horizontal angle is ${lastHorizontalAngle}, expected ${expectedAngles}`,
    );
  }
}

/**
 * Parses the given IES document into an IesData object. Throws an exception if
 * an error occurs.
 */
export function parse(source: string): IesData {
  const iesDocument = readDocument(source);
  const iesData = parseIesData(iesDocument);

  standardizeHorizontalAngles(iesData);

  return iesData;
}
