import { IesUnsupportedError } from "./errors";
import type { IesData } from "./ies-data";

/**
 * A direction or position relative to a light at the origin.
 *
 * The axes are right-handed with +y up, so -y is straight down from the light (0
 * degrees vertical) and +y is straight up (180 degrees vertical). Horizontal angles
 * of 0, 90, 180, and 270 degrees are in the +x, -z, -x, and +z directions
 * respectively.
 */
export interface IesVector {
  x: number;
  y: number;
  z: number;
}

/**
 * Samples the light described by an IES document. All results include the candela
 * multiplier and ballast factors, and are found by bilinear interpolation. They
 * are zero outside of the range of vertical angles in the document.
 */
export interface IesSampler {
  /**
   * The largest candela value in any direction.
   */
  readonly peakCandela: number;

  /**
   * Returns the luminous intensity, in candela, at the given angles in degrees.
   * Any horizontal angle is allowed, e.g. -90 is the same as 270.
   */
  candela(angles: { vertical: number; horizontal: number }): number;

  /**
   * Returns the luminous intensity, in candela, in the given direction. The
   * direction doesn't need to be normalized.
   */
  candelaTowards(direction: IesVector): number;

  /**
   * Returns the illuminance at the given position on a surface that is facing the
   * light, i.e. candela divided by the distance squared. This is in lux when the
   * position is in meters, and in foot-candles when it is in feet.
   */
  illuminance(position: IesVector): number;

  /**
   * Returns the full beam angle in degrees, i.e. the smallest angle that contains
   * all directions where the luminous intensity is at least `threshold` times its
   * maximum. `threshold` defaults to 0.5, use 0.1 to get the field angle.
   *
   * This is measured in the vertical plane that contains the given horizontal angle
   * and its opposite, which defaults to the 0-180 degree plane. The maximum is also
   * from this plane. Returns zero if there is no light in the plane.
   *
   * If a light has several beams then the result covers all of them together, e.g. a
   * light that shines both up and down has a very large beam angle.
   */
  beamAngle(options?: { horizontal?: number; threshold?: number }): number;
}

// Candela values for a set of horizontal angles
interface Sweep {
  angles: number[];
  planes: number[][];
}

// Reflects a sweep about its final angle. The plane at that angle isn't repeated.
function reflect({ angles, planes }: Sweep): Sweep {
  const lastAngle = angles[angles.length - 1];

  return {
    angles: [
      ...angles,
      ...angles
        .slice(0, -1)
        .reverse()
        .map((angle) => 2 * lastAngle - angle),
    ],
    planes: [...planes, ...planes.slice(0, -1).reverse()],
  };
}

// Returns whether a sweep is only missing its closing 360 degree plane, e.g.
// 0/90/180/270. LM-63-2002 (section 5.18) requires this plane, but EULUMDAT (LDT)
// omits it and some converted files appear to carry over those planes directly.
//
// If the gap to 360 degrees is larger than the preceding step then other planes
// are missing too, and the sweep can't be closed without making up data. At least
// three planes are needed to describe a full sweep.
function isMissingClosingPlane(angles: number[]): boolean {
  const lastAngle = angles[angles.length - 1];
  const lastStep = lastAngle - angles[angles.length - 2];

  // Allow for angles that were rounded when written, e.g. 360/11 degree steps
  const tolerance = 0.1;

  return (
    angles.length >= 3 &&
    angles[0] === 0 &&
    lastAngle < 360 &&
    360 - lastAngle <= lastStep + tolerance
  );
}

// Expands a Type C sweep to cover a full 360 degrees using the symmetry that is
// implied by its first and last angles. The result starts at the same angle as
// the original sweep, which isn't always zero.
function expandSweep(sweep: Sweep): Sweep {
  const { angles, planes } = sweep;
  const firstAngle = angles[0];
  const lastAngle = angles[angles.length - 1];

  if (firstAngle === 0) {
    switch (lastAngle) {
      // The same in all horizontal directions
      case 0:
        return { angles: [0, 360], planes: [planes[0], planes[0]] };

      // Symmetric in each quadrant
      case 90:
        return reflect(reflect(sweep));

      // Symmetric about the 0-180 degree plane
      case 180:
        return reflect(sweep);

      // No symmetry
      case 360:
        return sweep;
    }
  }

  // Symmetric about the 90-270 degree plane. LM-63-1995 allowed this layout.
  // LM-63-2002 removed it, but files that declare LM-63-1995 still use it.
  if (firstAngle === 90 && lastAngle === 270) {
    return reflect(sweep);
  }

  if (isMissingClosingPlane(angles)) {
    return { angles: [...angles, 360], planes: [...planes, planes[0]] };
  }

  throw new IesUnsupportedError(
    `unsupported horizontal angles from ${firstAngle} to ${lastAngle}, ` +
      "expected 0 to 0/90/180/360, 90 to 270, or a full sweep from 0 " +
      "missing only the 360 degree plane",
  );
}

// Returns the index of the interval between two angles that contains the given
// angle, which must be in range. The final angle is part of the last interval.
function findInterval(angles: number[], angle: number): number {
  let low = 0;
  let high = angles.length - 2;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (angles[middle] <= angle) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
}

