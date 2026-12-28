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
