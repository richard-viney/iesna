/**
 * Describes IES data that has been loaded from an IES document.
 */
export interface IesData {
  /**
   * IES version string. This is undefined if the document doesn't start with a
   * recognized version, which is always the case for LM-63-1986.
   */
  version: string | undefined;

  /** IES headers. */
  headers: IesHeaders;

  /** Lines before the TILT line that aren't valid headers. */
  labels: string[];

  /**
   * Either 'NONE', 'INCLUDE', or the name of a separate TILT file. Sampling and
   * rendering don't apply tilt multipliers.
   */
  tilt: string;

  /** Only present when `tilt` is 'INCLUDE'. */
  tiltData?: IesTiltData;

  lamp: {
    lampCount: number;

    /** Rated lumens per lamp, or -1 for absolute photometry. */
    lumensPerLamp: number;

    /** Candela multiplying factor. */
    multiplier: number;
  };

  /** Units of the luminous opening dimensions: (1) Feet, (2) Meters. */
  units: number;

  /**
   * Luminous opening dimensions. Zero and negative values describe shapes that
   * aren't rectangular.
   */
  dim: {
    /** Opening width. */
    width: number;

    /** Opening length. */
    length: number;

    /** Cavity height. */
    height: number;
  };

  electricalData: {
    ballastFactor: number;

    /** Always 1 for LM-63-2019. */
    ballastLampPhotometricFactor: number;

    /** Code for how the file was generated. Only present for LM-63-2019. */
    fileGenerationType?: number;

    inputWatts: number;
  };

  photometricData: {
    /** (1) Type C, (2) Type B, (3) Type A. Only Type C can be sampled. */
    goniometerType: number;

    /** Vertical angles in degrees, in ascending order. */
    verticalAngles: number[];

    /**
     * Horizontal angles in degrees, in ascending order. These always go from 0 to
     * 360 for Type C.
     */
    horizontalAngles: number[];

    /**
     * Candela values, indexed by horizontal angle and then by vertical angle. The
     * multiplier and ballast factors haven't been applied.
     */
    candela: number[][];
  };
}

/**
 * Describes how lamp output varies with the tilt angle of the luminaire.
 */
export interface IesTiltData {
  /**
   * (1) Lamp base is vertical, (2) lamp stays horizontal when tilted, (3) lamp
   * doesn't stay horizontal when tilted.
   */
  lampToLuminaireGeometry: number;

  /** Tilt angles in degrees. */
  angles: number[];

  /** Candela multiplying factor for each angle. */
  multipliers: number[];
}

/**
 * Describes the headers in an IES document. Each header can be multi-valued and
 * each value can optionally have associated 'MORE' information as well. Headers
 * that aren't in the document are undefined.
 */
export type IesHeaders = Record<
  string,
  { value: string; more: string[] }[] | undefined
>;
