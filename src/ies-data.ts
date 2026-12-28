/**
 * Describes IES data that has been loaded from an IES document.
 */
export interface IesData {
  // IES version string. This is undefined if the document doesn't start with a
  // recognized version, which is always the case for LM-63-1986.
  version: string | undefined;

  headers: IesHeaders; // IES headers

  labels: string[]; // Lines before the TILT line that aren't valid headers

  // Either 'NONE', 'INCLUDE', or the name of a separate TILT file. Sampling and
  // rendering don't apply tilt multipliers.
  tilt: string;

  tiltData?: IesTiltData; // Only present when tilt is 'INCLUDE'

  lamp: {
    lampCount: number;
    lumensPerLamp: number;
    multiplier: number; // Candela multiplying factor
  };

  units: number; // (1) Feet | (2) Meters

  // Luminous cavity dimensions
  dim: {
    width: number; // Opening width
    length: number; // Opening length
    height: number; // Cavity height
  };

  electricalData: {
    ballastFactor: number;
    ballastLampPhotometricFactor: number; // Always 1 for LM-63-2019
    fileGenerationType?: number; // Only present for LM-63-2019
    inputWatts: number;
  };

  photometricData: {
    goniometerType: number; // (3) TypeA | (2) TypeB | (1) TypeC
    verticalAngles: number[];
    horizontalAngles: number[];
    candela: number[][]; // Candela values
  };
}

/**
 * Describes how lamp output varies with the tilt angle of the luminaire.
 */
export interface IesTiltData {
  // (1) Lamp base vertical | (2) Lamp stays horizontal when tilted |
  // (3) Lamp doesn't stay horizontal when tilted
  lampToLuminaireGeometry: number;
  angles: number[];
  multipliers: number[]; // Candela multiplying factor for each angle
}

/**
 * Describes the headers in an IES document. Each header can be multi-valued and
 * each value can optionally have associated 'MORE' information as well.
 */
export type IesHeaders = Record<string, { value: string; more: string[] }[]>;
