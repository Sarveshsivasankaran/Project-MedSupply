import { useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  CheckCircle,
  Clock,
  Database,
  DownloadSimple,
  FastForward,
  Pause,
  Play,
  RocketLaunch,
  Sparkle,
  Truck,
  UploadSimple,
} from "@phosphor-icons/react";
import { parseCsvToRows } from "../engine/localEngine";
import type { DashboardSnapshot } from "../types/supply";
import { ChangeSummary } from "../components/ui/affectui/ChangeSummary";
import { ThinkingLoader } from "../components/ui/affectui/ThinkingLoader";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";
import { DashMeter } from "../components/ui/boardui/DashMeter";
import { StatusDot } from "../components/ui/boardui/StatusDot";
import CountUp from "../components/ui/reactbits/CountUp";
import SpotlightCard from "../components/ui/reactbits/SpotlightCard";

interface WorkflowViewProps {
  snapshot: DashboardSnapshot;
  autoPlaying: boolean;
  onAdvanceDays: (days: number) => void;
  onToggleAutoPlay: () => void;
  onReset: () => void;
  onInduceData: (datasetName: string, csvText: string) => Promise<void>;
  onInduceAiText: (datasetName: string, rawText: string) => Promise<{ count: number; mode: string; model: string }>;
  onRunGuidedAutopilot: () => Promise<void>;
}

const SAMPLE_CLINICAL_NOTE = `ICU-NORTH: 4 units of Norepinephrine left, burning 2.5 units/day, expiring in 45d
DEPOT-CENTRAL: 130 units of Norepinephrine in stock, burning 2.0 units/day, expiring in 16d
CLINIC-EAST: 22 units of Norepinephrine left, burning 1.5 units/day, expiring in 75d
FAC-A: 6 vials of Insulin Glargine left, burning 2.2 units/day, expiring in 32d (cold chain)
DEPOT-CENTRAL: 110 vials of Insulin Glargine in stock, burning 1.6 units/day, expiring in 19d (cold chain)`;

const SAMPLE_DISPATCH_ALERT = `PED-WEST: 5 units of Ceftriaxone IV left, burning 2.8/day, expiring in 50d
SOUTH-DEPOT: 165 units of Ceftriaxone IV in stock, burning 2.1/day, expiring in 17d
METRO-ER: 14 units of Ceftriaxone IV left, burning 3.0/day, expiring in 65d`;

const SAMPLE_HOSPITAL_CSV = `facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
ICU-CENTRAL,Central Trauma ICU,Insulin Glargine 100U,8,2.5,35,5,42,true
DEPOT-NORTH,North Regional Pharmacy,Insulin Glargine 100U,130,2.2,16,5,42,true
CLINIC-EAST,East Maternal Clinic,Insulin Glargine 100U,28,1.5,85,5,42,true
PED-WEST,West Pediatric Ward,Oxytocin 10 IU/mL,7,2.4,40,4,14,true
DEPOT-NORTH,North Regional Pharmacy,Oxytocin 10 IU/mL,115,1.8,18,4,14,true
ICU-CENTRAL,Central Trauma ICU,Vancomycin 500mg IV,95,2.0,22,6,29,false
CLINIC-EAST,East Maternal Clinic,Vancomycin 500mg IV,10,2.6,65,6,29,false`;

const OUTBREAK_SURGE_CSV = `facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
METRO-ER,Metro Emergency Hub,Ceftriaxone 1g IV,12,4.5,45,3,18.5,false
SOUTH-DEPOT,South Logistics Hub,Ceftriaxone 1g IV,210,3.0,19,3,18.5,false
VALLEY-CLINIC,Valley Urgent Care,Ceftriaxone 1g IV,16,3.2,70,3,18.5,false
METRO-ER,Metro Emergency Hub,Salbutamol Inhaler,14,4.0,90,3,11,false
VALLEY-CLINIC,Valley Urgent Care,Salbutamol Inhaler,165,2.1,24,3,11,false`;

