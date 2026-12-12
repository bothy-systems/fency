<script lang="ts">
	// Organiser share panel for public competition & online entry links: copy link, WhatsApp,
	// email, Facebook, Instagram Story PNG download, copyable announcement text, native mobile
	// share sheet, and downloadable QR code.
	import { CopyButton, QrCode } from '@fency/design/ui';
	import { useI18n } from './i18n/index.ts';
	const { path: pagePath, t } = useI18n();
	import { useOrganizer } from './organizer.ts';
	import { save } from './save.ts';

	let {
		slug,
		name,
		dateLine = '',
		kind = 'live',
		heading = '',
		compact = false
	}: {
		slug: string;
		name: string;
		dateLine?: string;
		kind?: 'entries' | 'live';
		heading?: string;
		compact?: boolean;
	} = $props();

	const organizer = useOrganizer();
	let qrHost = $state<HTMLDivElement | null>(null);
	let canNativeShare = $state(false);

	$effect(() => {
		canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
	});

	const origin = $derived(
		organizer.base ||
			(typeof window !== 'undefined' ? window.location.origin : 'https://fency.events')
	);
	const sharePath = $derived(
		kind === 'entries' ? pagePath(`/live/${slug}/enter`) : pagePath(`/live/${slug}`)
	);
	const shareUrl = $derived(`${origin}${sharePath}`);
	const storyUrl = $derived(
		`${origin}${
			kind === 'entries'
				? pagePath(`/live/${slug}/enter/card.png`)
				: pagePath(`/live/${slug}/card.png`)
		}?format=story&download=1`
	);
	const details = $derived(dateLine ? ` (${dateLine})` : '');
	const message = $derived(
		kind === 'entries'
			? t('share_message_entries', { name, details, url: shareUrl })
			: t('share_message_live', { name, details, url: shareUrl })
	);
	const emailSubject = $derived(
		kind === 'entries'
			? t('share_email_subject_entries', { name })
			: t('share_email_subject_live', { name })
	);
	const whatsappHref = $derived(`https://wa.me/?text=${encodeURIComponent(message)}`);
	const facebookHref = $derived(
		`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`
	);
	const mailtoHref = $derived(
		`mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(message)}`
	);

	function nativeShare() {
		if (!canNativeShare) return;
		void navigator.share({ title: emailSubject, text: message, url: shareUrl }).catch(() => {});
	}

	function downloadQr() {
		const svg = qrHost?.querySelector('svg');
		if (!svg) return;
		const serialized = new XMLSerializer().serializeToString(svg);
		save(`${slug}-${kind}-qr.svg`, 'image/svg+xml;charset=utf-8', serialized);
	}
</script>

