import { usePoolDrafts } from './pool-drafts.ts';
import { SvelteMap } from 'svelte/reactivity';
import { checkScore } from '@fency/rules';
import type { pools } from '@fency/rules/competition';

type Pool = NonNullable<ReturnType<typeof pools>>['pools'][number];
type Bout = Pool['bouts'][number];

function restore(bout: Pool['bouts'][number], form: HTMLFormElement) {
	form.right.value = String(bout.result?.hits[0] ?? '');
	form.left.value = String(bout.result?.hits[1] ?? '');
}

export function poolScores(
	target: () => number,
	onscore: (bout: Bout, hits: [number, number] | null, winner?: 'right' | 'left') => void,
	received: () => string
) {
	const drafts = usePoolDrafts();
	const level = $state<Record<string, [number, number]>>({});
	const problems = $state<Record<string, string>>({});

	// A correction can change both halves. Don't review an intermediate score as
	// the operator moves between boxes, or overwrite a result received mid-edit.
	// The resume cache only holds half scores. Keep both live inputs here so a
	// sync between the second keystroke and blur cannot erase the first one.
	const editing = new SvelteMap<string, { source: string; right: string; left: string }>();
	function typed(bout: Bout, form: HTMLFormElement, preview = false) {
		const [right, left] = [form.right.value, form.left.value];
		delete level[bout.key];
		delete problems[bout.key];

		if (right === '' || left === '') {
			// Clearing both halves deletes a result. A partial correction cannot replace it.
			if (preview) return;
			if (bout.result) restore(bout, form);
			return bout.result && !right && !left && onscore(bout, null);
		}
		const hits: [number, number] = [Number(right), Number(left)];
		const problem = checkScore([hits[1], hits[0]], hits[0] >= hits[1] ? 'right' : 'left', target());
		if (problem) problems[bout.key] = problem;
		else {
			if (preview) return;
			if (hits[0] === hits[1]) level[bout.key] = hits;
			else {
				if (bout.result) restore(bout, form);
				onscore(bout, hits, hits[0] > hits[1] ? 'right' : 'left');
			}
		}
	}

	function cancel(bout: Bout, form: HTMLFormElement) {
		drafts.clear(bout.key);
		editing.delete(bout.key);
		delete level[bout.key];
		delete problems[bout.key];
		restore(bout, form);
	}
	function input(bout: Bout, form: HTMLFormElement) {
		editing.set(bout.key, {
			source: editing.get(bout.key)?.source ?? JSON.stringify(bout.result),
			right: form.right.value,
			left: form.left.value
		});
		typed(bout, form, true);
		drafts.save(bout, target(), 'bouts', [
			form.right.value === '' ? null : { hits: form.right.valueAsNumber },
			form.left.value === '' ? null : { hits: form.left.valueAsNumber }
		]);
	}
	function leave(bout: Bout, out: FocusEvent & { currentTarget: HTMLFormElement }) {
		const form = out.currentTarget;
		if (out.relatedTarget instanceof Node && form.contains(out.relatedTarget)) return;
		const edit = editing.get(bout.key);
		if (!edit) return;
		if (edit.source !== JSON.stringify(bout.result)) {
			editing.delete(bout.key);
			restore(bout, form);
			problems[bout.key] = received();
			return;
		}
		typed(bout, form);
		if (!problems[bout.key] && !level[bout.key]) editing.delete(bout.key);
	}
	return { drafts, editing, level, problems, cancel, input, leave };
}
