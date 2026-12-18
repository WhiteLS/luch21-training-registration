export type BitrixApiErrorKind = 'network' | 'timeout' | 'aborted' | 'invalid' | 'api' | 'http';

export class BitrixApiError extends Error {
  readonly kind: BitrixApiErrorKind;
  readonly method: string;
  readonly code: number | undefined;

  constructor(kind: BitrixApiErrorKind, method: string, message: string, code?: number) {
    super(message);
    this.name = 'BitrixApiError';
    this.kind = kind;
    this.method = method;
    this.code = code;
  }
}
