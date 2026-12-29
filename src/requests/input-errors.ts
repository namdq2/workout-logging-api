import { BadRequestException } from '@nestjs/common';

const MAX_ERRORS = 100;

/** Collects every error of a request, so that one answer can list them all. */
export class InputErrors {
  readonly list: { field: string; message: string }[] = [];
  private hasMore = false;

  add(field: string, message: string): void {
    if (this.list.length < MAX_ERRORS) this.list.push({ field, message });
    else this.hasMore = true;
  }

  throwIfAny(): void {
    if (this.list.length === 0) return;
    throw new BadRequestException({ detail: this.summary(), errors: this.list });
  }

  private summary(): string {
    if (this.hasMore) {
      return `More than ${MAX_ERRORS} errors were found. The first ${MAX_ERRORS} are listed.`;
    }
    return this.list.length === 1 ? '1 error was found.' : `${this.list.length} errors were found.`;
  }
}
