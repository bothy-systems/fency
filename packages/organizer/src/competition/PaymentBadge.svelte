<script lang="ts">
	// Compact online-entry payment status badge shown next to entrants at check-in.
	import { Badge, type BadgeTone } from '@fency/design/ui';
	import { useI18n } from '../i18n/index.ts';
	const { t } = useI18n();

	export type PaymentBadgeStatus = 'paid' | 'free' | 'refunded' | 'disputed';

	let { status }: { status?: PaymentBadgeStatus } = $props();

	const tone = $derived<BadgeTone>(
		status === 'paid' ? 'good' : status === 'disputed' ? 'bad' : 'neutral'
	);
	const label = $derived(
		status === 'paid'
			? t('payment_badge_paid')
			: status === 'free'
				? t('payment_badge_free')
				: status === 'refunded'
					? t('payment_badge_refunded')
					: t('payment_badge_disputed')
	);
</script>

{#if status}
	<Badge {tone} size="xs" class={`pay-badge ${status}`}>{label}</Badge>
{/if}
