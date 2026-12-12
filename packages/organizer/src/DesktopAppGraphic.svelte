<script lang="ts">
	// Editorial vector illustration of the fency.events desktop app at a venue:
	// bout committee laptop hosting fency.local, bridged over UDP to Cyrano scoring machines
	// and over venue LAN to referee phones and hall displays.
	// Uses design tokens only so it stays language-neutral and matches TournamentGraphic.
	let { label }: { label?: string } = $props();
	const host = 'fency.local';
	const lan = 'LAN';
	const udp = 'OPP2';
</script>

<svg
	viewBox="0 0 440 202"
	fill="none"
	xmlns="http://www.w3.org/2000/svg"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	<!-- Left: Bout Committee Laptop running fency.events -->
	<g class="laptop">
		<!-- Screen frame -->
		<rect x="20" y="18" width="194" height="144" rx="8" class="laptop-screen" />
		<path d="M20 26a8 8 0 0 1 8-8h178a8 8 0 0 1 8 8v19H20V26Z" class="surface-bg" />
		<line x1="20" y1="45" x2="214" y2="45" class="rule-stroke" />

		<!-- Weapon indicator dots -->
		<circle cx="33" cy="31.5" r="3.2" class="dot-foil" />
		<circle cx="43.5" cy="31.5" r="3.2" class="dot-epee" />
		<circle cx="54" cy="31.5" r="3.2" class="dot-sabre" />

		<!-- fency.local live pill -->
		<rect x="131" y="24" width="75" height="15" rx="7.5" class="win-cell" />
		<circle cx="140" cy="31.5" r="2.3" class="dot-good" />
		<text x="174" y="34.5" text-anchor="middle" class="pill-text">{host}</text>

		<!-- Mini app sidebar -->
		<line x1="58" y1="45" x2="58" y2="162" class="rule-stroke" />
		<rect x="26" y="54" width="26" height="11" rx="3" class="win-cell" />
		<rect x="30" y="58" width="18" height="3" rx="1.5" class="bar-good" />
		<rect x="28" y="72" width="22" height="4.5" rx="2.25" class="bar-soft" />
		<rect x="28" y="83" width="18" height="4.5" rx="2.25" class="bar-soft" />
		<rect x="28" y="94" width="20" height="4.5" rx="2.25" class="bar-soft" />
		<circle cx="31" cy="149" r="2.4" class="dot-good" />
		<rect x="37" y="147" width="15" height="4" rx="2" class="bar-soft" />

		<!-- Local server status bar -->
		<rect x="66" y="53" width="140" height="24" rx="5" class="surface-card" />
		<path
			d="M73.5 67.5a6 6 0 0 1 8.5 0M75.5 69.5a3.2 3.2 0 0 1 4.5 0"
			class="signal-arc"
			stroke-linecap="round"
		/>
		<circle cx="77.75" cy="71" r="1.2" class="dot-good" />
		<rect x="89" y="59.5" width="46" height="4.5" rx="2.25" class="bar-ink" />
		<rect x="89" y="67.5" width="30" height="3.5" rx="1.75" class="bar-soft" />
		<rect x="170" y="58" width="30" height="14" rx="4" class="win-cell" />
		<text x="185" y="68" text-anchor="middle" class="pill-text-xs">{lan}</text>

		<!-- 2x2 Piste cards inside app -->
		<!-- Piste 1 (live active) -->
		<rect x="66" y="84" width="67" height="32" rx="5" class="win-cell" />
		<circle cx="75" cy="94" r="2.8" class="dot-foil" />
		<rect x="82" y="91.5" width="32" height="4.5" rx="2.25" class="bar-ink" />
		<rect x="72" y="104.5" width="22" height="4" rx="2" class="bar-good" />
		<text x="126" y="109.5" text-anchor="end" class="win-num">15–11</text>

		<!-- Piste 2 -->
		<rect x="139" y="84" width="67" height="32" rx="5" class="cell" />
		<circle cx="148" cy="94" r="2.8" class="dot-epee" />
		<rect x="155" y="91.5" width="28" height="4.5" rx="2.25" class="bar-soft" />
		<rect x="145" y="104.5" width="20" height="4" rx="2" class="bar-soft" />
		<text x="199" y="109.5" text-anchor="end" class="cell-num">8–6</text>

		<!-- Piste 3 -->
		<rect x="66" y="122" width="67" height="32" rx="5" class="cell" />
		<circle cx="75" cy="132" r="2.8" class="dot-sabre" />
		<rect x="82" y="129.5" width="26" height="4.5" rx="2.25" class="bar-soft" />
		<rect x="72" y="142.5" width="24" height="4" rx="2" class="bar-soft" />
		<text x="126" y="147.5" text-anchor="end" class="cell-num">12–9</text>

		<!-- Piste 4 / Winner badge -->
		<rect x="139" y="122" width="67" height="32" rx="5" class="cell" />
		<rect x="146" y="130" width="16" height="16" rx="3.5" class="gold-pill" />
		<text x="154" y="141.5" text-anchor="middle" class="gold-num">1</text>
		<rect x="167" y="131.5" width="32" height="4.5" rx="2.25" class="bar-ink" />
		<rect x="167" y="140.5" width="22" height="3.5" rx="1.75" class="bar-soft" />

		<!-- Laptop base & subtle shadow -->
		<rect x="8" y="162" width="218" height="9" rx="4.5" class="laptop-base" />
		<rect x="98" y="162" width="38" height="3.5" rx="1.75" class="bar-soft" />
		<rect x="20" y="175" width="194" height="3" rx="1.5" class="ground-shadow" />
	</g>

	<!-- Center connectors: UDP bridge (top) & venue LAN sync (bottom) -->
	<g class="links">
		<!-- Active green UDP bridge to Cyrano scoreboard -->
		<path d="M214 61h8" class="link-active" />
		<path d="M239 54V44h22" class="link-active" />
		<path d="M258 40l5 4-5 4" class="arrow-active" />
		<rect x="222" y="54" width="34" height="14" rx="7" class="win-cell" />
		<text x="239" y="63.8" text-anchor="middle" class="pill-text-xs">{udp}</text>

		<!-- Dashed LAN sync to referee phone & hall TV -->
		<path d="M214 134h46" class="flow-line" stroke-dasharray="3 3" />
		<path d="M257 130l5 4-5 4" class="flow-arrow" />
		<path d="M326 134h12" class="flow-line" stroke-dasharray="2.5 2.5" />
		<path d="M335 131l4 3-4 3" class="flow-arrow" />
	</g>

	<!-- Top-right: Dark Cyrano Scoring Machine Strip -->
	<g class="scoreboard">
		<rect x="266" y="18" width="160" height="52" rx="7" class="ink-bg" />
		<!-- Red & Green scoring lamps -->
		<rect x="274" y="26" width="4" height="36" rx="2" class="lamp-red" />
		<rect x="414" y="26" width="4" height="36" rx="2" class="lamp-green" />
		<!-- Scores & clock -->
		<text x="304" y="45" text-anchor="middle" class="score-num">15</text>
		<circle cx="346" cy="30" r="2.6" class="live-mint" />
		<text x="346" y="46" text-anchor="middle" class="clock-num">02:14</text>
		<text x="388" y="45" text-anchor="middle" class="score-num-soft">11</text>
		<!-- Protocol footer inside scoreboard -->
		<rect x="288" y="54" width="24" height="4" rx="2" class="bar-on-dark" />
		<text x="346" y="61" text-anchor="middle" class="port-num">50100 · 1883</text>
		<rect x="380" y="54" width="24" height="4" rx="2" class="bar-on-dark-soft" />
	</g>

	<!-- Bottom-left of right column: Referee Phone -->
	<g class="ref-phone">
		<rect x="266" y="86" width="58" height="96" rx="9" class="device-frame" />
		<rect x="286" y="92" width="18" height="2.5" rx="1.25" class="bar-soft" />
		<!-- Phone mini header -->
		<circle cx="276" cy="103" r="2.3" class="dot-good" />
		<rect x="282" y="101" width="28" height="4" rx="2" class="bar-ink" />
		<line x1="272" y1="111" x2="318" y2="111" class="rule-stroke" />
		<!-- Two score boxes -->
		<rect x="273" y="117" width="20" height="24" rx="4" class="win-cell" />
		<text x="283" y="133" text-anchor="middle" class="win-num-lg">5</text>
		<rect x="297" y="117" width="20" height="24" rx="4" class="cell" />
		<text x="307" y="133" text-anchor="middle" class="cell-num-lg">3</text>
		<!-- Mini keypad / submit bar -->
		<rect x="273" y="147" width="44" height="5" rx="2.5" class="bar-soft" />
		<rect x="273" y="157" width="44" height="14" rx="4" class="ink-bg" />
		<rect x="284" y="162.5" width="22" height="3" rx="1.5" class="bar-on-dark" />
	</g>

	<!-- Bottom-right: Venue Hall TV / Display -->
	<g class="display">
		<rect x="342" y="86" width="84" height="78" rx="7" class="device-frame" />
		<!-- Dark hall TV header -->
		<path d="M342 93a7 7 0 0 1 7-7h70a7 7 0 0 1 7 7v11h-84V93Z" class="ink-bg" />
		<circle cx="352" cy="95" r="2.2" class="dot-foil" />
		<circle cx="359" cy="95" r="2.2" class="dot-epee" />
		<circle cx="366" cy="95" r="2.2" class="dot-sabre" />
		<circle cx="416" cy="95" r="2.2" class="live-mint" />
		<!-- Piste rows on hall TV -->
		<rect x="348" y="110" width="72" height="13" rx="3" class="win-cell" />
		<rect x="353" y="114.5" width="32" height="4" rx="2" class="bar-ink" />
		<text x="415" y="119.5" text-anchor="end" class="win-num-xs">15–11</text>

		<rect x="348" y="127" width="72" height="13" rx="3" class="cell" />
		<rect x="353" y="131.5" width="28" height="4" rx="2" class="bar-soft" />
		<text x="415" y="136.5" text-anchor="end" class="cell-num-xs">8–6</text>

		<rect x="348" y="144" width="72" height="13" rx="3" class="cell" />
		<rect x="353" y="148.5" width="30" height="4" rx="2" class="bar-soft" />
		<text x="415" y="153.5" text-anchor="end" class="cell-num-xs">12–9</text>

		<!-- TV stand -->
		<rect x="380" y="164" width="8" height="11" class="stand-fill" />
		<rect x="366" y="175" width="36" height="4" rx="2" class="stand-fill" />
	</g>