<div class="share-box" class:compact>
	{#if heading}
		<p class="share-heading">{heading}</p>
	{/if}

	<div class="url-row">
		<input
			type="text"
			class="url-field"
			readonly
			value={shareUrl}
			aria-label={t('share_link_label')}
			onclick={(e) => e.currentTarget.select()}
		/>
		<CopyButton
			value={shareUrl}
			label={t('share_copy_link')}
			copiedLabel={t('share_copied')}
			variant="primary"
			compact
		/>
	</div>

	<div class="channels">
		<a
			class="button quiet compact share-btn"
			href={whatsappHref}
			target="_blank"
			rel="noopener noreferrer"
		>
			<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<path
					fill="currentColor"
					d="M8 1.5A6.47 6.47 0 0 0 2.5 11.4L1.6 14.4l3.1-.88A6.5 6.5 0 1 0 8 1.5Zm0 1.2a5.3 5.3 0 0 1 0 10.6c-.98 0-1.92-.27-2.74-.78l-.2-.12-1.83.52.53-1.78-.13-.2A5.3 5.3 0 0 1 8 2.7Zm-2.1 2.7c-.15 0-.38.06-.58.28-.2.22-.76.74-.76 1.8s.78 2.09.89 2.24c.11.15 1.5 2.4 3.71 3.27 1.84.72 2.21.58 2.61.54.4-.04 1.28-.52 1.46-1.03.18-.5.18-.94.13-1.03-.06-.09-.2-.14-.42-.25s-1.28-.63-1.48-.7c-.2-.07-.34-.11-.49.11-.14.22-.56.7-.69.85-.12.14-.25.16-.47.05a5.9 5.9 0 0 1-1.74-1.07 6.5 6.5 0 0 1-1.2-1.49c-.13-.22-.01-.34.1-.45.1-.1.22-.25.33-.38.1-.13.14-.22.21-.36.07-.14.04-.27-.02-.38-.05-.1-.47-1.15-.66-1.57-.17-.4-.35-.35-.48-.36Z"
				/>
			</svg>
			{t('share_whatsapp')}
		</a>

		<a class="button quiet compact share-btn" href={mailtoHref}>
			<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<path
					fill="none"
					stroke="currentColor"
					stroke-width="1.4"
					d="M2 3.5h12v9H2zM2.3 4l5.7 4.4L13.7 4"
				/>
			</svg>
			{t('share_email')}
		</a>

		<a
			class="button quiet compact share-btn"
			href={facebookHref}
			target="_blank"
			rel="noopener noreferrer"
		>
			<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<path
					fill="currentColor"
					d="M9.2 14V8.6h1.8l.3-2.1H9.2V5.2c0-.6.2-1 1-1h1.1V2.3c-.2 0-.9-.1-1.7-.1-1.7 0-2.8 1-2.8 2.9v1.4H5v2.1h1.8V14h2.4Z"
				/>
			</svg>
			{t('share_facebook')}
		</a>

		<a class="button quiet compact share-btn" href={storyUrl} download>
			<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
				<rect
					x="2"
					y="2"
					width="12"
					height="12"
					rx="3"
					fill="none"
					stroke="currentColor"
					stroke-width="1.4"
				/>
				<circle cx="8" cy="8" r="2.7" fill="none" stroke="currentColor" stroke-width="1.4" />
				<circle cx="11.4" cy="4.6" r="0.8" fill="currentColor" />
			</svg>
			{t('share_instagram_story')}
		</a>

		<CopyButton
			value={message}
			label={t('share_copy_message')}
			copiedLabel={t('share_copied')}
			compact
		/>

		{#if canNativeShare}
			<button type="button" class="button quiet compact share-btn" onclick={nativeShare}>
				{t('share_native')}
			</button>
		{/if}
	</div>

	<details class="qr-details">
		<summary>{t('share_qr_toggle')}</summary>
		<div class="qr-panel">
			<div bind:this={qrHost}>
				<QrCode value={shareUrl} label={t('share_qr_alt', { name })} size={168} />
			</div>
			<div class="qr-copy">
				<p class="hint">{t('share_instagram_hint')}</p>
				<button type="button" class="button quiet compact" onclick={downloadQr}>
					{t('share_qr_download')}
				</button>
			</div>
		</div>
	</details>
</div>

<style>
	.share-box {
		display: grid;
		gap: var(--space-2);
	}
	.share-heading {
		margin: 0;
		font-weight: 700;
		font-size: var(--text-sm);
		color: var(--ink);
	}
	.url-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		align-items: stretch;
	}
	.url-field {
		flex: 1 1 14rem;
		min-width: 0;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		padding: 0.4rem 0.6rem;
		background: var(--surface);
		color: var(--ink-soft);
	}
	.channels {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}
	.share-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
	.qr-details summary {
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--ink-soft);
		font-weight: 600;
	}
	.qr-panel {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		gap: var(--space-3);
		margin-top: var(--space-2);
	}
	.qr-copy {
		display: grid;
		gap: var(--space-2);
		max-width: 22rem;
		justify-items: start;
	}
	.qr-copy p {
		margin: 0;
	}
</style>