export function WorkflowView({
  snapshot,
  autoPlaying,
  onAdvanceDays,
  onToggleAutoPlay,
  onReset,
  onInduceData,
  onInduceAiText,
  onRunGuidedAutopilot,
}: WorkflowViewProps) {
  const [datasetName, setDatasetName] = useState("Induced Hospital EHR Feed");
  const [inductionMode, setInductionMode] = useState<"csv" | "ai-text">("csv");
  const [csvText, setCsvText] = useState(SAMPLE_HOSPITAL_CSV);
  const [rawNoteText, setRawNoteText] = useState(SAMPLE_CLINICAL_NOTE);
  const [aiExtractMeta, setAiExtractMeta] = useState<string | null>(null);
  const [induceError, setInduceError] = useState<string | null>(null);
  const [inducing, setInducing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const wm = snapshot.workflow_metrics;
  const parsedPreview = useMemo(() => parseCsvToRows(csvText), [csvText]);

  const stages = [
    {
      num: "01",
      title: "Telemetry Induction",
      desc: snapshot.induction_summary ?? `${snapshot.facilities.length} facilities • ${snapshot.medicines.length} SKUs loaded`,
      done: true,
    },
    {
      num: "02",
      title: "Stockout & FEFO Risk",
      desc: `${snapshot.impact.at_risk_stockout_count} at-risk • ${snapshot.impact.units_rescued_from_expiry}u stranded`,
      done: true,
    },
    {
      num: "03",
      title: "LP Redistribution",
      desc: `${snapshot.transfers.length} optimal transfer routes solved`,
      done: snapshot.transfers.length > 0 || wm.delivered_count > 0,
    },
    {
      num: "04",
      title: "Authorize & Dispatch",
      desc: `${wm.delivered_count + wm.in_transit_count} transfers • ${wm.pending_po_count + wm.received_po_count} POs`,
      done: wm.delivered_count + wm.in_transit_count > 0,
    },
    {
      num: "05",
      title: "Multi-Day Proof",
      desc: `Day ${wm.current_day} (${wm.sim_date}) • ${wm.baseline_stockout_events - wm.ai_stockout_events} stockouts prevented`,
      done: wm.current_day > 0,
    },
  ];

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDatasetName(file.name.replace(/\.[^.]+$/, ""));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
        setInduceError(null);
      }
    };
    reader.readAsText(file);
  };

  const handleInduceSubmit = async () => {
    setInduceError(null);
    setAiExtractMeta(null);
    if (inductionMode === "ai-text") {
      if (!rawNoteText.trim()) {
        setInduceError("Paste clinical emails, shift notes, or pharmacy inventory updates to parse.");
        return;
      }
      setInducing(true);
      try {
        const res = await onInduceAiText(datasetName.trim() || "AI Clinical Dispatch", rawNoteText);
        setAiExtractMeta(`Extracted & induced ${res.count} records (${res.model} • ${res.mode})`);
      } catch (err) {
        setInduceError(err instanceof Error ? err.message : "Failed to parse clinical dispatch text.");
      } finally {
        setInducing(false);
      }
      return;
    }

    if (parsedPreview.length === 0) {
      setInduceError("Provide valid CSV rows with facility_code, medicine_name, current_stock, daily_consumption, expiry_days.");
      return;
    }
    setInducing(true);
    try {
      await onInduceData(datasetName.trim() || "Induced Clinical Feed", csvText);
    } catch (err) {
      setInduceError(err instanceof Error ? err.message : "Failed to induce dataset.");
    } finally {
      setInducing(false);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_HOSPITAL_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "medsupply-telemetry-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Timeline SVG chart coordinates
  const tl = wm.timeline;
  const maxTlStock = Math.max(50, ...tl.map((p) => Math.max(p.ai_total_stock, p.baseline_total_stock)));
  const maxDay = Math.max(1, tl[tl.length - 1]?.day ?? 1);

  return (
    <div className="space-y-4">
      {/* Row 1: 5-Stage Pipeline + Time Progression (7 cols) vs Digital Twin Counterfactual Proof (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 bezel-outer">
          <div className="bezel-core h-full p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <StatusDot tone="teal" pulse />
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Closed-Loop Decision & Simulation Workflow
                  </h2>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Step time forward to observe FEFO consumption, transfer deliveries, PO arrivals, and prevented stockouts.
                </p>
              </div>
              <LiquidButton variant="primary" showArrowPill onClick={onRunGuidedAutopilot}>
                <span className="inline-flex items-center gap-1.5">
                  <RocketLaunch size={13} weight="light" /> Auto-Mitigate & Sim 14d
                </span>
              </LiquidButton>
            </div>

            {/* 5-Stage Horizontal Pipeline */}
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {stages.map((st) => (
                <div
                  key={st.num}
                  className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${
                    st.done
                      ? "bg-[#171c26] border-teal-400/25"
                      : "bg-[#0e1017] border-white/[0.06]"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className={st.done ? "text-teal-300" : "text-zinc-400"}>{st.num}</span>
                    {st.done ? (
                      <CheckCircle size={13} weight="fill" className="text-teal-400" aria-hidden="true" />
                    ) : (
                      <Clock size={13} weight="light" className="text-zinc-400" aria-hidden="true" />
                    )}
                  </div>
                  <div className="mt-2">
                    <p className="text-[11px] font-semibold text-zinc-100 leading-snug">{st.title}</p>
                    <p className="text-[10px] text-zinc-400 mt-1 leading-snug">{st.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Time Controls */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0b0d13] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-zinc-100">
                  Simulation Clock: <span className="text-teal-300">Day {wm.current_day}</span> • {wm.sim_date}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {wm.in_transit_count} in transit • {wm.pending_po_count} supplier POs inbound
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <LiquidButton variant="ghost" onClick={() => onAdvanceDays(1)} className="min-h-[34px] h-8 px-3">
                  +1 Day
                </LiquidButton>
                <LiquidButton variant="ghost" onClick={() => onAdvanceDays(4)} className="min-h-[34px] h-8 px-3">
                  <span className="inline-flex items-center gap-1">
                    <FastForward size={12} weight="light" /> +4 Days
                  </span>
                </LiquidButton>
                <LiquidButton
                  variant={autoPlaying ? "danger" : "ghost"}
                  onClick={onToggleAutoPlay}
                  className="min-h-[34px] h-8 px-3"
                >
                  <span className="inline-flex items-center gap-1">
                    {autoPlaying ? <Pause size={12} weight="fill" /> : <Play size={12} weight="fill" />}
                    {autoPlaying ? "Pause" : "Auto-Play"}
                  </span>
                </LiquidButton>
                <button
                  type="button"
                  onClick={onReset}
                  title="Reset simulation clock to Day 0"
                  className="h-8 px-2.5 rounded-full border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:text-white text-[11px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowCounterClockwise size={12} weight="light" /> Day 0
                </button>
              </div>
            </div>

            {/* Active Shipments & Inbound POs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.07] bg-[#0d1017] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Truck size={14} weight="light" className="text-teal-300" />
                    Inter-Facility Transfers
                  </span>
                  <span className="font-mono text-zinc-400">{snapshot.in_transit.length} logged</span>
                </div>
                {snapshot.in_transit.length === 0 ? (
                  <p className="text-[11px] text-zinc-400">Authorize a transfer proposal to dispatch stock.</p>
                ) : (
                  <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                    {snapshot.in_transit.slice(0, 3).map((s) => (
                      <DashMeter
                        key={s.id}
                        label={`${s.from_facility_code}→${s.to_facility_code} (${s.units}u ${s.medicine_name.split("(")[0].trim()})`}
                        value={s.status === "delivered" ? 100 : Math.max(20, Math.round(((s.eta_days - s.days_remaining) / Math.max(1, s.eta_days)) * 100))}
                        maxValue={100}
                        valueLabel={s.status === "delivered" ? "Delivered" : `ETA ${s.days_remaining}d`}
                        tone={s.status === "delivered" ? "emerald" : "teal"}
                        height={8}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-[#0d1017] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
                  <span>Supplier Replenishment Orders</span>
                  <span className="font-mono text-zinc-400">{snapshot.pending_orders.length} active</span>
                </div>
                {snapshot.pending_orders.length === 0 ? (
                  <p className="text-[11px] text-zinc-400">Issue an EOQ Purchase Order to track supplier ETA.</p>
                ) : (
                  <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                    {snapshot.pending_orders.slice(0, 3).map((o) => (
                      <DashMeter
                        key={o.id}
                        label={`${o.facility_code} (${o.units}u ${o.medicine_name.split("(")[0].trim()})`}
                        value={o.status === "received" ? 100 : Math.max(12, Math.round(((o.eta_days - o.days_remaining) / Math.max(1, o.eta_days)) * 100))}
                        maxValue={100}
                        valueLabel={o.status === "received" ? "Received" : `ETA ${o.days_remaining}d`}
                        tone={o.status === "received" ? "emerald" : "amber"}
                        height={8}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Digital Twin Counterfactual Scoreboard */}
        <div className="lg:col-span-5 bezel-outer">
          <SpotlightCard
            spotlightColor="rgba(45, 212, 191, 0.18)"
            intensity={0.12}
            className="h-full p-5 flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Digital Twin Counterfactual Proof</h2>
                <p className="text-[11px] text-zinc-400">Live comparison: AI-Managed vs Unmitigated Baseline</p>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-[#0b0d13] border border-white/[0.08] text-teal-300">
                Day {wm.current_day}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-rose-400/20 bg-rose-950/15 p-3 space-y-1">
                <p className="text-[10px] font-mono uppercase tracking-wider text-rose-300">Without MedSupply</p>
                <p className="font-mono text-xl font-semibold text-rose-200">
                  <CountUp to={wm.baseline_stockout_events} duration={0.4} />{" "}
                  <span className="text-xs font-normal text-rose-300/80">stockouts</span>
                </p>
                <p className="font-mono text-[11px] text-zinc-400">
                  {wm.baseline_missed_doses} missed doses • {wm.baseline_expired_units}u expired
                </p>
              </div>

              <div className="rounded-xl border border-teal-400/25 bg-teal-950/15 p-3 space-y-1">
                <p className="text-[10px] font-mono uppercase tracking-wider text-teal-300">With AI Workflow</p>
                <p className="font-mono text-xl font-semibold text-teal-200">
                  <CountUp to={wm.ai_stockout_events} duration={0.4} />{" "}
                  <span className="text-xs font-normal text-teal-300/80">stockouts</span>
                </p>
                <p className="font-mono text-[11px] text-zinc-400">
                  {wm.ai_missed_doses} missed doses • {wm.ai_expired_units}u expired
                </p>
              </div>
            </div>

            {/* Dual Timeline Chart */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0b0d13] p-3">
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1.5">
                <span>Network Stock Trajectory (Simulated)</span>
                <span className="flex items-center gap-3">
                  <span className="text-teal-300">● AI Managed</span>
                  <span className="text-zinc-400">● Baseline</span>
                </span>
              </div>
              <svg viewBox="0 0 320 90" className="w-full h-24" role="img" aria-label="AI-managed versus unmitigated baseline stock trajectory chart">
                <line x1="8" y1="80" x2="312" y2="80" stroke="rgba(255,255,255,0.08)" />
                {tl.length > 1 ? (
                  <>
                    <polyline
                      fill="none"
                      stroke="#71717a"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                      points={tl
                        .map((pt) => {
                          const x = 8 + (pt.day / maxDay) * 304;
                          const y = 78 - (pt.baseline_total_stock / maxTlStock) * 68;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                    <polyline
                      fill="none"
                      stroke="#2dd4bf"
                      strokeWidth="2.2"
                      points={tl
                        .map((pt) => {
                          const x = 8 + (pt.day / maxDay) * 304;
                          const y = 78 - (pt.ai_total_stock / maxTlStock) * 68;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  </>
                ) : (
                  <text x="160" y="46" textAnchor="middle" className="fill-zinc-500 text-[10px] font-mono">
                    Click +1 Day or Auto-Mitigate to trace divergence
                  </text>
                )}
              </svg>
            </div>

            <ChangeSummary
              title="Cumulative Savings"
              period={`Day 0 → ${wm.current_day}`}
              changes={[
                {
                  label: "Stockouts Avoided",
                  change: `${Math.max(0, wm.baseline_stockout_events - wm.ai_stockout_events)} facility-day outages prevented`,
                  tone: "good",
                  direction: "up",
                },
                {
                  label: "Waste Prevented",
                  change: `${Math.max(0, wm.baseline_expired_units - wm.ai_expired_units)} expired units saved ($${Math.max(0, Math.round(wm.baseline_waste_value - wm.ai_waste_value)).toLocaleString()})`,
                  tone: "good",
                  direction: "down",
                },
              ]}
            />
          </SpotlightCard>
        </div>
      </div>

      {/* Row 2: Real-World Data Induction Workbench (7 cols) + Live Execution Audit (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 bezel-outer">
          <div className="bezel-core p-5 space-y-4 h-full">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Database size={16} weight="light" className="text-teal-300" />
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Real-World Telemetry Induction Workbench
                  </h2>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Upload or edit CSV hospital stock records to prove the full AI pipeline runs identically when real data is induced.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="h-8 px-3 rounded-full border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-[11px] text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <DownloadSimple size={13} weight="light" /> Template CSV
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-full border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] text-[11px] font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UploadSimple size={13} weight="light" /> Upload CSV
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div className="inline-flex rounded-full bg-[#0b0d13] border border-white/[0.08] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setInductionMode("csv");
                    setInduceError(null);
                  }}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    inductionMode === "csv" ? "bg-teal-400/15 text-teal-200" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  CSV Telemetry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInductionMode("ai-text");
                    setDatasetName("AI Clinical Shift Dispatch");
                    setInduceError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    inductionMode === "ai-text" ? "bg-teal-400/15 text-teal-200" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Sparkle size={12} weight="light" /> AI Text Extractor
                </button>
              </div>
              <span className="font-mono text-[10px] text-zinc-400">
                {inductionMode === "ai-text" ? "shadow-qwen structured NLP -> HiGHS LP" : "RFC-4180 Schema -> HiGHS LP"}
              </span>
            </div>

            {inductionMode === "csv" ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDatasetName("Hospital EHR Cold-Chain Feed");
                      setCsvText(SAMPLE_HOSPITAL_CSV);
                      setInduceError(null);
                    }}
                    className="px-3 py-1.5 rounded-full text-[11px] font-medium border border-white/[0.08] bg-[#0b0d13] hover:border-teal-400/35 text-zinc-200 cursor-pointer"
                  >
                    Preset: Hospital EHR Feed
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDatasetName("Respiratory Outbreak Surge Feed");
                      setCsvText(OUTBREAK_SURGE_CSV);
                      setInduceError(null);
                    }}
                    className="px-3 py-1.5 rounded-full text-[11px] font-medium border border-white/[0.08] bg-[#0b0d13] hover:border-teal-400/35 text-zinc-200 cursor-pointer"
                  >
                    Preset: Respiratory Outbreak Surge
                  </button>
                  <input
                    type="text"
                    value={datasetName}
                    onChange={(e) => setDatasetName(e.target.value)}
                    aria-label="Induced dataset label"
                    className="flex-1 min-w-[180px] h-8 rounded-full bg-[#0b0d13] border border-white/[0.08] px-3 text-xs text-zinc-100"
                  />
                </div>

                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  rows={6}
                  aria-label="CSV telemetry data input"
                  className="w-full rounded-xl bg-[#0b0d13] border border-white/[0.08] p-3 font-mono text-[11px] text-zinc-200 leading-relaxed focus:border-teal-400/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
                />
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDatasetName("AI Clinical Shift Dispatch");
                      setRawNoteText(SAMPLE_CLINICAL_NOTE);
                      setInduceError(null);
                    }}
                    className="px-3 py-1.5 rounded-full text-[11px] font-medium border border-white/[0.08] bg-[#0b0d13] hover:border-teal-400/35 text-zinc-200 cursor-pointer"
                  >
                    Preset: ICU Shift Handoff
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDatasetName("AI Regional Shortage Wire");
                      setRawNoteText(SAMPLE_DISPATCH_ALERT);
                      setInduceError(null);
                    }}
                    className="px-3 py-1.5 rounded-full text-[11px] font-medium border border-white/[0.08] bg-[#0b0d13] hover:border-teal-400/35 text-zinc-200 cursor-pointer"
                  >
                    Preset: Regional Shortage Wire
                  </button>
                  <input
                    type="text"
                    value={datasetName}
                    onChange={(e) => setDatasetName(e.target.value)}
                    aria-label="AI extracted dataset label"
                    className="flex-1 min-w-[180px] h-8 rounded-full bg-[#0b0d13] border border-white/[0.08] px-3 text-xs text-zinc-100"
                  />
                </div>

                <textarea
                  value={rawNoteText}
                  onChange={(e) => setRawNoteText(e.target.value)}
                  rows={6}
                  aria-label="Unstructured clinical pharmacy dispatch note"
                  placeholder="Paste unstructured shift logs, pharmacy alerts, or ward stock messages..."
                  className="w-full rounded-xl bg-[#0b0d13] border border-white/[0.08] p-3 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-400 leading-relaxed focus:border-teal-400/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
                />
              </>
            )}

            {induceError && <p role="alert" className="text-xs text-rose-300">{induceError}</p>}
            {aiExtractMeta && <p aria-live="polite" className="font-mono text-[11px] text-emerald-300">{aiExtractMeta}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {inductionMode === "csv" ? (
                <span className="font-mono text-[11px] text-zinc-400">
                  Schema validated: <strong className="text-teal-300">{parsedPreview.length}</strong> records ready across{" "}
                  <strong className="text-zinc-200">
                    {new Set(parsedPreview.map((r) => r.facility_code)).size}
                  </strong>{" "}
                  facilities
                </span>
              ) : (
                <span className="font-mono text-[11px] text-zinc-400">
                  Unstructured lines ready: <strong className="text-teal-300">{rawNoteText.split(/\r?\n/).filter((l) => l.trim()).length}</strong> clinical notes
                </span>
              )}
              <LiquidButton variant="primary" showArrowPill disabled={inducing} onClick={handleInduceSubmit}>
                {inducing
                  ? inductionMode === "ai-text"
                    ? "Extracting via AI..."
                    : "Inducing Telemetry..."
                  : inductionMode === "ai-text"
                    ? "Extract & Induce via AI"
                    : "Induce Into AI Engine"}
              </LiquidButton>
            </div>
          </div>
        </div>

        {/* Right: Live Execution Stream */}
        <div className="lg:col-span-5 bezel-outer">
          <div className="bezel-core p-5 space-y-3 h-full flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-100">Live Simulation & Audit Stream</h2>
                <ThinkingLoader
                  phases={["Validating Schema", "Solving LP Flow", "Simulating FEFO"]}
                  done={!inducing}
                  doneLabel={`Day ${wm.current_day} Synced`}
                  size="sm"
                />
              </div>

              {snapshot.audit_log.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-[#0b0d13] p-6 text-center text-xs text-zinc-400">
                  Step forward in time, authorize a transfer, or induce real CSV data to trace every automated decision here.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {snapshot.audit_log.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-white/[0.07] bg-[#0b0d13] px-3 py-2 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-100 truncate">{entry.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{entry.details}</p>
                      </div>
                      <span className="font-mono text-[10px] text-teal-300 shrink-0">{entry.timestamp}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-zinc-400">
              <span>Active Dataset</span>
              <span className="font-mono text-zinc-200 truncate max-w-[230px]">{snapshot.scenario_name}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
