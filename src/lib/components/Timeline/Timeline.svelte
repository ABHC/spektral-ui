<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setContext } from 'svelte';
	import { createVariant } from '../../utils/builder.js';
	import {
		TIMELINE_KEY,
		timelineConfig,
		defaultTimelineConfig,
		buildBranchLayout,
		hasTopSpacer,
		type TimelineContext,
		type TimelineEntry,
		type TimelineLine,
		type TimelineVariant,
		type TimelinePalette,
		type TimelineSize,
		type TimelineElevation,
		type TimelineOrientation,
		type TimelineConnectorStyle
	} from './timeline.config.js';

	// Props ----------------------------------------------------------------

	interface Props {
		variant?: TimelineVariant;
		palette?: TimelinePalette;
		size?: TimelineSize;
		elevation?: TimelineElevation;
		rounded?: boolean;
		orientation?: TimelineOrientation;
		connector?: TimelineConnectorStyle;
		completed?: number;
		reverse?: boolean;
		children: Snippet;
	}

	let {
		variant = defaultTimelineConfig.variant,
		palette = defaultTimelineConfig.palette,
		size = defaultTimelineConfig.size,
		elevation = defaultTimelineConfig.elevation,
		rounded = defaultTimelineConfig.rounded,
		orientation = defaultTimelineConfig.orientation,
		connector = defaultTimelineConfig.connector,
		completed = defaultTimelineConfig.completed,
		reverse = defaultTimelineConfig.reverse,
		children
	}: Props = $props();

	// Context --------------------------------------------------------------

	// Monotonic registry. Each TimelineItem calls register() once at init,
	// keeping its index for life. Entries expose the item's lane/start/end through
	// getters, so the branch layout below stays reactive to item props.
	let entries: TimelineEntry[] = $state.raw([]);

	const ctx: TimelineContext = {
		register: (entry) => {
			const idx = entries.length;
			entries = [...entries, entry];
			return idx;
		},
		get palette() {
			return palette;
		},
		get completed() {
			return completed;
		},
		get orientation() {
			return orientation;
		},
		get connector() {
			return connector;
		},
		get reverse() {
			return reverse;
		},
		get total() {
			return entries.length;
		},
		// Read by items at render time; only depends on the first entry, so it
		// is already final for every item (SSR included).
		get row_offset() {
			return hasTopSpacer(entries) ? 1 : 0;
		}
	};

	setContext(TIMELINE_KEY, ctx);

	// Helpers --------------------------------------------------------------

	const resolve = createVariant(timelineConfig);

	// Same lit rule as TimelineItem's is_on
	const is_on = (i: number) => (reverse ? i >= entries.length - completed : i < completed);

	// Rendered after children, so every entry is registered - SSR included.
	const branch_layout = $derived(buildBranchLayout(entries, is_on));

	// Lane 0 center -> branch lane center, with short straight ends and
	// tangent curves around a diagonal. viewBox is stretched to the box
	// (preserveAspectRatio none) and the stroke stays non-scaling.
	const JOIN_PATHS = {
		vertical: {
			fork: 'M0 0 L0 12 Q0 22 10 27.6 L90 72.4 Q100 78 100 88 L100 100',
			merge: 'M100 0 L100 12 Q100 22 90 27.6 L10 72.4 Q0 78 0 88 L0 100'
		},
		horizontal: {
			fork: 'M0 0 L12 0 Q22 0 27.6 10 L72.4 90 Q78 100 88 100 L100 100',
			merge: 'M0 100 L12 100 Q22 100 27.6 90 L72.4 10 Q78 0 88 0 L100 0'
		}
	} as const;

	// Horizontal: each item owns two columns, its marker (auto) then the rest
	// (1fr), so lines start where the marker really ends - wide markers too.
	const item_col = (row: number) => (row + (branch_layout?.offset ?? 0)) * 2 + 1;

	const line_cols = (line: TimelineLine) => {
		const c0 = line.start === 'top' ? item_col(line.from) : item_col(line.from) + 1;
		const c1 = line.end === 'dot_level' ? item_col(line.to) + 1 : item_col(line.to) + 2;
		return `--tl-c0: ${c0}; --tl-c1: ${c1};`;
	};

	const classes = $derived(
		resolve({
			variant,
			palette,
			size,
			elevation,
			orientation,
			connector,
			rounded: rounded ? true : undefined
		}).trim()
	);
