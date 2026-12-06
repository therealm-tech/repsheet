import type { BlockKind } from "@/lib/api/schemas";
import { daysBetween, formatMonthOfDay, parseDay, toDay } from "@/lib/dates";
import { formatNumber } from "@/lib/units";

const W = 320;
const H = 150;
const PAD = { top: 12, right: 14, bottom: 22 };
/** Room a month label needs on either side of its tick. */
const LABEL_HALF_WIDTH = 14;
const MAX_MONTH_LABELS = 4;

export interface ChartPoint {
	id: string;
	date: string;
	kind: BlockKind;
	value: number;
}

function niceTicks(min: number, max: number): number[] {
	if (min === max) {
		return [min];
	}
	const raw = (max - min) / 3;
	const magnitude = 10 ** Math.floor(Math.log10(raw));
	const step =
		[1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
	const ticks: number[] = [];
	for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) {
		ticks.push(Math.round(t * 100) / 100);
	}
	return ticks;
}

/** The first day of every month after `from`'s, up to `to`. */
function monthStarts(from: string, to: string): string[] {
	const start = parseDay(from);
	const end = parseDay(to);
	const starts: string[] = [];
	for (
		let d = new Date(start.getFullYear(), start.getMonth() + 1, 1);
		d <= end;
		d = new Date(d.getFullYear(), d.getMonth() + 1, 1)
	) {
		starts.push(toDay(d));
	}
	return starts;
}

function circle(x: number, y: number, r: number): string {
	return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
}

function diamond(x: number, y: number, r: number): string {
	return `M${x},${y - r}L${x + r},${y}L${x},${y + r}L${x - r},${y}Z`;
}

/**
 * Performances over real time: the simple blocks as a line, supersets and
 * circuits as markers of their own, never joined to it. Points come oldest
 * first; the selected one is ringed.
 */
export function ProgressChart({
	points,
	selectedId,
	label,
}: {
	points: ChartPoint[];
	selectedId: string | null;
	label: string;
}) {
	const first = points[0];
	const last = points[points.length - 1];
	if (!first || !last) {
		return null;
	}
	const values = points.map((p) => p.value);
	const rawMin = Math.min(...values);
	const rawMax = Math.max(...values);
	const spread = rawMax - rawMin || Math.max(1, rawMax * 0.1);
	const min = rawMin - spread * 0.15;
	const max = rawMax + spread * 0.15;
	const ticks = niceTicks(rawMin, rawMax).map((value) => ({
		value,
		text: formatNumber(value),
	}));
	// The value gutter widens with its longest label, so "12 500" stays inside the drawing.
	const left = Math.max(
		28,
		10 + 7 * Math.max(...ticks.map((t) => t.text.length)),
	);
	const innerW = W - left - PAD.right;
	const innerH = H - PAD.top - PAD.bottom;
	const bottom = PAD.top + innerH;
	const span = daysBetween(first.date, last.date);
	const x = (date: string) =>
		left +
		(span === 0 ? innerW / 2 : (daysBetween(first.date, date) / span) * innerW);
	const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * innerH;

	const months = monthStarts(first.date, last.date);
	const step = Math.ceil(months.length / MAX_MONTH_LABELS);
	const severalYears = first.date.slice(0, 4) !== last.date.slice(0, 4);
	const monthTicks =
		months.length === 0
			? [{ day: first.date, x: x(first.date), tick: false }]
			: months
					.filter((_, i) => i % step === 0)
					.map((day) => ({ day, x: x(day), tick: true }));

	const simple = points.filter((p) => p.kind === "simple");
	const line = simple.map((p) => `${x(p.date)},${y(p.value)}`).join(" ");
	const firstSimple = simple[0];
	const lastSimple = simple[simple.length - 1];
	const selected = points.find((p) => p.id === selectedId);

	return (
		<svg
			className="chart"
			viewBox={`0 0 ${W} ${H}`}
			role="img"
			aria-label={label}
		>
			{ticks.map((tick) => (
				<g key={tick.value}>
					<line
						x1={left}
						x2={W - PAD.right}
						y1={y(tick.value)}
						y2={y(tick.value)}
						className="chart-grid"
					/>
					<text
						x={left - 6}
						y={y(tick.value) + 3}
						textAnchor="end"
						className="chart-label"
					>
						{tick.text}
					</text>
				</g>
			))}
			{monthTicks.map((m) => (
				<g key={m.day}>
					{m.tick ? (
						<line
							x1={m.x}
							x2={m.x}
							y1={bottom}
							y2={bottom + 4}
							className="chart-grid"
						/>
					) : null}
					<text
						x={Math.min(
							Math.max(m.x, left + LABEL_HALF_WIDTH),
							W - PAD.right - LABEL_HALF_WIDTH,
						)}
						y={H - 4}
						textAnchor="middle"
						className="chart-label"
					>
						{severalYears && m.day.slice(5, 7) === "01"
							? m.day.slice(0, 4)
							: formatMonthOfDay(m.day)}
					</text>
				</g>
			))}
			{selected ? (
				<line
					x1={x(selected.date)}
					x2={x(selected.date)}
					y1={PAD.top}
					y2={bottom}
					className="chart-guide"
				/>
			) : null}
			{firstSimple && lastSimple && simple.length > 1 ? (
				<>
					<polygon
						points={`${x(firstSimple.date)},${bottom} ${line} ${x(lastSimple.date)},${bottom}`}
						className="chart-area"
					/>
					<polyline points={line} className="chart-line" />
				</>
			) : null}
			<path
				d={simple.map((p) => circle(x(p.date), y(p.value), 3)).join("")}
				className="chart-dot"
			/>
			<path
				d={points
					.filter((p) => p.kind === "superset")
					.map((p) => diamond(x(p.date), y(p.value), 6))
					.join("")}
				className="chart-superset"
			/>
			<path
				d={points
					.filter((p) => p.kind === "circuit")
					.map((p) => circle(x(p.date), y(p.value), 5))
					.join("")}
				className="chart-circuit"
			/>
			{selected ? (
				<circle
					cx={x(selected.date)}
					cy={y(selected.value)}
					r="8"
					className="chart-ring"
					data-testid="chart-selection"
				/>
			) : null}
		</svg>
	);
}

/** The key to the chart's marks, one entry per block kind it shows. */
export function ChartLegend({
	kinds,
}: {
	kinds: { kind: BlockKind; label: string }[];
}) {
	return (
		<ul className="chart-legend">
			{kinds.map(({ kind, label }) => (
				<li key={kind} className="chart-key">
					<svg width="16" height="10" aria-hidden="true">
						{kind === "simple" ? (
							<line x1="0" x2="16" y1="5" y2="5" className="chart-line" />
						) : kind === "superset" ? (
							<path d={diamond(8, 5, 4)} className="chart-superset" />
						) : (
							<path d={circle(8, 5, 3.5)} className="chart-circuit" />
						)}
					</svg>
					{label}
				</li>
			))}
		</ul>
	);
}
