export const slowRoots = new Map<string, boolean>();

export const watchCache = new Map<string, { list: Promise<Array<{ fp: string; real: string }>>; at: number; retryMs: number | null }>();
