import type { DrawnTableau } from '@fency/rules/competition';
import { get, put, type DispatchConfig, type State } from '@fency/rules/kept';
import { freePistes, readPistes, writePistes } from '@fency/rules/pistes';
import {
	assignPods,
	autopilotStep,
	defaultPodOption,
	fillPodReferees,
	podOptions,
	type PodAssignment
} from '@fency/rules/pods';
import type { useI18n } from '../i18n/index.ts';
import { deStopChoices } from './bouts.ts';
import type { EventRef } from './DeSchedule.svelte';

export type DePistesControllerOptions = {
	log: () => State;
	event: () => string;
	table: () => DrawnTableau;
	venuePistes: () => string[];
	workingRefs: () => EventRef[];
	t: ReturnType<typeof useI18n>['t'];
	onclose: () => void;
	onwrites: (writes: [string, unknown][], silent?: boolean) => unknown;
	now?: () => number;
};

/**
 * Controller for DE section-to-piste/referee bulk assignment and live work-stealing autopilot (`DePistes.svelte`).
 */
export function createDePistesController(options: DePistesControllerOptions) {
	const now = options.now ?? Date.now;

	const podOpts = $derived(podOptions(options.table()));
	const freeNow = $derived(freePistes(options.log(), options.venuePistes()));
	const initialPool = $derived(freeNow.length ? freeNow : options.venuePistes());
	const saved = $derived<DispatchConfig | undefined>(
		get(options.log(), 'dispatch', options.event(), options.table().id)
	);

	let chosenThrough = $state<number | null>(null);
	const selectedOption = $derived.by(() => {
		if (!podOpts.length) return null;
		if (chosenThrough !== null) {
			const match = podOpts.find((one) => one.through === chosenThrough);
			if (match) return match;
		}
		if (saved?.through) {
			const match = podOpts.find((one) => one.through === saved.through);
			if (match) return match;
		}
		return defaultPodOption(podOpts, initialPool.length);
	});

	let pistesDraft = $state<string | null>(null);
	const pistesText = $derived(
		pistesDraft !== null
			? pistesDraft
			: writePistes(saved?.pistes.length ? saved.pistes : initialPool)
	);
	const parsedPistes = $derived(readPistes(pistesText));

	let refsDraft = $state<string[] | null>(null);
	const selectedRefIds = $derived.by(() => {
		const workingRefs = options.workingRefs();
		const valid = new Set(workingRefs.map((r) => r.id));
		if (refsDraft !== null) return refsDraft.filter((id) => valid.has(id));
		if (saved?.referees !== undefined) return saved.referees.filter((id) => valid.has(id));
		return workingRefs.map((r) => r.id);
	});
	const selectedRefSet = $derived(new Set(selectedRefIds));
	const selectedRefs = $derived(options.workingRefs().filter((r) => selectedRefSet.has(r.id)));
	const activeRefCount = $derived.by(() => {
		const workingRefs = options.workingRefs();
		if (!saved?.active) return 0;
		if (saved.referees !== undefined) {
			const valid = new Set(workingRefs.map((r) => r.id));
			return saved.referees.filter((id) => valid.has(id)).length;
		}
		return workingRefs.length;
	});

	function toggleRef(id: string) {
		const next = new Set(selectedRefIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		refsDraft = options
			.workingRefs()
			.filter((r) => next.has(r.id))
			.map((r) => r.id);
	}

	let podOverrides = $state<Record<string, { piste?: string; official?: string }>>({});
	const podRows = $derived.by(() => {
		const opt = selectedOption;
		if (!opt) return [];
		return opt.pods.map((pod, index) => {
			const key = `${opt.through}:${pod.index}`;
			const over = podOverrides[key];
			const existingPiste = pod.bouts.find((b) => b.where.piste.trim())?.where.piste ?? '';
			const defaultPiste =
				parsedPistes.length > 0 ? (parsedPistes[index % parsedPistes.length] ?? '') : existingPiste;
			const piste = over?.piste !== undefined ? over.piste : existingPiste || defaultPiste;
			const existingRef = pod.bouts.find((b) => b.where.official)?.where.official ?? '';
			const official = over?.official !== undefined ? over.official : existingRef;
			return { key, pod, piste, official };
		});
	});

	let stopDraft = $state<number | null>(null);
	const stopThrough = $derived(stopDraft ?? saved?.through ?? selectedOption?.through ?? 2);
	let restDraft = $state<number | null>(null);
	const restMinutes = $derived(
		Math.max(options.table().minimumRest ?? 0, restDraft ?? saved?.restMinutes ?? 10)
	);
	let autoRefDraft = $state<boolean | null>(null);
	const autoRef = $derived(autoRefDraft ?? saved?.autoRef !== false);
	let stickyDraft = $state<boolean | null>(null);
	const stickyRef = $derived(stickyDraft ?? saved?.stickyRef !== false);

	let nowMs = $state(now());
	let ignoreRest = $state<Set<string>>(new Set());

	const liveResult = $derived.by(() => {
		if (!saved?.active) return { writes: [], resting: [], conflicts: [] };
		return autopilotStep({
			state: options.log(),
			event: options.event(),
			table: options.table(),
			venuePistes: options.venuePistes(),
			config: saved,
			workingRefs: options.workingRefs(),
			nowMs,
			ignoreRestKeys: ignoreRest
		});
	});

	$effect(() => {
		if (!saved?.active) return;
		const writes = liveResult.writes;
		if (!writes.length) return;
		const eventId = options.event();
		const timer = setTimeout(() => {
			const batch = writes.map((w) => put('where', eventId, w.place, w.where));
			void options.onwrites(batch, true);
		}, 350);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (!saved?.active || !liveResult.resting.length) return;
		const timer = setInterval(() => {
			nowMs = now();
		}, 15_000);
		return () => clearInterval(timer);
	});

	function setPodOverride(key: string, patch: { piste?: string; official?: string }) {
		podOverrides = {
			...podOverrides,
			[key]: { ...podOverrides[key], ...patch }
		};
	}

	function selectDepth(through: number) {
		chosenThrough = through;
		stopDraft = through;
	}

	function fillPodsFromPistes() {
		const opt = selectedOption;
		if (!opt || !parsedPistes.length) return;
		const next = { ...podOverrides };
		opt.pods.forEach((pod, index) => {
			const key = `${opt.through}:${pod.index}`;
			next[key] = { ...next[key], piste: parsedPistes[index % parsedPistes.length] ?? '' };
		});
		podOverrides = next;
	}

	function fillRefsFromPool() {
		const opt = selectedOption;
		if (!opt || !selectedRefs.length) return;
		const picked = fillPodReferees(
			options.log(),
			opt.pods,
			selectedRefs,
			options.table(),
			options.workingRefs()
		);
		const next = { ...podOverrides };
		opt.pods.forEach((pod, index) => {
			const key = `${opt.through}:${pod.index}`;
			next[key] = { ...next[key], official: picked[index] ?? '' };
		});
		podOverrides = next;
	}

	function buildPodWrites(): [string, unknown][] {
		const opt = selectedOption;
		if (!opt) return [];
		const workingRefs = options.workingRefs();
		const eventId = options.event();
		const assignments: PodAssignment[] = podRows.map((row) => {
			const ref = row.official ? workingRefs.find((r) => r.id === row.official) : undefined;
			return {
				piste: row.piste,
				...(row.official ? { referee: ref?.label ?? '', official: ref?.id ?? '' } : {})
			};
		});
		return assignPods(options.table(), opt.through, assignments, workingRefs).map((w) =>
			put('where', eventId, w.place, w.where)
		);
	}

	function applyPodsOnly() {
		const writes = buildPodWrites();
		if (writes.length) void options.onwrites(writes, false);
		options.onclose();
	}

	function startAutopilot() {
		const workingRefs = options.workingRefs();
		const allSelected = selectedRefIds.length === workingRefs.length;
		const nextConfig: DispatchConfig = {
			active: true,
			pistes: parsedPistes,
			through: stopThrough,
			restMinutes,
			autoRef,
			stickyRef,
			...(workingRefs.length && !allSelected ? { referees: selectedRefIds } : {})
		};
		ignoreRest = new Set();
		nowMs = now();
		void options.onwrites(
			[...buildPodWrites(), put('dispatch', options.event(), options.table().id, nextConfig)],
			false
		);
		options.onclose();
	}

	function stopAutopilot() {
		if (!saved) return;
		void options.onwrites(
			[put('dispatch', options.event(), options.table().id, { ...saved, active: false })],
			false
		);
	}

	function callNow(boutKey: string) {
		ignoreRest = new Set([...ignoreRest, boutKey]);
		nowMs = now();
	}

	const stopChoices = $derived(deStopChoices(options.t, options.table()));
	const totalPodBouts = $derived(
		podRows.reduce((sum, row) => sum + (row.piste.trim() ? row.pod.bouts.length : 0), 0)
	);

	return {
		get options() {
			return podOpts;
		},
		get saved() {
			return saved;
		},
		get selectedOption() {
			return selectedOption;
		},
		get pistesText() {
			return pistesText;
		},
		set pistesDraft(v: string | null) {
			pistesDraft = v;
		},
		get parsedPistes() {
			return parsedPistes;
		},
		get selectedRefSet() {
			return selectedRefSet;
		},
		get selectedRefs() {
			return selectedRefs;
		},
		get activeRefCount() {
			return activeRefCount;
		},
		get podRows() {
			return podRows;
		},
		get stopThrough() {
			return stopThrough;
		},
		set stopDraft(v: number | null) {
			stopDraft = v;
		},
		get restMinutes() {
			return restMinutes;
		},
		set restDraft(v: number | null) {
			restDraft = v;
		},
		get autoRef() {
			return autoRef;
		},
		set autoRefDraft(v: boolean | null) {
			autoRefDraft = v;
		},
		get stickyRef() {
			return stickyRef;
		},
		set stickyDraft(v: boolean | null) {
			stickyDraft = v;
		},
		get liveResult() {
			return liveResult;
		},
		get stopChoices() {
			return stopChoices;
		},
		get totalPodBouts() {
			return totalPodBouts;
		},
		toggleRef,
		setPodOverride,
		selectDepth,
		fillPodsFromPistes,
		fillRefsFromPool,
		applyPodsOnly,
		startAutopilot,
		stopAutopilot,
		callNow
	};
}
