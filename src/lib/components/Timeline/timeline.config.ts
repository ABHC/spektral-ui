export const TIMELINE_KEY = Symbol('timeline');

export type TimelineVariant = 'flat' | 'outlined' | 'ghost';
export type TimelinePalette = 'accent' | 'neutral' | 'error' | 'warning' | 'success' | 'info';
export type TimelineSize = 'sm' | 'md' | 'lg';
export type TimelineElevation = 'none' | 'subtle' | 'hard';
export type TimelineOrientation = 'vertical' | 'horizontal';
export type TimelineConnectorStyle = 'solid' | 'dashed' | 'mixed' | 'none';
export type TimelineBranchLink = 'stop' | 'merge';

// Lane 0 is the main line; branches use lanes 1..MAX_LANES-1. Fixed so the
// grid template is known before children render (SSR-safe), unused lanes
// collapse to zero width.
export const TIMELINE_MAX_LANES = 4;

export interface TimelineEntry {
	readonly lane: number;
	readonly start: TimelineBranchLink | undefined;
	readonly end: TimelineBranchLink | undefined;
}

// A branch opening at the very first item with end="merge" has no row
// above to fork from: an empty spacer row is inserted on top of the grid.
export function hasTopSpacer(entries: TimelineEntry[]): boolean {
	const first = entries[0];
	return first !== undefined && first.lane > 0 && first.end === 'merge';
}

export interface TimelineContext {
	register: (entry: TimelineEntry) => number;
	readonly palette: TimelinePalette;
	readonly completed: number;
	readonly orientation: TimelineOrientation;
	readonly connector: TimelineConnectorStyle;
	readonly reverse: boolean;
	readonly total: number;
	readonly row_offset: number;
}

// Branch layout ----------------------------------------------------------

// Where a line starts/ends inside its first/last row. 'dot' = right after
// the dot, 'gap' = just before the next row's dot, 'dot_level' = level of
// 'dot' reached from above, 'join_out' = from a merge point to the row end.
export type TimelineLineStart = 'dot' | 'top' | 'join_out';
export type TimelineLineEnd = 'gap' | 'end' | 'dot_level';

// Rows are item indices; -1 and n are the top/bottom spacer rows.
export interface TimelineLine {
	lane: number;
	from: number;
	to: number;
	start: TimelineLineStart;
	end: TimelineLineEnd;
	on: boolean;
}

// Curve inside `row`, between lane 0 and `lane`. fork: from lane 0 down to
// the branch's first dot. merge: from the branch's last dot down to lane 0.
export interface TimelineJoin {
	kind: 'fork' | 'merge';
	row: number;
	lane: number;
	spacer: boolean;
	on: boolean;
}

export interface TimelineBranchLayout {
	lines: TimelineLine[];
	joins: TimelineJoin[];
	offset: number;
}

