export class InvalidResponseError extends Error {
  readonly context: string;

  constructor(context: string, message: string) {
    super(message);
    this.name = 'InvalidResponseError';
    this.context = context;
  }
}
