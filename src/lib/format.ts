const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"]

const unitOf = (n: number, base = 1024) => Math.min(Math.floor(Math.log(n) / Math.log(base)), UNITS.length - 1)

/**
 * How the node's provider counts a GB (the hub's `traffic_base`): 1000 for one
 * counting in thousands, else 1024, which is also what a hub predating the field
 * means. Only the node's own traffic is written in it; rates, memory and disk,
 * and totals across nodes stay 1024-based.
 */
export const baseOf = (node: { traffic_base?: number }) => (node.traffic_base === 1000 ? 1000 : 1024)

/**
 * 1024-based, as VPS dashboards and `df` report bytes, but labelled MB/GB the way
 * `df -h` and hosting plans write them: no plan is sold as "1000 GiB", and the two
 * extra letters push the memory and traffic lines past their column. `base` 1000
 * writes a node's traffic the way a provider counting in thousands does (`baseOf`).
 *
 * Three significant digits by default; a pair sharing a unit gets two decimals
 * through pair() below.
 */
export function bytes(n: number, digits?: number, base = 1024): string {
  // `< 1` rather than `< 0`: a fraction of a byte puts `unitOf` at -1 and prints
  // "512 undefined".
  if (!n || n < 1) return "0 B"
  const i = unitOf(n, base)
  const v = n / base ** i
  return `${v.toFixed(i === 0 ? 0 : (digits ?? (v >= 100 ? 0 : v >= 10 ? 1 : 2)))} ${UNITS[i]}`
}

/**
 * A "used / total" pair. Sharing a unit means writing it once, and the
 * characters saved go to two decimals: "1.23 / 3.82 GB" rather than
 * "1.23 GB / 3.82 GB". A pair spanning two units has nothing to save and falls
 * back to bytes().
 */
export function pair(used: number, total: number, base = 1024): string {
  if (used > 0 && total > 0 && unitOf(used, base) === unitOf(total, base)) {
    const i = unitOf(total, base)
    const f = (n: number) => (n / base ** i).toFixed(i === 0 ? 0 : 2)
    return `${f(used)} / ${f(total)} ${UNITS[i]}`
  }
  return `${bytes(used, undefined, base)} / ${bytes(total, undefined, base)}`
}

/**
 * Axis ticks. Whole units are too coarse for a narrow band -- a disk at 3.2 GB
 * would draw 3 GB, 2 GB, 2 GB, 811 MB, 0 B, repeating a label -- so ticks under
 * three digits keep one decimal. Above that the next tick is a whole unit away
 * and the label must stay within the axis.
 */
export function axisBytes(v: number): string {
  if (!v || v < 0) return "0 B"
  return bytes(v, v / 1024 ** unitOf(v) >= 100 ? 0 : 1).replace(".0 ", " ")
}

export function rate(n: number): string {
  return `${bytes(n, 1)}/s`
}

/**
 * The table's form: one letter of unit and no trailing zeros, so a column holds
 * "4.91K | 626B" in the width `bytes` spends on one side.
 */
export function compact(n: number, base = 1024): string {
  if (!n || n < 1) return "0B"
  const i = unitOf(n, base)
  const v = n / base ** i
  return `${Number(v.toFixed(i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2))}${UNITS[i][0]}`
}

// Names that lead with more than one word of their own, which the first word
// alone would leave unrecognisable ("Red 9.4").
const ALIASES: [RegExp, string][] = [[/^Red Hat Enterprise Linux\b/, "RHEL"]]
const GENERIC = new Set(["gnu/linux", "linux"])

/**
 * Distribution and major version only: "Debian GNU/Linux 13 (trixie)" is
 * "Debian 13". The name is the first word before the version that is not
 * "Linux", so "Linux Mint 21.3" reads "Mint 21.3"; one word keeps the column
 * narrow. The version starts a word, optionally after a "v" as in "v3.20" or
 * Kylin's "V10", so the 4 of "4MLinux" is not taken for one.
 */
