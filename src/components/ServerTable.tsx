import { lazy, Suspense, useEffect, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react"
import {
  siAlmalinux, siAlpinelinux, siArchlinux, siCentos, siDebian, siFedora, siLinux, siOpensuse, siRedhat,
  siRockylinux, siUbuntu, type SimpleIcon,
} from "simple-icons"

import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { groupsOf, type Node } from "@/lib/api"
import {
  baseOf, bytes, compact, cycle, distro, duration, expiresIn, FOREVER, money, monthUsage, osName, cpuName, pair,
  percent, rate, sinceSeen, uptime,
} from "@/lib/format"
import { Link } from "@/lib/route"
import { cn } from "@/lib/utils"

// Emitted as files and fetched on first use, so a page carries only the flags its
// nodes are in rather than all 271. vite.config.ts keeps the small ones from being
// inlined into the bundle as data URLs.
const FLAGS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("/node_modules/flag-icons/flags/4x3/*.svg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.match(/([\w-]+)\.svg$/)![1], url]),
)

const Latency = lazy(() => import("@/components/NodeDetail").then((m) => ({ default: m.Latency })))

/** A node that has reported once knows its shape; one that never connected has nothing to show. */
export function deployed(node: Node) {
  return node.cpu_cores > 0 || node.mem_total > 0
}

export function Dot({ node, className }: { node: Node; className?: string }) {
  return (
    <span
      title={node.online ? "在线" : deployed(node) ? "离线" : "未接入"}
      className={cn(
        "inline-block size-3 shrink-0 rounded-full align-middle",
        node.online ? "bg-(image:--dot-online)" : deployed(node) ? "bg-(image:--dot-offline)" : "bg-muted-foreground/40",
        className,
      )}
    />
  )
}

export function Flag({ code, className }: { code: string; className?: string }) {
  if (!code) return <span className="text-muted-foreground">—</span>
  const src = FLAGS[code.toLowerCase()]
  return (
    <span className={cn("inline-flex items-center justify-center gap-1", className)}>
      {src && <img src={src} alt="" className="h-3 w-4 shrink-0 rounded-[2px] object-cover ring-1 ring-foreground/10" />}
      <span className="@max-3xl:hidden">{code}</span>
    </span>
  )
}

// Matched against the whole release name, since "Red Hat Enterprise Linux" and
// "Raspbian GNU/Linux" do not lead with one word to key on. The distributions a
// VPS ships with; the rest take the penguin. Each logo costs 1-6 KB of entry
// bundle, the Raspberry Pi alone 12 KB, so the list stays at what hosts offer.
const DISTROS: [string, SimpleIcon][] = [
  ["debian", siDebian], ["raspbian", siDebian], ["ubuntu", siUbuntu], ["alpine", siAlpinelinux],
  ["centos", siCentos], ["rocky", siRockylinux], ["almalinux", siAlmalinux], ["red hat", siRedhat],
  ["fedora", siFedora], ["arch", siArchlinux], ["opensuse", siOpensuse],
]

/**
 * One choice of several, pressed while it is the one shown: the chart page's
 * window, the list's group. Tighter on a phone, so the seven windows of a year of
 * history fit one row of a 360px screen.
 */
export function Tab({ active, className, ...props }: ComponentProps<"button"> & { active: boolean }) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs whitespace-nowrap transition-colors sm:px-2.5",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
        className,
      )}
      {...props}
    />
  )
}

/**
 * The distribution's logo in its brand colour. Mixed toward white on the dark
 * theme, where AlmaLinux's black and CentOS's navy would otherwise vanish.
 */
function OsIcon({ os, className }: { os: string; className?: string }) {
  if (!os) return null
  const name = os.toLowerCase()
  const icon = DISTROS.find(([key]) => name.includes(key))?.[1] ?? siLinux
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      style={{ "--brand": `#${icon.hex}` } as CSSProperties}
      className={cn("size-3.5 shrink-0 fill-(--brand) dark:fill-[color-mix(in_oklab,var(--brand)_60%,white)]", className)}
    >
      <path d={icon.path} />
    </svg>
  )
}

/**
 * The label sits over both halves of the bar in the text colour, which is why the
 * fills are light in the light theme and dark in the dark one.
 */
