<script lang="ts" module>
	export type WeaponIconName = 'foil' | 'epee' | 'sabre';
	export type IconName =
		| WeaponIconName
		| 'results'
		| 'videos'
		| 'compare'
		| 'rankings'
		| 'award'
		| 'scanBarcode'
		| 'search'
		| 'close'
		| 'locate'
		| 'fencers'
		| 'clubs'
		| 'calendar'
		| 'nations'
		| 'live'
		| 'download'
		| 'filter'
		| 'list'
		| 'external'
		| 'check'
		| 'chevronsUpDown'
		| 'overview'
		| 'venue'
		| 'machines'
		| 'payout'
		| 'settings'
		| 'panel'
		| 'undo'
		| 'redo'
		| 'plus';
</script>

<script lang="ts">
	import type { Component } from 'svelte';
	import type { LucideProps } from '@lucide/svelte';
	import PanelLeft from '@lucide/svelte/icons/panel-left';
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Award from '@lucide/svelte/icons/award';
	import Building2 from '@lucide/svelte/icons/building-2';
	import Calendar from '@lucide/svelte/icons/calendar';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import Check from '@lucide/svelte/icons/check';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import CirclePlay from '@lucide/svelte/icons/circle-play';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Download from '@lucide/svelte/icons/download';
	import Globe from '@lucide/svelte/icons/globe';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import ListOrdered from '@lucide/svelte/icons/list-ordered';
	import LocateFixed from '@lucide/svelte/icons/locate-fixed';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Plus from '@lucide/svelte/icons/plus';
	import Radio from '@lucide/svelte/icons/radio';
	import Search from '@lucide/svelte/icons/search';
	import Settings from '@lucide/svelte/icons/settings';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import Trophy from '@lucide/svelte/icons/trophy';
	import Users from '@lucide/svelte/icons/users';
	import X from '@lucide/svelte/icons/x';
	import WeaponIcon from './WeaponIcon.svelte';

	const ICONS: Record<Exclude<IconName, WeaponIconName>, Component<LucideProps>> = {
		panel: PanelLeft,
		results: Trophy,
		videos: CirclePlay,
		compare: ArrowLeftRight,
		rankings: TrendingUp,
		award: Award,
		scanBarcode: ScanBarcode,
		search: Search,
		close: X,
		locate: LocateFixed,
		fencers: Users,
		clubs: MapPin,
		calendar: Calendar,
		nations: Globe,
		live: Radio,
		download: Download,
		filter: SlidersHorizontal,
		list: ListOrdered,
		external: ArrowUpRight,
		check: Check,
		chevronsUpDown: ChevronsUpDown,
		overview: LayoutGrid,
		venue: Building2,
		machines: Monitor,
		payout: CreditCard,
		settings: Settings,
		undo: Undo2,
		redo: Redo2,
		plus: Plus
	};

	/** Curated UI icon primitive backed by @lucide/svelte plus custom fencing weapon glyphs. */
	let {
		name,
		size = 16,
		colored = true,
		class: className = ''
	}: {
		name: IconName;
		size?: number;
		colored?: boolean;
		class?: string;
	} = $props();

	const lucide = $derived(
		name === 'foil' || name === 'epee' || name === 'sabre' ? null : ICONS[name]
	);
	const classes = $derived(className ? `ui-icon ${className}` : 'ui-icon');
</script>

{#if name === 'foil' || name === 'epee' || name === 'sabre'}
	<WeaponIcon weapon={name} {size} {colored} class={className} />
{:else if lucide}
	{@const Glyph = lucide}
	<Glyph {size} strokeWidth={2} class={classes} aria-hidden="true" />
{/if}
