import { LoxtepError } from './base.js';

/**
 * Several thesaurus terms match one alias at equal precedence.
 * `details.match_count` and `details.candidates` name every match.
 */
export class AmbiguousCanonicalKeyError extends LoxtepError {
  constructor(message: string, details: Record<string, unknown>) {
    super(message, { code: 'AMBIGUOUS_CANONICAL_KEY', details });
    this.name = 'AmbiguousCanonicalKeyError';
    Object.setPrototypeOf(this, AmbiguousCanonicalKeyError.prototype);
  }
}