function Bar({ pct, label }: { pct: number | null; label?: string }) {
  const v = pct === null ? 0 : Math.min(100, Math.max(0, pct))
  const tone = v >= 90 ? "bg-(image:--bar-danger)" : v >= 80 ? "bg-(image:--bar-warn)" : "bg-(image:--bar-ok)"
  return (
    <div className="relative h-5 overflow-hidden rounded bg-bar-track shadow-[inset_0_1px_2px_rgb(0_0_0/0.1)] @max-3xl:h-4">
      <div className={cn("h-full rounded-l-[3px] transition-[width] duration-500", tone)} style={{ width: `${v}%` }} />
      <span className="tabular-nums absolute inset-y-0 left-1.5 flex items-center text-[10px] leading-none text-bar-text @max-3xl:left-0.5 @max-3xl:text-[8px]">
        {label ?? (pct === null ? "—" : `${v.toFixed(1)}%`)}
      </span>
    </div>
  )
}

function Expiry({ node }: { node: Node }) {
  const days = expiresIn(node)
  if (days === null) return <span className="text-muted-foreground" title="永不到期">{FOREVER}</span>
  if (days < 0) return <span className="text-danger">已过期</span>
  return <span className={cn(days <= 7 && "text-warn")}>{days} 天</span>
}

/**
 * Column widths and what folds away, applied to the header and every cell alike.
 * The panel is the container, so the table follows its own width rather than the
 * viewport's. Below 768px it switches to a fixed layout that fits a phone without
 * sideways scrolling, keeping the columns that change every push.
 */
const COL = {
  status: "w-14 @max-3xl:w-[6%]",
  name: "max-w-60 min-w-32 truncate @max-3xl:w-[14%] @max-3xl:max-w-none @max-3xl:min-w-0 @max-sm:w-[17%]",
  location: "w-20 @max-3xl:w-[7%] @max-sm:hidden",
  os: "min-w-24 @max-6xl:hidden",
  uptime: "min-w-18 @max-3xl:hidden",
  expiry: "min-w-18 @max-6xl:hidden",
  load: "w-16 @max-3xl:hidden",
  speed: "min-w-30 @max-3xl:w-[21%] @max-3xl:min-w-0",
  bar: "w-[7.5%] min-w-22 @max-3xl:w-[10%] @max-3xl:min-w-0 @max-sm:w-[11%]",
  traffic: "w-[7.5%] min-w-22 @max-3xl:w-[22%] @max-3xl:min-w-0 @max-sm:w-[23%]",
}

/** One fact per line, the label in a fixed column so the values align. */
function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[5.5em_minmax(0,1fr)] gap-x-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums break-words">{children}</span>
    </div>
  )
}

function Details({ node }: { node: Node }) {
  if (!deployed(node)) {
    return <p className="px-4 py-3 text-muted-foreground">尚未接入。在后台生成安装命令并执行一次。</p>
  }
  const m = node.online ? node.metrics : null
  const usage = (used: number, total: number) => `${pair(used, total)}（${percent(used, total).toFixed(1)}%）`
  const base = baseOf(node)
  const flow = (rx: number, tx: number) => `↓ ${bytes(rx, undefined, base)} · ↑ ${bytes(tx, undefined, base)}`
  const away = sinceSeen(node)
  const days = expiresIn(node)

  return (
    <div className="space-y-3 px-4 pt-2 pb-3 text-[13px] leading-6 @max-3xl:px-2 @max-3xl:text-xs @max-3xl:leading-5">
      {/* Three across, one topic a row: the machine, what it holds, what it is
          doing, what it has moved, and its term. Low enough that the chart
          beneath stays in view when a row opens. */}
      <div className="grid gap-x-8 @2xl:grid-cols-2 @5xl:grid-cols-3">
        <Line label="系统">
          <span className="inline-flex items-center gap-1.5 align-middle">
            <OsIcon os={node.os} />
            {[osName(node.os), node.kernel].filter(Boolean).join(" · ") || "—"}
          </span>
        </Line>
        <Line label="架构">
          {[node.arch, node.virt !== "none" && node.virt, node.agent_version && `agent ${node.agent_version}`]
            .filter(Boolean)
            .join(" · ") || "—"}
        </Line>
        <Line label="CPU">
          {node.cpu_name ? `${cpuName(node.cpu_name)} × ${node.cpu_cores}` : `${node.cpu_cores} 核`}
          {m && `（${m.cpu.toFixed(1)}%）`}
        </Line>

        <Line label="内存">{m ? usage(m.mem_used, m.mem_total) : bytes(node.mem_total)}</Line>
        <Line label="交换">
          {node.swap_total > 0 ? (m ? usage(m.swap_used, m.swap_total) : bytes(node.swap_total)) : "未启用"}
        </Line>
        <Line label="硬盘">{m ? usage(m.disk_used, m.disk_total) : bytes(node.disk_total)}</Line>

        <Line label="负载">{m ? m.load.map((n) => n.toFixed(2)).join(" / ") : "—"}</Line>
        <Line label="进程 / 连接">{m ? `${m.procs} · TCP ${m.tcp} · UDP ${m.udp}` : "—"}</Line>
        <Line label="网速">{m ? `↓ ${rate(m.net_rx)} · ↑ ${rate(m.net_tx)}` : "—"}</Line>

        <Line label="今日流量">{flow(node.day_rx, node.day_tx)}</Line>
        <Line label="本月流量">{flow(node.month_rx, node.month_tx)}</Line>
        <Line label="总流量">{flow(node.total_rx, node.total_tx)}</Line>

        <Line label={node.online ? "在线" : "离线"}>
          {node.online ? (m ? uptime(m.uptime) : "等待上报") : away >= 60 ? uptime(away) : "刚刚"}
        </Line>
        <Line label="续费">
          {node.price > 0 ? `${money(node.price, node.currency)} / ${cycle(node.billing_cycle)}` : "免费"}
        </Line>
        <Line label="到期">
          {node.expires_at
            ? `${node.expires_at}（${days !== null && days < 0 ? `已过期 ${-days} 天` : `剩余 ${days} 天`}）`
            : "长期有效"}
        </Line>

        {node.traffic_reset_day > 0 && (
          <Line label="流量重置">每月 {node.traffic_reset_day} 日重置</Line>
        )}
      </div>

      <div className="space-y-2 border-t pt-3">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="text-muted-foreground">网络延迟 · 最近 24 小时</span>
          <Link href={`/node/${node.id}`} className="text-primary hover:underline">查看资源图表 →</Link>
        </div>
        {/* Fetched when the row opens, from the chart page's chunk, which App
            warms at start, so the table itself carries no recharts. */}
        <Suspense fallback={<Skeleton className="h-[280px] @max-3xl:h-[220px]" />}>
          <Latency id={node.id} className="h-[280px] @max-3xl:h-[220px]" />
        </Suspense>
      </div>
    </div>
  )
}