</svg>

<style>
	svg {
		display: block;
		width: 100%;
		height: auto;
	}
	.laptop-screen,
	.device-frame {
		fill: var(--card);
		stroke: var(--control-border);
		stroke-width: 1.25;
	}
	.laptop-base {
		fill: var(--surface);
		stroke: var(--control-border);
		stroke-width: 1.25;
	}
	.ground-shadow {
		fill: var(--rule);
		opacity: 0.8;
	}
	.stand-fill {
		fill: var(--control-border);
	}
	.surface-bg {
		fill: var(--surface);
	}
	.surface-card {
		fill: var(--surface);
		stroke: var(--rule);
		stroke-width: 1;
	}
	.ink-bg {
		fill: var(--ink);
	}
	.rule-stroke {
		stroke: var(--rule);
		stroke-width: 1;
	}
	.dot-foil {
		fill: var(--foil);
	}
	.dot-epee {
		fill: var(--epee);
	}
	.dot-sabre {
		fill: var(--sabre);
	}
	.dot-good {
		fill: var(--accent);
	}
	.signal-arc {
		stroke: var(--accent);
		stroke-width: 1.4;
	}
	.bar-ink {
		fill: var(--ink);
		opacity: 0.78;
	}
	.bar-soft {
		fill: var(--control-border);
	}
	.bar-good {
		fill: var(--accent);
		opacity: 0.45;
	}
	.bar-on-dark {
		fill: var(--card);
		opacity: 0.85;
	}
	.bar-on-dark-soft {
		fill: var(--silver);
		opacity: 0.45;
	}
	.win-cell {
		fill: var(--mint-soft);
		stroke: var(--accent-border);
		stroke-width: 1;
	}
	.cell {
		fill: var(--card);
		stroke: var(--rule);
		stroke-width: 1;
	}
	.pill-text {
		fill: var(--good);
		font-family: var(--font-body);
		font-size: 8.5px;
		font-weight: 700;
	}
	.pill-text-xs {
		fill: var(--good);
		font-family: var(--font-body);
		font-size: 7.5px;
		font-weight: 700;
		letter-spacing: 0.03em;
	}
	.win-num {
		fill: var(--good);
		font-family: var(--font-body);
		font-size: 9px;
		font-weight: 700;
	}
	.cell-num {
		fill: var(--ink-soft);
		font-family: var(--font-body);
		font-size: 9px;
		font-weight: 600;
	}
	.win-num-lg {
		fill: var(--good);
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 700;
	}
	.cell-num-lg {
		fill: var(--ink-soft);
		font-family: var(--font-display);
		font-size: 13px;
		font-weight: 600;
	}
	.win-num-xs {
		fill: var(--good);
		font-family: var(--font-body);
		font-size: 8px;
		font-weight: 700;
	}
	.cell-num-xs {
		fill: var(--ink-soft);
		font-family: var(--font-body);
		font-size: 8px;
		font-weight: 600;
	}
	.link-active {
		stroke: var(--accent);
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.arrow-active {
		stroke: var(--accent);
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.flow-line {
		stroke: var(--control-border);
		stroke-width: 1.5;
		stroke-linecap: round;
	}
	.flow-arrow {
		stroke: var(--ink-soft);
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.lamp-red {
		fill: var(--bad);
	}
	.lamp-green {
		fill: var(--brand-green);
	}
	.live-mint {
		fill: var(--mint);
	}
	.score-num {
		fill: var(--card);
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 700;
	}
	.score-num-soft {
		fill: var(--silver);
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 600;
	}
	.clock-num {
		fill: var(--silver);
		font-family: var(--font-body);
		font-size: 9px;
		font-weight: 600;
	}
	.port-num {
		fill: var(--silver);
		font-family: var(--font-body);
		font-size: 7.5px;
		font-weight: 600;
		opacity: 0.78;
	}
	.gold-pill {
		fill: var(--sun-soft);
		stroke: var(--sun-border);
		stroke-width: 1;
	}
	.gold-num {
		fill: var(--sun-ink);
		font-family: var(--font-body);
		font-size: 9.5px;
		font-weight: 700;
	}
</style>
