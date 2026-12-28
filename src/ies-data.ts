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
   * How lamp output varies with the tilt angle of the luminaire. This isn't
   * applied when sampling and rendering.
   */
  tilt: IesTilt;

  lamp: {
    lampCount: number;

    /** Rated lumens per lamp, or -1 for absolute photometry. */
    lumensPerLamp: number;

    /** Candela multiplying factor. */
    multiplier: number;
  };

  /** Units of the luminous opening dimensions. */
  units: "feet" | "meters";

  /**
   * Luminous opening dimensions. Zero and negative values describe shapes that
   * aren't rectangular.
   */
  luminousOpening: {
    /** Distance across the opening along the 90-270 degree plane. */
    width: number;

    /** Distance across the opening along the 0-180 degree plane. */
    length: number;

    /** Height of the opening along the vertical axis. */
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
    /** Only Type C can be sampled and rendered. */
    photometricType: "A" | "B" | "C";

    /** Vertical angles in degrees, in ascending order. */
    verticalAngles: number[];

    /**
     * Horizontal angles in degrees, in ascending order. For Type C the first and
     * last angles determine the symmetry of the light, e.g. 0 to 90 means that it
     * is symmetric in each quadrant.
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
export type IesTilt =
  /** Lamp output doesn't vary with tilt angle. */
  | { type: "none" }
  /** Tilt data is in a separate file. */
  | { type: "file"; filename: string }
  /** Tilt data is included in the document. */
  | {
      type: "include";

      /**
       * (1) Lamp base is vertical, (2) lamp stays horizontal when tilted, (3)
       * lamp doesn't stay horizontal when tilted.
       */
      lampToLuminaireGeometry: number;

      /** Tilt angles in degrees, in ascending order. */
      angles: number[];

      /** Candela multiplying factor for each angle. */
      multipliers: number[];
    };

/**
 * Describes the headers in an IES document. Names are always uppercase. Each header
 * can be multi-valued and each value can optionally have associated 'MORE'
 * information as well. Headers that aren't in the document are undefined.
 */
export type IesHeaders = Record<
  string,
  { value: string; more: string[] }[] | undefined
>;
