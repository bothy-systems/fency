// For what the code has just made sure of and the compiler can't see: an index within a list it
// has measured, a find among what it put there. Said with these, it's checked when it runs, and
// thrown if it's ever wrong, where a `!` would have carried on with nothing.

/** A value that's there. */
export function sure<T>(value: T | null | undefined): T {
	if (value === null || value === undefined) throw new Error('Nothing where something was sure');
	return value;
}

/** The item at a place in a list: thrown if the list doesn't reach that far. */
export function at<T>(list: readonly T[], index: number): T {
	if (Number.isInteger(index) && index >= 0)
		for (const item of list.slice(index, index + 1)) return item;
	throw new RangeError(`Nothing at ${index} of ${list.length}`);
}