export function distro(os: string): string {
  const named = ALIASES.reduce((s, [from, to]) => s.replace(from, to), os.trim())
  const version = named.match(/(?:^|\s)v?(\d+(?:\.\d+)?)\b/i)
  const before = version ? named.slice(0, version.index) : named
  const name =
    before
      .replace(/\([^)]*\)/g, " ")
      .split(/\s+/)
      .find((w) => w && !GENERIC.has(w.toLowerCase())) ?? named.split(/\s+/)[0]
  return version ? `${name} ${version[1]}` : name
}

/** Whole days once past one, a running clock below it. */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s >= 86400) return `${Math.floor(s / 86400)} 天`
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/**
 * The month's usage counted the way the node's plan meters it. The hub computes
 * it; the switch below serves only a hub from before `month_used`.
 */
export function monthUsage(node: { month_rx: number; month_tx: number; month_used?: number; traffic_mode: string }): number {
  if (typeof node.month_used === "number") return node.month_used
  const { month_rx: rx, month_tx: tx } = node
  switch (node.traffic_mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    default:
      return rx + tx
  }
}

/** Not capped: traffic past its quota reads as 212%, while the bar stops full. */
export function percent(used: number, total: number): number {
  return total > 0 ? (used / total) * 100 : 0
}

export function uptime(seconds: number): string {
  if (!seconds) return "—"
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return d > 0 ? `${d} 天 ${h} 小时` : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分`
}

/** Whole days until a date, negative once it has passed. */
export function daysUntil(date?: string | null): number | null {
  if (!date) return null
  const target = new Date(`${date}T00:00:00`).getTime()
  if (Number.isNaN(target)) return null
  return Math.ceil((target - Date.now()) / 86400000)
}

/**
 * Days until the node expires, as the hub counts them: it renews an online node
 * by its own calendar, and counting on the visitor's would show the node expired
 * for hours before that. `daysUntil` serves only a hub from before `expires_in`.
 */
export function expiresIn(node: { expires_at: string | null; expires_in?: number | null }): number | null {
  return node.expires_in !== undefined ? node.expires_in : daysUntil(node.expires_at)
}

/**
 * No expiry and no traffic cap are both rendered as the absence of a ceiling.
 * U+221E rather than the emoji, which arrives as a coloured tile from whatever
 * font the visitor has; this inherits the text colour and size.
 */
export const FOREVER = "∞"

const MONEY = new Map<string, Intl.NumberFormat>()

/**
 * A price as zh-CN writes it: ¥12.00, US$12.00, HK$12.00, JP¥1,200, and the code
 * ahead of the amount where the locale has no symbol, as in SGD 12.00. The
 * locale is fixed so the figure does not vary with the browser's language, and
 * so JPY reads JP¥, apart from CNY. Fractions stop at two places, the precision
 * the price is entered in, not at the currency's minor unit: rounding to whole
 * yen would show a price of 0.4 as JP¥0. A formatter costs about 100 µs to
 * build, hence one per currency.
 */
export function money(amount: number, currency: string): string {
  try {
    let format = MONEY.get(currency)
    if (!format) {
      format = new Intl.NumberFormat("zh-CN", { style: "currency", currency, maximumFractionDigits: 2 })
      MONEY.set(currency, format)
    }
    return format.format(amount)
  } catch {
    // Intl throws on anything but three letters, which hubs before 1.3.1 stored
    // unchecked when written through the API.
    return `${currency} ${amount.toFixed(2)}`.trim()
  }
}

// Hub 1.3.0 and earlier store only these names; later hubs store any other
// length as `<n>m`.
const NAMED_CYCLES: Record<string, number> = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12, biennial: 24, triennial: 36 }
const CYCLE_WORDS: Record<number, string> = { 1: "月付", 3: "季付", 6: "半年付", 12: "年付" }

/** How a billing cycle reads: 月付, 5 年付, 18 个月付, 一次性. */
export function cycle(billing: string): string {
  if (billing === "once") return "一次性"
  const months = NAMED_CYCLES[billing] ?? Number(/^(\d+)m$/.exec(billing)?.[1])
  if (!months) return billing
  return CYCLE_WORDS[months] ?? (months % 12 ? `${months} 个月付` : `${months / 12} 年付`)
}

// Built once: recharts calls a tickFormatter for every sample when laying out an
// axis rather than once per tick drawn, and an Intl formatter constructed per call
// would be the largest single cost on the detail page -- 348 ms of a 1531 ms
// click-to-chart. The zone resolves once, which only an OS timezone change under
// an open tab would notice.
//
// They take epoch milliseconds, as Date does. The hub answers in seconds, which
// the charts convert as the rows arrive.
const HHMM = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" })

const MDHHMM = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
})

const MMDD = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" })

/**
 * Axis ticks for a window `hours` wide. Beyond a day a bare "14:00" recurs each
 * midnight and the axis no longer indicates which day it refers to.
 */
export function clockFor(hours: number): (ms: number) => string {
  return hours <= 24 ? HHMM.format : MDHHMM.format
}

/**
 * The label format for an axis carrying `ticks` over a window `hours` wide: the
 * date alone once every tick is a local midnight, where "00:00" beside each
 * would say nothing, and `clockFor` otherwise. Decided by the ticks rather than
 * the window, as `timeTicks` places them on midnight only once its step reaches
 * a day.
 */
export function tickClock(ticks: number[], hours: number): (ms: number) => string {
  const midnight = (t: number) => new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0
  return ticks.length > 0 && ticks.every(midnight) ? MMDD.format : clockFor(hours)
}

// Round chart windows, in hours: up to a week they are drawn from minute rows,
// past it from the hub's hourly tier.
const WINDOWS = [1, 6, 24, 168, 720, 2160]

/**
 * The chart windows offered for a hub keeping `days` of history, which `/api/me`
 * reports as `history_days`: the round windows shorter than it, then the whole
 * of it. A window past it would be narrowed by the hub without saying so, and
 * drawn under a label claiming more than it holds. A round window the whole
 * exceeds by less than a quarter is left out, as it would sit beside a tab of
 * nearly the same width: 30 and 31 days, 90 and 92.
 */
export function windows(days: number): { hours: number; label: string }[] {
  const whole = Math.max(1, Math.floor(days)) * 24
  return [...WINDOWS.filter((h) => h * 1.25 <= whole), whole].map((hours) => ({
    hours,
    label: hours < 24 ? `${hours} 小时` : hours === 8760 ? "1 年" : `${hours / 24} 天`,
  }))
}

/**
 * Distro and CPU names as vendors write them carry mostly redundant text: a
 * codename in brackets, "GNU/Linux", "(R)", a core count already printed
 * separately. Stripping it is what makes the line fit.
 */
export function osName(name: string): string {
  return name.replace("GNU/Linux ", "").replace(/\s*\([^)]*\)\s*$/, "")
}

export function cpuName(name: string): string {
  return name
    .replace(/\((R|TM|r|tm)\)/g, "")
    .replace(/\s+(CPU|Processor)\b/g, "")
    .replace(/\s+\d+-Core\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

// Ticks on round clock values across `[from, to]`, in epoch milliseconds.
//
// recharts selects ticks by "nice number" on the raw value, which on a timestamp
// yields 05:14 and 10:22 where a chart requires 06:00 and 12:00; it never uses a
// time scale's own ticks, whatever `scale` specifies. The axis is therefore given
// the list explicitly: the smallest step from the ladder keeping the count under
// `count`, phased on local midnight so a daily tick lands on the day even in a
// zone offset by 30 or 45 minutes. Past what two weeks can cover, on the first of
// a month: months differ in length, so no fixed step lands on one.
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080, 20160].map((m) => m * 60_000)
const TICK_MONTHS = [1, 2, 3, 6, 12]

export function timeTicks(from: number, to: number, count = 8): number[] {
  const step = TICK_STEPS.find((s) => (to - from) / s <= count)
  if (step === undefined) return monthTicks(from, to, count)
  const zone = new Date(from).getTimezoneOffset() * 60_000
  const ticks: number[] = []
  for (let t = Math.ceil((from - zone) / step) * step + zone; t <= to; t += step) {
    // Past a daylight-saving change a step of days lands an hour off midnight,
    // so each such tick is set back on the nearest one.
    const tick = step < 86_400_000 ? t : new Date(t + 43_200_000).setHours(0, 0, 0, 0)
    if (tick <= to) ticks.push(tick)
  }
  return ticks
}

// The first of every `every`th month within `[from, to]`, on months divisible
// by `every` so a quarterly axis reads January, April, July.
function monthTicks(from: number, to: number, count: number): number[] {
  const start = new Date(from)
  const every = TICK_MONTHS.find((k) => (to - from) / (k * 30 * 86_400_000) <= count) ?? 12
  let month = start.getFullYear() * 12 + start.getMonth()
  if (new Date(start.getFullYear(), start.getMonth(), 1).getTime() < from) month++
  const ticks: number[] = []
  for (month = Math.ceil(month / every) * every; ; month += every) {
    const t = new Date(Math.floor(month / 12), month % 12, 1).getTime()
    if (t > to) return ticks
    ticks.push(t)
  }
}

/**
 * A zero-anchored axis top for a utilisation percentage, which has no capacity
 * to measure against.
 *
 * Derived from the gridline rather than the reverse -- the smallest round step
 * whose fourth multiple clears the data. Chosen the other way, the top is round
 * while the four gridlines beneath it are not: a ceiling of 75% draws lines at
 * 18.75 and 56.25.
 *
 * `floor` keeps an idle machine looking idle: tracked exactly, a host that never
 * exceeds 0.4% CPU would get an axis of 0-0.4 and render every scheduler blip as
 * a peak.
 */
export function axisTop(max: number, floor: number, cap: number): number {
  const target = Math.min(cap, Math.max(max, floor)) / 4
  const scale = 10 ** Math.floor(Math.log10(target))
  return Math.min(cap, LADDER.find((m) => m * scale >= target)! * scale * 4)
}

/** Round multipliers spanning a decade, so `axisTop` always finds one. */
const LADDER = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]

/**
 * The gridlines for a zero-anchored axis: the top and the three quarters beneath
 * it.
 *
 * Specified explicitly rather than left to recharts, which selects "nice" decimal
 * values whatever domain it is given -- a top of 30 MiB returns 7.6, 15.3, 22.9,
 * 30, neither quarters nor round in the unit they are printed in.
 */
export function quarters(top: number): number[] {
  return [0, 0.25, 0.5, 0.75, 1].map((f) => top * f)
}

/**
 * `rows` with an empty row in each gap over twice their usual spacing, where a
 * chart breaks its line rather than drawing a straight one across a stretch with
 * no samples -- a day offline would read as a day of steady load. The usual
 * spacing is the median gap rather than the hub's bucket: an agent reporting
 * every few minutes leaves a row only every few buckets.
 */
export function withGaps<T extends { ts: number }>(rows: T[]): (T | { ts: number })[] {
  const gaps = rows.slice(1).map((r, i) => r.ts - rows[i].ts).sort((a, b) => a - b)
  // The lower median: of two gaps, the shorter is the spacing and the longer
  // the one in question.
  const usual = gaps[(gaps.length - 1) >> 1]
  return rows.flatMap((r, i) =>
    i > 0 && r.ts - rows[i - 1].ts > 2 * usual ? [{ ts: (r.ts + rows[i - 1].ts) / 2 }, r] : [r],
  )
}

/**
 * The rungs of a logarithmic byte axis: 1, 10 and 100 of each binary unit, so
 * every gridline prints as a round label -- 100 B, 1 KB, 10 KB, 100 KB, 1 MB.
 * Adjacent rungs are 10 apart, or 10.24 across a unit, which draws as even.
 */
const rung = (i: number) => 1024 ** Math.floor(i / 3) * 10 ** (i % 3)

/** The rung of `RATE_FLOOR`. */
const FLOOR = 3

/**
 * The lowest rate drawn, 1 KB/s, since a log axis has no zero. An agent's own
 * reports run below it, 0.2 to 0.7 KB/s each way across nine nodes over a week,
 * so a node doing nothing else lies along the floor rather than drawing that
 * traffic, magnified, as activity.
 */
export const RATE_FLOOR = rung(FLOOR)

/**
 * A logarithmic axis for transfer rates, from the rung at or below `low` to the
 * rung at or above `high`, and no lower than `RATE_FLOOR`.
 *
 * At most six labels, counted down from the top, which is the one that says how
 * far the axis reaches. Six label every rung from the floor to 100 MB/s, the
 * bursts of a gigabit port, so an idle line lies on a labelled gridline; on a
 * panel 120 px tall they sit 24 px apart. Wider spans take every other rung:
 * 1 KB/s to 1 GB/s is seven, and a label on each would sit 20 px from the next.
 */
export function rateAxis(low: number, high: number): { domain: [number, number]; ticks: number[] } {
  let bottom = FLOOR
  while (rung(bottom + 1) <= Math.min(low, high)) bottom++
  let top = bottom + 1
  while (rung(top) < high) top++
  const step = Math.ceil((top - bottom) / 5)
  const ticks: number[] = []
  for (let i = top; i >= bottom; i -= step) ticks.unshift(rung(i))
  return { domain: [rung(bottom), rung(top)], ticks }
}

/**
 * A latency axis over `low` to `high` milliseconds: ticks at multiples of 1, 2
 * or 5 times a power of ten, the finest step that spans the range in at most six,
 * and the ends on a tick. recharts divides the range into four whatever that
 * gives, labelling 65, 130 and 195 ms. On the shortest plot, about 160 px on a
 * phone, six steps sit 27 px apart.
 */
export function latencyAxis(low: number, high: number): { domain: [number, number]; ticks: number[] } {
  // A line that never moves is given a millisecond either side.
  if (low === high) [low, high] = [Math.max(0, low - 1), high + 1]
  let step = 1
  for (let i = 0; Math.ceil(high / step) - Math.floor(low / step) > 6; i++) step = [2, 5, 10][i % 3] * 10 ** Math.floor(i / 3)
  const [first, last] = [Math.floor(low / step), Math.ceil(high / step)]
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step)
  return { domain: [ticks[0], ticks[ticks.length - 1]], ticks }
}

/**
 * Hampel filter (Hampel 1974; MATLAB ships it as `hampel`). A sample more than
 * `sigmas` robust deviations from the median of its window is replaced by that
 * median, while everything else passes through unchanged, which is what
 * separates it from a rolling median or a moving average: a period that is
 * genuinely slow keeps its height, since its own neighbours are slow too.
 *
 * Both tails are rejected, not only the slow one. A single bucket that answered
 * far faster than its neighbours stretches an auto-fitted axis exactly as a slow
 * one does -- measured on a day of two probes, one such bucket took the axis from
 * 150-480 ms out to 0-600 ms -- and this filter is what a reader turns on to see
 * the trend rather than the extremes. The unfiltered view is one click away.
 *
 * 1.4826 rescales the median absolute deviation to a standard deviation for
 * normally distributed data; 3 sigma is the conventional cut.
 *
 * The deviation is floored at one millisecond, the resolution round trips are
 * stored in. Unfloored, a window whose samples mostly repeat one value -- which
 * is what a steady route looks like at that resolution -- has a deviation of
 * exactly 0, and the test then either rejects nothing or rejects every sample
 * that is not the median, depending on which way the comparison is written. Both
 * fail on the very chart this exists for: a flat line with one 2 s bucket in it.
 * The floor puts the cut at 4.5 ms for a line that does not move.
 *
 * A null is a timeout rather than a high reading, so it is neither replaced nor
 * counted: each side of the window takes its nearest answers, from at most twice
 * as many buckets. Limited to its own buckets, a spike among timeouts would be
 * left with one or two neighbours, too few to outvote it. Without a limit the
 * window would span any length of time, and three slow answers spread over ten
 * minutes of heavy loss would be replaced as one spike.
 *
 * With answers missing, the few within a genuine rise can be outvoted by those
 * around it. An outlier therefore stands when three or more answers at its level
 * span more than half the window, the length at which a rise is kept when nothing
 * times out.
 *
 * Where the level shifts, the window straddles both levels and its deviation is
 * the height of the step, which would hide a spike standing on the edge: 247 ms
 * between a stretch at 190 and one at 150. A sample is therefore also compared
 * with each side alone, and replaced when it lies beyond both in the same
 * direction by three times the furthest either side strays from its own median.
 * The furthest rather than the median deviation, since a side is three samples
 * at the usual window: on plain noise the median would replace 13% of samples
 * against the 4.8% of the filter alone, the furthest 4.9%. The step itself lies
 * between the two sides and stays.
 */
export function despike(values: (number | null)[], window = 7, sigmas = 3): (number | null)[] {
  const half = window >> 1
  const reach = 2 * half
  const side = (from: number, step: 1 | -1) => {
    const found: number[] = []
    for (let k = 1; k <= reach && found.length < half; k++) {
      const v = values[from + k * step]
      if (v != null) found.push(v)
    }
    return found
  }
  // Whether the answers around `from`, up to the first that lies nearer to `mid`
  // than to it, last long enough to be a rise. Three at the least, or two spikes
  // with timeouts between them would count as one.
  const rise = (from: number, v: number, mid: number) => {
    let count = 1
    const ends = [-1, 1].map((step) => {
      let end = 0
      for (let k = 1; k <= reach; k++) {
        const n = values[from + k * step]
        if (n == null) continue
        if (Math.abs(n - v) >= Math.abs(n - mid)) break
        end = k
        count++
      }
      return end
    })
    return count >= 3 && ends[0] + 1 + ends[1] > half
  }
  // ponytail: the window is re-collected per sample. A day of one probe is 1,438
  // of them; a rolling structure would only pay off on a far longer window.
  return values.map((v, i) => {
    if (v === null) return v
    const before = side(i, -1)
    const after = side(i, 1)
    const near = [...before, v, ...after]
    const mid = median(near)
    const mad = Math.max(median(near.map((n) => Math.abs(n - mid))), 1)
    let spike = Math.abs(v - mid) > sigmas * 1.4826 * mad
    // Two samples can lie close together by chance: judged by them, a window of
    // five would replace 11% of plain noise against 7% without this comparison.
    if (!spike && half >= 3 && before.length === half && after.length === half) {
      const [a, b] = [median(before), median(after)]
      const stray = Math.max(...before.map((n) => Math.abs(n - a)), ...after.map((n) => Math.abs(n - b)), 1.4826)
      spike = Math.min(Math.abs(v - a), Math.abs(v - b)) > sigmas * stray && (v > a) === (v > b)
    }
    return spike && !rise(i, v, mid) ? mid : v
  })
}

/** The middle of a sorted copy, the mean of the middle pair for an even count. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const half = sorted.length >> 1
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/**
 * Seconds since the node last reported, as the hub counts them: subtracted on
 * the visitor's clock, a browser eight hours fast would show a node that
 * dropped a minute ago as offline for eight hours. The browser's clock serves
 * only a hub from before `last_seen_ago`.
 */
export function sinceSeen(node: { last_seen: number; last_seen_ago?: number | null }): number {
  if (node.last_seen_ago !== undefined) return node.last_seen_ago ?? 0
  return node.last_seen ? Date.now() / 1000 - node.last_seen : 0
}