function Row({ node, index }: { node: Node; index: number }) {
  const [open, setOpen] = useState(false)
  const m = node.online ? node.metrics : null
  const traffic = monthUsage(node)
  const base = baseOf(node)
  // Parity from the node rather than :nth-child, so an opened detail row takes its
  // node's shade instead of shifting every row beneath it.
  const shade = index % 2 ? "bg-muted" : ""
  const toggle = () => setOpen((o) => !o)

  return (
    <>
      <TableRow
        aria-expanded={open}
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
        className={cn("cursor-pointer hover:bg-accent", shade)}
      >
        <TableCell className={COL.status}><Dot node={node} className="mx-auto block @max-3xl:size-2.5" /></TableCell>
        <TableCell className={COL.name} title={node.name}>{node.name}</TableCell>
        <TableCell className={COL.location}><Flag code={node.country} /></TableCell>
        <TableCell className={COL.os}>
          <span className="inline-flex items-center justify-center gap-1.5">
            <OsIcon os={node.os} />
            {distro(node.os) || "—"}
          </span>
        </TableCell>
        <TableCell className={COL.uptime}>{m ? duration(m.uptime) : "—"}</TableCell>
        <TableCell className={COL.expiry}><Expiry node={node} /></TableCell>
        <TableCell className={COL.load}>{m ? m.load[0].toFixed(2) : "—"}</TableCell>
        <TableCell className={COL.speed}>{m ? `${compact(m.net_rx)} | ${compact(m.net_tx)}` : "— | —"}</TableCell>
        <TableCell className={COL.bar}><Bar pct={m ? m.cpu : null} /></TableCell>
        <TableCell className={COL.bar}><Bar pct={m ? percent(m.mem_used, m.mem_total) : null} /></TableCell>
        <TableCell className={COL.bar}><Bar pct={m ? percent(m.disk_used, m.disk_total) : null} /></TableCell>
        <TableCell
          className={COL.traffic}
          title={`本月已用 ${node.traffic_limit > 0 ? `${pair(traffic, node.traffic_limit, base)}（${percent(traffic, node.traffic_limit).toFixed(1)}%）` : `${bytes(traffic, undefined, base)} · 无流量配额`}`}
        >
          <Bar
            pct={node.traffic_limit > 0 ? percent(traffic, node.traffic_limit) : null}
            label={`${compact(traffic, base)} / ${node.traffic_limit > 0 ? compact(node.traffic_limit, base) : FOREVER}`}
          />
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className={shade}>
          <TableCell colSpan={12} className="p-0! text-left whitespace-normal">
            <Details node={node} />
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

/**
 * Every node in one card. Once the operator has grouped any, tabs at its top left
 * pick one group -- 全部, then each group in the order the operator's node order
 * gives them, then 未分组 -- and the summary follows the tab. A hub without
 * groups, or one predating them, keeps the titled table it always had.
 */
export function ServerTable({ nodes, group, onGroup }: {
  nodes: Node[]
  /** null is every node, "" the ungrouped. */
  group: string | null
  onGroup: (group: string | null) => void
}) {
  const groups = groupsOf(nodes)
  const ungrouped = nodes.filter((n) => !n.group).length
  const tabs = groups.length === 0 ? [] : [
    { value: null, label: "全部", count: nodes.length },
    ...groups.map((g) => ({ value: g, label: g, count: nodes.filter((n) => n.group === g).length })),
    ...(ungrouped ? [{ value: "", label: "未分组", count: ungrouped }] : []),
  ]
  // A tab that has since emptied or been renamed -- 未分组 included -- falls back
  // to every node rather than to an empty table, and is forgotten, so a later
  // group of the same name does not take the page over.
  const current = tabs.some((t) => t.value === group) ? group : null
  useEffect(() => {
    if (current !== group) onGroup(current)
  }, [current, group, onGroup])
  const shown = current === null ? nodes : nodes.filter((n) => (n.group ?? "") === current)

  const online = shown.filter((n) => n.online && n.metrics)
  const sum = (pick: (n: Node) => number) => online.reduce((total, n) => total + pick(n), 0)
  const totalRx = shown.reduce((total, n) => total + n.total_rx, 0)
  const totalTx = shown.reduce((total, n) => total + n.total_tx, 0)
  const heads: [keyof typeof COL, ReactNode][] = [
    ["status", "状态"], ["name", "名称"], ["location", "位置"], ["os", "系统"], ["uptime", "在线"],
    ["expiry", "到期"], ["load", "负载"], ["speed", "网速 ↓|↑"],
    ["bar", "CPU"], ["bar", "内存"], ["bar", "硬盘"], ["traffic", "流量"],
  ]

  return (
    <section className="@container rounded-md border bg-card p-5 text-card-foreground shadow-sm max-md:p-2">
      {/* With tabs the summary moves to the right, leaving them the rest of the
          row: centred, it would confine them to the left third. */}
      <div
        className={cn(
          "grid items-baseline gap-x-3 gap-y-1 px-1 pb-3 max-md:pb-2 @max-3xl:grid-cols-1",
          tabs.length ? "grid-cols-[1fr_auto]" : "grid-cols-[1fr_auto_1fr]",
        )}
      >
        {tabs.length === 0 ? (
          <h2 className="min-w-0 truncate text-lg font-semibold max-md:text-sm">服务器</h2>
        ) : (
          // Wrapped rather than scrolled, so every group stays in sight. The
          // heading stays for a screen reader, which moves between headings.
          <div role="group" aria-label="分组" className="flex min-w-0 flex-wrap gap-1">
            <h2 className="sr-only">服务器</h2>
            {tabs.map((t) => (
              <Tab
                // Group names are free text, so they carry a prefix no key of
                // the 全部 tab can share.
                key={t.value === null ? "*" : `=${t.value}`}
                active={current === t.value}
                onClick={() => onGroup(t.value)}
                className="text-sm max-md:text-xs"
              >
                {t.label}
                <span className="tabular-nums">{t.count}</span>
              </Tab>
            ))}
          </div>
        )}
        <div className="tabular-nums flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground max-md:text-[10px]">
          <span className="whitespace-nowrap">
            在线 {shown.filter((n) => n.online).length} / {shown.length} · ↓ {compact(sum((n) => n.metrics!.net_rx))}/s · ↑{" "}
            {compact(sum((n) => n.metrics!.net_tx))}/s
          </span>
          <span className="whitespace-nowrap" title="所列节点累计下载与上传流量">总流量 ↓ {bytes(totalRx)} · ↑ {bytes(totalTx)}</span>
        </div>
      </div>
      <Table className="text-center text-sm @max-3xl:table-fixed @max-3xl:text-[10px]">
        <TableHeader>
          <TableRow>
            {heads.map(([col, label], i) => (
              <TableHead key={i} className={cn("h-8 border-t px-1.5 text-center font-semibold @max-3xl:px-0.5", COL[col])}>
                {label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {/* Rules between rows rather than under them, as the header row starts. */}
        <TableBody className="[&_td]:h-[29px] [&_td]:border-t [&_td]:px-1.5 [&_td]:py-1 @max-3xl:[&_td]:px-0.5">
          {shown.map((n, i) => (
            <Row key={n.id} node={n} index={i} />
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
