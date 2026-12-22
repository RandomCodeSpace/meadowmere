// Small helpers for words that are put together from names.

/** A name with "a" or "an" before it: "a Village", "an Electric City". By its first letter, which is right for every name in defs.ts. */
export const withA = (name: string): string => `${/^[aeio]/i.test(name) ? 'an' : 'a'} ${name}`;
