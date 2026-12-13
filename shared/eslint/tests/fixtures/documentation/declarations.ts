/** Adds two numbers. */
export function documentedFunction(a: number, b: number): number {
    return a + b;
}

export function undocumentedFunction(): void {}

/** The largest size accepted. */
export const DOCUMENTED_CONSTANT = 1;

export const UNDOCUMENTED_CONSTANT = 1;

/** What a caller passes in. */
export interface PartlyDocumentedOptions {
    /** How often to try. */
    attempts: number;
    timeout: number;
}

/** What a caller gets back. */
export type PartlyDocumentedResult = {
    value: string;
};

/** Counts calls. */
export class PartlyDocumentedCounter {
    private count = 0;

    constructor(start: number) {
        this.count = start;
    }

    /** Counts one more call. */
    increment(): void {
        this.count++;
    }

    reset(): void {
        this.count = 0;
    }
}

/** How loud to be. */
export enum Volume {
    Quiet,
    Loud,
}

export function internalHelper(): void {}
