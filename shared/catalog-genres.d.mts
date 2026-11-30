export function isMetadataIdentifier(value: string): boolean;
export function genreNeedsReview(input: string): boolean;
export function normalizeGenreLabels(input: string | string[], limit?: number, excluded?: string[]): string[];
export function catalogFacets(genres: string | string[], themes?: string | string[]): { genres: string[]; themes: string[] };
