<script lang="ts">
	// What two devices have set apart, each asked about in words, for someone to pick.
	import { useI18n } from '../i18n/index.ts';
	const { t, locale } = useI18n();
	import { at } from '@fency/rules/sure';
	import { explain, type conflicts } from '@fency/rules/competition';

	let {
		clashes,
		log,
		event,
		device,
		onpick
	}: {
		clashes: ReturnType<typeof conflicts>;
		log: Parameters<typeof explain>[0];
		event: string;
		/** This laptop's name in the log, to say which answer is its own. */
		device: string | undefined;
		onpick: (key: string, shown: string[], selected: string) => void;
	} = $props();

	/** When and where an entry was made, as far as its laptop said: "14:32, laptop 9e57". */
	const from = (entry: { id: string; at: string }) =>
		[
			entry.at &&
				new Date(entry.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
			// Said as this page's, another of the same account's (a tab, an earlier visit, a second
			// laptop), or someone else's: a referee's phone. A device is `<account>.<name>`.
			at(entry.id.split('/'), 0) === device
				? t('typed_on_this_170baf')
				: at(entry.id.split('.'), 0) === device?.split('.')[0]
					? t('typed_in_another_ed8108')
					: t('from_another_device_2e070a', {
							value1: at(entry.id.split('/'), 0).split('.').at(-1)?.slice(0, 4)
						})
		]
			.filter(Boolean)
			.join(', ');
</script>

{#each clashes as [key, values], index (key)}
	{@const asked = explain(log, event, key)}
	{@const shown = values.map((value) => value.id)}
	<div class="error question" id={index ? undefined : 'settle'}>
		<span role="alert">{t('two_devices_disagree_edb03f', { value1: asked.what })}</span>
		{#each values as entry (entry.id)}
			<button class="button quiet" onclick={() => onpick(key, shown, entry.id)}>
				{asked.says(entry.value)}
				<small>{from(entry)}</small>
			</button>
		{/each}
	</div>
{/each}

<style>
	.question {
		scroll-margin-top: 10rem;
	}

	.question small {
		display: block;
		font-weight: 400;
	}
</style>
