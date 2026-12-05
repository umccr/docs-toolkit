/** A problem to report to the person running the command, with no stack trace: a message and its details. */
export class DocsError extends Error {
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[] = []) {
    super(message);
    this.name = 'DocsError';
    this.details = details;
  }

  /** The message and each detail on a line of its own, as the command prints them. */
  report(): string {
    return [this.message, ...this.details.map((detail) => `  - ${detail}`)].join('\n');
  }
}