function linearInterpolate(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function radiansToDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/**
 * Creates a sampler for the light described by the given IES data. Later changes
 * to the IES data don't affect the sampler.
 *
 * Throws an `IesUnsupportedError` if the photometric data can't be sampled, which
 * is the case if it isn't Type C or if its angles don't describe a complete light.
 */
export function createSampler(iesData: IesData): IesSampler {
  const { photometricType, horizontalAngles, candela } =
    iesData.photometricData;
  const verticalAngles = [...iesData.photometricData.verticalAngles];

  if (photometricType !== "C") {
    throw new IesUnsupportedError(
      `Type ${photometricType} photometric data can't be sampled, only Type C`,
    );
  }

  const firstVerticalAngle = verticalAngles[0];
  const lastVerticalAngle = verticalAngles[verticalAngles.length - 1];

  if (
    verticalAngles.length < 2 ||
    firstVerticalAngle < 0 ||
    lastVerticalAngle > 180
  ) {
    throw new IesUnsupportedError(
      `unsupported vertical angles from ${firstVerticalAngle} to ${lastVerticalAngle}, ` +
        "expected at least two that are between 0 and 180",
    );
  }

  // This is never the case for data that comes from parse()
  if (
    candela.length !== horizontalAngles.length ||
    candela.some((plane) => plane.length !== verticalAngles.length)
  ) {
    throw new IesUnsupportedError(
      "the number of candela values doesn't match the number of angles",
    );
  }

  const scale =
    iesData.lamp.multiplier *
    iesData.electricalData.ballastFactor *
    iesData.electricalData.ballastLampPhotometricFactor;

  const { angles, planes } = expandSweep({
    angles: [...horizontalAngles],
    planes: candela.map((plane) => plane.map((value) => value * scale)),
  });

  let peakCandela = 0;
  for (const plane of planes) {
    for (const value of plane) {
      peakCandela = Math.max(peakCandela, value);
    }
  }

  function sampleCandela(vertical: number, horizontal: number): number {
    // This is also the case if either angle is NaN
    if (
      !(vertical >= firstVerticalAngle && vertical <= lastVerticalAngle) ||
      !Number.isFinite(horizontal)
    ) {
      return 0;
    }

    // Wrap the horizontal angle into the range covered by the sweep
    const angle = angles[0] + ((((horizontal - angles[0]) % 360) + 360) % 360);

    const h = findInterval(angles, angle);
    const v = findInterval(verticalAngles, vertical);

    const horizontalFraction =
      (angle - angles[h]) / (angles[h + 1] - angles[h]);
    const verticalFraction =
      (vertical - verticalAngles[v]) /
      (verticalAngles[v + 1] - verticalAngles[v]);

    return linearInterpolate(
      linearInterpolate(planes[h][v], planes[h + 1][v], horizontalFraction),
      linearInterpolate(
        planes[h][v + 1],
        planes[h + 1][v + 1],
        horizontalFraction,
      ),
      verticalFraction,
    );
  }

  function candelaTowards({ x, y, z }: IesVector): number {
    return sampleCandela(
      radiansToDegrees(Math.acos(-y / Math.sqrt(x * x + y * y + z * z))),
      radiansToDegrees(Math.atan2(-z, x)),
    );
  }

  function beamAngle({
    horizontal = 0,
    threshold = 0.5,
  }: { horizontal?: number; threshold?: number } = {}): number {
    if (!(threshold > 0 && threshold <= 1)) {
      throw RangeError(
        "iesna: threshold must be greater than zero and at most one",
      );
    }

    // The two halves of the plane
    const halves = [horizontal, horizontal + 180].map((angle) =>
      verticalAngles.map((vertical) => sampleCandela(vertical, angle)),
    );

    const maximum = Math.max(...halves.map((half) => Math.max(...half)));
    if (maximum <= 0) {
      return 0;
    }

    // Find the parts of the plane that are in the beam, as angles around a circle
    // that goes up through the first half and back down through the second half
    const target = maximum * threshold;
    const arcs: [number, number][] = [];

    halves.forEach((half, halfIndex) => {
      for (let i = 0; i < half.length - 1; i++) {
        const [a, b] = [half[i], half[i + 1]];
        if (a < target && b < target) {
          continue;
        }

        // The angle where the intensity crosses the target, if it does
        const crossing = linearInterpolate(
          verticalAngles[i],
          verticalAngles[i + 1],
          (target - a) / (b - a),
        );

        const start = a >= target ? verticalAngles[i] : crossing;
        const end = b >= target ? verticalAngles[i + 1] : crossing;

        arcs.push(halfIndex === 0 ? [start, end] : [360 - end, 360 - start]);
      }
    });

    arcs.sort((a, b) => a[0] - b[0]);

    // The beam is everything except for the largest gap between the arcs. The first
    // gap is the one that goes through zero degrees.
    let end = Math.max(...arcs.map((arc) => arc[1]));
    let largestGap = arcs[0][0] + 360 - end;

    end = arcs[0][1];
    for (const arc of arcs) {
      largestGap = Math.max(largestGap, arc[0] - end);
      end = Math.max(end, arc[1]);
    }

    return 360 - largestGap;
  }

  return {
    peakCandela,

    candela: ({ vertical, horizontal }) => sampleCandela(vertical, horizontal),

    candelaTowards,

    illuminance: (position) => {
      const { x, y, z } = position;
      const distanceSquared = x * x + y * y + z * z;

      // There is no meaningful value at the position of the light itself
      return distanceSquared === 0
        ? 0
        : candelaTowards(position) / distanceSquared;
    },

    beamAngle,
  };
}
