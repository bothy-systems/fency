<script lang="ts">
	import Flag from './Flag.svelte';
	import Icon, { type IconName } from './Icon.svelte';

	/** Native links for page tabs, segmented view switchers, and navigation choices; works without client JavaScript. */
	let {
		label,
		items,
		variant = 'choices',
		columns,
		resolveHref = (href: string) => href
	}: {
		label: string;
		items: { href: string; label: string; current?: boolean; icon?: IconName; flag?: string }[];
		variant?: 'choices' | 'segmented' | 'tabs';
		columns?: 2 | 3;
		resolveHref?: (href: string) => string;
	} = $props();
</script>

<nav
	class={variant === 'tabs'
		? 'browse-tabs'
		: variant === 'segmented'
			? 'segmented-links'
			: 'choice-links'}
	class:columns={columns !== undefined}
	style:--choice-columns={columns}
	aria-label={label}
>
	{#each items as item (item.href)}
		<a href={resolveHref(item.href)} aria-current={item.current ? 'page' : undefined}>
			{#if item.flag}<Flag code={item.flag} />{:else if item.icon}<Icon
					name={item.icon}
					size={16}
				/>{/if}{item.label}
		</a>
	{/each}
</nav>
