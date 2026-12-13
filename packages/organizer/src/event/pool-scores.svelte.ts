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
	const editing = new SvelteMap<string, string>();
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
		if (!editing.has(bout.key)) editing.set(bout.key, JSON.stringify(bout.result));
		typed(bout, form, true);
		drafts.save(bout, target(), 'bouts', [
			form.right.value === '' ? null : { hits: form.right.valueAsNumber },
			form.left.value === '' ? null : { hits: form.left.valueAsNumber }
		]);
	}
	function leave(bout: Bout, out: FocusEvent & { currentTarget: HTMLFormElement }) {
		const form = out.currentTarget;
		if (out.relatedTarget instanceof Node && form.contains(out.relatedTarget)) return;
		const source = editing.get(bout.key);
		if (!source) return;
		editing.delete(bout.key);
		if (source !== JSON.stringify(bout.result)) {
			restore(bout, form);
			problems[bout.key] = received();
			return;
		}
		typed(bout, form);
	}
	return { drafts, editing, level, problems, cancel, input, leave };
}
