/** Splits large single-elimination brackets (T32/T64/T128) into 8-bout printable quadrants + Final 8. */
export type PrintRound<Bout> = {
	name: string;
	bouts: readonly Bout[];
};

export type PrintSection<Bout> = {
	key: string;
	label?: string;
	lanes: number;
	columns: { roundIndex: number; name: string; bouts: readonly Bout[] }[];
};

/** Partitions bracket round indices into primary navigation rounds and collapsible deep placement groups. */
export function partitionBracketNav(
	roundCount: number,
	annotations: readonly { group?: string }[]
): { primaryIndices: number[]; placementGroups: { key: string; indices: number[] }[] } {
	const isDeep = (index: number) => {
		const group = annotations[index]?.group ?? 'main';
		return group.startsWith('placement-') && group !== 'placement-3-4';
	};
	const primaryIndices: number[] = [];
	const placementGroups: { key: string; indices: number[] }[] = [];
	for (let index = 0; index < roundCount; index++) {
		if (!isDeep(index)) {
			primaryIndices.push(index);
			continue;
		}
		const key = annotations[index]?.group ?? 'placement';
		const last = placementGroups.at(-1);
		if (last && last.key === key) last.indices.push(index);
		else placementGroups.push({ key, indices: [index] });
	}
	return { primaryIndices, placementGroups };
}

/** Builds printable quadrant sections for large single-elimination brackets (T32+). */
export function buildBracketPrintPages<Bout>(
	rounds: readonly PrintRound<Bout>[],
	trees: readonly { indices: readonly number[] }[],
	say: (name: string) => string
): PrintSection<Bout>[] | null {
	const roundAt = (idx: number | undefined) => (idx === undefined ? undefined : rounds[idx]);
	const needsSplit = trees.some((tree) => {
		const first = roundAt(tree.indices[0]);
		return (first?.bouts.length ?? 0) > 8 && tree.indices.length > 3;
	});
	if (!needsSplit) return null;
	const pages: PrintSection<Bout>[] = [];
	for (const [treeIdx, tree] of trees.entries()) {
		const firstCount = roundAt(tree.indices[0])?.bouts.length ?? 0;
		const qfPos = tree.indices.findIndex((idx) => (roundAt(idx)?.bouts.length ?? 0) === 4);
		if (firstCount > 8 && qfPos > 0) {
			const early = tree.indices.slice(0, qfPos);
			const finals = tree.indices.slice(qfPos);
			const quadrants = Math.max(1, Math.round(firstCount / 8));
			const firstName = say(roundAt(early[0])?.name ?? '');
			const lastName = say(roundAt(early.at(-1))?.name ?? '');
			for (let q = 0; q < quadrants; q++) {
				pages.push({
					key: `t${treeIdx}-q${q}`,
					label: `${firstName} – ${lastName} · ${q + 1}/${quadrants}`,
					lanes: Math.max(1, Math.round(firstCount / quadrants)),
					columns: early.flatMap((roundIndex) => {
						const round = roundAt(roundIndex);
						if (!round) return [];
						const perQ = Math.max(1, Math.round(round.bouts.length / quadrants));
						return [
							{
								roundIndex,
								name: round.name,
								bouts: round.bouts.slice(q * perQ, (q + 1) * perQ)
							}
						];
					})
				});
			}
			if (finals.length) {
				const fFirst = say(roundAt(finals[0])?.name ?? '');
				const fLast = say(roundAt(finals.at(-1))?.name ?? '');
				pages.push({
					key: `t${treeIdx}-finals`,
					label: fFirst === fLast ? fFirst : `${fFirst} – ${fLast}`,
					lanes: Math.max(1, roundAt(finals[0])?.bouts.length ?? 1),
					columns: finals.flatMap((roundIndex) => {
						const round = roundAt(roundIndex);
						return round ? [{ roundIndex, name: round.name, bouts: round.bouts }] : [];
					})
				});
			}
		} else {
			pages.push({
				key: `t${treeIdx}`,
				lanes: Math.max(1, firstCount),
				columns: tree.indices.flatMap((roundIndex) => {
					const round = roundAt(roundIndex);
					return round ? [{ roundIndex, name: round.name, bouts: round.bouts }] : [];
				})
			});
		}
	}
	return pages;
}
