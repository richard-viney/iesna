/**
 * Thrown by `parse()` when an IES document isn't valid.
 */
export class IesParseError extends Error {
  /**
   * The 1-based line number in the document that the error occurred on.
   */
  readonly line: number;

  constructor(message: string, line: number) {
    super(`iesna: ${message} (line ${line})`);

    this.name = "IesParseError";
    this.line = line;
  }
}

/**
 * Thrown when an IES document is valid but its photometric data can't be sampled.
 */
export class IesUnsupportedError extends Error {
  constructor(message: string) {
    super(`iesna: ${message}`);

    this.name = "IesUnsupportedError";
  }
}