/*
    Builds every line of a branched timeline from the ordered entries (DOM
    order, top to bottom). Lit rule (same as the flat timeline): a piece is
    lit iff both items it links are lit.
    A branch run = consecutive items of a lane. Named for newest-first reading:
    `end` on an item opens a new run (its top), `start` closes the current one
    (its bottom). end="merge" links the top to lane 0 (default when there is
    an item above), start="merge" links the bottom to lane 0 (default "stop").
*/
export function buildBranchLayout(
	entries: TimelineEntry[],
	is_on: (i: number) => boolean
): TimelineBranchLayout | null {
	const n = entries.length;
	if (!entries.some((e) => e.lane > 0)) return null;

	const mains = entries.flatMap((e, i) => (e.lane === 0 ? [i] : []));
	const prev_main = (r: number) => mains.findLast((m) => m <= r);
	const next_main = (r: number) => mains.find((m) => m > r);
	// A main segment a→b covers rows a..b-1
	const covered = (r: number) => prev_main(r) !== undefined && next_main(r) !== undefined;
	const lit_with = (i: number, target: number | undefined) =>
		is_on(i) && (target === undefined || is_on(target));

	const lines: TimelineLine[] = [];
	const joins: TimelineJoin[] = [];
	const line = (l: Omit<TimelineLine, 'lane'> & { lane?: number }) => lines.push({ lane: 0, ...l });

	for (let k = 0; k + 1 < mains.length; k++) {
		const a = mains[k];
		const b = mains[k + 1];
		line({ from: a, to: b - 1, start: 'dot', end: 'gap', on: is_on(a) && is_on(b) });
	}

	type Run = { items: number[]; top: TimelineBranchLink | undefined; bottom: TimelineBranchLink };

	for (let lane = 1; lane < TIMELINE_MAX_LANES; lane++) {
		const runs: Run[] = [];
		let current: Run | null = null;

		for (let i = 0; i < n; i++) {
			const e = entries[i];
			if (e.lane !== lane) continue;
			if (!current || e.end !== undefined) {
				current = { items: [], top: e.end, bottom: 'stop' };
				runs.push(current);
			}
			current.items.push(i);
			if (e.start !== undefined) {
				current.bottom = e.start;
				current = null;
			}
		}

		for (const run of runs) {
			const { items } = run;
			for (let k = 0; k + 1 < items.length; k++) {
				const a = items[k];
				const b = items[k + 1];
				line({ lane, from: a, to: b - 1, start: 'dot', end: 'gap', on: is_on(a) && is_on(b) });
			}

			const f = items[0];
			const t = items[items.length - 1];

			if ((run.top ?? (f > 0 ? 'merge' : 'stop')) === 'merge') {
				if (f === 0) {
					// Top spacer: lane 0 comes from the timeline edge
					const after = next_main(-1);
					const on = lit_with(f, after);
					joins.push({ kind: 'fork', row: -1, lane, spacer: true, on });
					if (after !== undefined) line({ from: -1, to: after - 1, start: 'top', end: 'gap', on });
				} else {
					const row = f - 1;
					const before = prev_main(row);
					const after = next_main(row);
					const on = lit_with(f, before ?? after);
					joins.push({ kind: 'fork', row, lane, spacer: false, on });

					// Lane 0 must reach the fork point when no main segment passes it
					if (!covered(row)) {
						if (before !== undefined && before < row) {
							line({ from: before, to: row - 1, start: 'dot', end: 'end', on });
							line({ from: row, to: row, start: 'top', end: 'dot_level', on });
						} else if (before === undefined && after !== undefined) {
							line({ from: row, to: after - 1, start: 'dot', end: 'gap', on });
						}
					}
				}
			}

			if (run.bottom === 'merge') {
				const before = prev_main(t);
				const after = next_main(t);
				const on = lit_with(t, after ?? before);

				if (t === n - 1) {
					// Bottom spacer: lane 0 runs to the timeline edge
					line({ lane, from: t, to: t, start: 'dot', end: 'end', on });
					joins.push({ kind: 'merge', row: n, lane, spacer: true, on });
					if (before !== undefined) line({ from: before, to: n, start: 'dot', end: 'gap', on });
				} else {
					joins.push({ kind: 'merge', row: t, lane, spacer: false, on });

					if (!covered(t)) {
						if (after !== undefined && after > t + 1) {
							line({ from: t, to: t, start: 'join_out', end: 'end', on });
							line({ from: t + 1, to: after - 1, start: 'top', end: 'gap', on });
						} else if (after === undefined && before !== undefined) {
							line({ from: before, to: t, start: 'dot', end: 'gap', on });
						}
					}
				}
			}
		}
	}

	return { lines, joins, offset: hasTopSpacer(entries) ? 1 : 0 };
}

export interface TimelineConfig {
	variant: TimelineVariant;
	palette: TimelinePalette;
	size: TimelineSize;
	elevation: TimelineElevation;
	rounded: boolean;
	orientation: TimelineOrientation;
	connector: TimelineConnectorStyle;
	completed: number;
	reverse: boolean;
}

export const defaultTimelineConfig: TimelineConfig = {
	variant: 'ghost',
	palette: 'accent',
	size: 'md',
	elevation: 'none',
	rounded: false,
	orientation: 'vertical',
	connector: 'solid',
	completed: 0,
	reverse: false
};

export const timelineConfig = {
	base: 'timeline',

	variants: {
		variant: {
			flat: 'timeline-flat',
			outlined: 'timeline-outlined',
			ghost: 'timeline-ghost'
		},
		palette: {
			accent: 'timeline-palette-accent',
			neutral: 'timeline-palette-neutral',
			error: 'timeline-palette-error',
			warning: 'timeline-palette-warning',
			success: 'timeline-palette-success',
			info: 'timeline-palette-info'
		},
		size: {
			sm: 'timeline-sm',
			md: 'timeline-md',
			lg: 'timeline-lg'
		},
		elevation: {
			none: 'timeline-elevation-none',
			subtle: 'timeline-elevation-subtle',
			hard: 'timeline-elevation-hard'
		},
		orientation: {
			vertical: 'timeline-vertical',
			horizontal: 'timeline-horizontal'
		},
		connector: {
			solid: 'timeline-connector-solid',
			dashed: 'timeline-connector-dashed',
			mixed: 'timeline-connector-mixed',
			none: 'timeline-connector-none'
		},
		rounded: {
			true: 'timeline-rounded'
		}
	}
};