</script>

<div class={classes}>
	{@render children()}

	<!-- Presence of this wrapper switches the timeline to grid mode (see :has rules) -->
	{#if branch_layout}
		<div class="timeline-branch-lines" aria-hidden="true">
			{#each branch_layout.lines as line, i (i)}
				<div
					class={[
						'timeline-branch-line',
						`timeline-branch-from-${line.start}`,
						`timeline-branch-to-${line.end}`,
						line.on && 'timeline-branch-on'
					]}
					style="--tl-f0: {line.from + 1 + branch_layout.offset}; --tl-f1: {line.to +
						2 +
						branch_layout.offset}; --tl-l: {line.lane * 2 + 1}; {line_cols(line)}"
				></div>
			{/each}

			{#each branch_layout.joins as join, i (i)}
				<!-- The box spans lane 0 center -> branch lane center (half-track grid lines) -->
				<div
					class={[
						'timeline-branch-join',
						join.spacer && 'timeline-branch-spacer',
						join.on && 'timeline-branch-on'
					]}
					style="--tl-f0: {join.row + 1 + branch_layout.offset}; --tl-c: {item_col(join.row) +
						1}; --tl-l1: {join.lane * 2 + 2};"
				>
					<svg viewBox="0 0 100 100" preserveAspectRatio="none">
						<path d={JOIN_PATHS[orientation][join.kind]} />
					</svg>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	/* Base ---------------------------------------------------------------- */

	.timeline {
		display: flex;
		font-family: var(--spk-font-body);
		color: var(--spk-text);
		--tl-connector-off: var(--spk-tone-hover);
		--tl-branch-gap: 0.5rem;
	}

	.timeline-vertical {
		flex-direction: column;
	}

	.timeline-horizontal {
		flex-direction: row;
		align-items: stretch;
	}

	/* Palette - set local custom properties --------------------------- */

	.timeline-palette-accent {
		--tl-color: var(--spk-accent);
		--tl-bg: var(--spk-accent-bg);
		--tl-hover: var(--spk-accent-hover);
		--tl-marker: var(--spk-text-accent);
		--tl-text: var(--spk-accent-muted);
	}

	.timeline-palette-neutral {
		--tl-color: var(--spk-neutral);
		--tl-bg: var(--spk-neutral-bg);
		--tl-hover: var(--spk-neutral-hover);
		--tl-marker: var(--spk-text-neutral);
		--tl-text: var(--spk-neutral-muted);
	}

	.timeline-palette-error {
		--tl-color: var(--spk-error);
		--tl-bg: var(--spk-error-bg);
		--tl-hover: var(--spk-error-hover);
		--tl-marker: var(--spk-text-error);
		--tl-text: var(--spk-error-muted);
	}

	.timeline-palette-warning {
		--tl-color: var(--spk-warning);
		--tl-bg: var(--spk-warning-bg);
		--tl-hover: var(--spk-warning-hover);
		--tl-marker: var(--spk-text-warning);
		--tl-text: var(--spk-warning-muted);
	}

	.timeline-palette-success {
		--tl-color: var(--spk-success);
		--tl-bg: var(--spk-success-bg);
		--tl-hover: var(--spk-success-hover);
		--tl-marker: var(--spk-text-success);
		--tl-text: var(--spk-success-muted);
	}

	.timeline-palette-info {
		--tl-color: var(--spk-info);
		--tl-bg: var(--spk-info-bg);
		--tl-hover: var(--spk-info-hover);
		--tl-marker: var(--spk-text-info);
		--tl-text: var(--spk-info-muted);
	}

	/* Sizes --------------------------------------------------------------- */

	.timeline-sm {
		--tl-dot-size: 1.5rem;
		--tl-dot-font: 0.75rem;
		--tl-line-width: 2px;
		--tl-dash: 4px;
		--tl-font-size: 0.85rem;
		--tl-meta-font-size: 0.7rem;
		--tl-item-gap: 0.75rem;
		--tl-item-pad: 1rem;
		--tl-container-pad: 1rem;
	}

	.timeline-md {
		--tl-dot-size: 2.25rem;
		--tl-dot-font: 0.95rem;
		--tl-line-width: 3px;
		--tl-dash: 5px;
		--tl-font-size: 1rem;
		--tl-meta-font-size: 0.8rem;
		--tl-item-gap: 1rem;
		--tl-item-pad: 1.5rem;
		--tl-container-pad: 1.25rem;
	}

	.timeline-lg {
		--tl-dot-size: 3.25rem;
		--tl-dot-font: 1.15rem;
		--tl-line-width: 4px;
		--tl-dash: 7px;
		--tl-font-size: 1.15rem;
		--tl-meta-font-size: 0.9rem;
		--tl-item-gap: 1.4rem;
		--tl-item-pad: 2rem;
		--tl-container-pad: 1.75rem;
	}

	/* Variants ------------------------------------------------------------ */

	.timeline-ghost {
		background: transparent;
	}

	.timeline-flat {
		background: var(--spk-tone);
		padding: var(--tl-container-pad);
	}

	.timeline-outlined {
		border: var(--spk-border) solid var(--spk-tone-hover);
		padding: var(--tl-container-pad);
	}

	/* Rounded (container) ------------------------------------------------- */

	.timeline-rounded.timeline-flat,
	.timeline-rounded.timeline-outlined {
		border-radius: var(--spk-radius-soft);
	}

	/* Elevation ----------------------------------------------------------- */

	.timeline-elevation-subtle.timeline-flat,
	.timeline-elevation-subtle.timeline-outlined {
		box-shadow: var(--spk-elevation-subtle) var(--spk-shadow-subtle);
	}

	.timeline-elevation-hard.timeline-flat,
	.timeline-elevation-hard.timeline-outlined {
		box-shadow: var(--spk-elevation-hard) var(--spk-shadow-hard);
	}

	/* Branches ------------------------------------------------------------ */

	/*
        Grid mode, only when at least one item is a branch. Flow axis = items
        (rows in vertical, columns in horizontal). Cross axis = 4 lanes
        (TIMELINE_MAX_LANES) x 2 auto tracks, then the content track. A marker
        spans both tracks of its lane, which splits its size evenly: the line
        between them is the lane center, so diagonals can start/end there
        without measuring anything. Unused lanes collapse to 0.
    */
	.timeline-vertical:has(> .timeline-branch-lines) {
		display: grid;
		grid-template-columns: repeat(8, auto) minmax(0, 1fr);
	}

	.timeline-horizontal:has(> .timeline-branch-lines) {
		display: grid;
		grid-template-rows: repeat(8, auto) auto;
		/* Cycles per item: marker column, then the rest */
		grid-auto-columns: auto minmax(0, 1fr);
	}

	.timeline-branch-lines {
		display: contents;
	}

	/* Shared color source, same pattern as .timeline-connector */
	.timeline-branch-line,
	.timeline-branch-join {
		--tl-conn: var(--tl-connector-off);
	}

	.timeline-branch-on {
		--tl-conn: var(--tl-color);
	}

	.timeline-connector-none .timeline-branch-lines {
		display: none;
	}

	/* Lines: one grid item spanning every row it crosses */

	.timeline-branch-line {
		background: var(--tl-conn);
		transition: background var(--spk-duration-base) ease;
	}

	.timeline-vertical .timeline-branch-line {
		grid-row: var(--tl-f0) / var(--tl-f1);
		grid-column: var(--tl-l) / span 2;
		justify-self: center;
		width: var(--tl-line-width);
	}

	.timeline-horizontal .timeline-branch-line {
		grid-column: var(--tl-c0) / var(--tl-c1);
		grid-row: var(--tl-l) / span 2;
		align-self: center;
		height: var(--tl-line-width);
	}

	/* Anchors: the dot sits at the start of its cell, so dot levels are
       offsets from the row start; join_out is measured from the row end. */
	.timeline-vertical .timeline-branch-from-dot {
		margin-top: calc(var(--tl-dot-size) + var(--tl-branch-gap));
	}
	.timeline-vertical .timeline-branch-from-join_out {
		align-self: end;
		height: var(--tl-branch-gap);
	}
	.timeline-vertical .timeline-branch-to-gap {
		margin-bottom: var(--tl-branch-gap);
	}
	.timeline-vertical .timeline-branch-to-dot_level {
		align-self: start;
		height: calc(var(--tl-dot-size) + var(--tl-branch-gap));
	}

	/* Horizontal anchors are column lines (see item_col), only gaps remain */
	.timeline-horizontal .timeline-branch-from-dot {
		margin-left: var(--tl-branch-gap);
	}
	.timeline-horizontal .timeline-branch-from-join_out {
		justify-self: end;
		width: var(--tl-branch-gap);
	}
	.timeline-horizontal .timeline-branch-to-gap {
		margin-right: var(--tl-branch-gap);
	}
	.timeline-horizontal .timeline-branch-to-dot_level {
		margin-right: calc(var(--tl-branch-gap) * -1);
	}

	.timeline-vertical.timeline-connector-dashed .timeline-branch-line,
	.timeline-vertical.timeline-connector-mixed .timeline-branch-line:not(.timeline-branch-on) {
		background: repeating-linear-gradient(
			to bottom,
			var(--tl-conn) 0 var(--tl-dash),
			transparent var(--tl-dash) calc(var(--tl-dash) * 2)
		);
	}

	.timeline-horizontal.timeline-connector-dashed .timeline-branch-line,
	.timeline-horizontal.timeline-connector-mixed .timeline-branch-line:not(.timeline-branch-on) {
		background: repeating-linear-gradient(
			to right,
			var(--tl-conn) 0 var(--tl-dash),
			transparent var(--tl-dash) calc(var(--tl-dash) * 2)
		);
	}

	/* Joins: a curve across one row, from lane 0 center to the branch lane
       center, between the row's dot and the next row's dot. */

	/* Absolute so the svg's intrinsic 300x150 never sizes the grid tracks */
	.timeline-branch-join {
		position: relative;
	}

	.timeline-branch-join svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
		fill: none;
		stroke: var(--tl-conn);
		stroke-width: var(--tl-line-width);
		stroke-linejoin: round;
		transition: stroke var(--spk-duration-base) ease;
	}

	.timeline-branch-join path {
		vector-effect: non-scaling-stroke;
	}

	/* min-height grows only the rows holding a curve, enough for a steep diagonal */
	.timeline-vertical .timeline-branch-join {
		grid-row: var(--tl-f0);
		grid-column: 2 / var(--tl-l1);
		margin-top: calc(var(--tl-dot-size) + var(--tl-branch-gap));
		margin-bottom: var(--tl-branch-gap);
		min-height: calc(var(--tl-dot-size) * 1.75);
	}

	.timeline-horizontal .timeline-branch-join {
		grid-column: var(--tl-c);
		grid-row: 2 / var(--tl-l1);
		margin-left: var(--tl-branch-gap);
		margin-right: var(--tl-branch-gap);
	}

	/* Spacer rows have no dot: the curve fills them, edge to edge */
	.timeline-vertical .timeline-branch-spacer {
		margin-top: 0;
	}

	.timeline-horizontal .timeline-branch-spacer {
		margin-left: 0;
		min-width: calc(var(--tl-dot-size) * 1.5);
	}

	.timeline-connector-dashed .timeline-branch-join svg,
	.timeline-connector-mixed .timeline-branch-join:not(.timeline-branch-on) svg {
		stroke-dasharray: var(--tl-dash);
	}
</style>
