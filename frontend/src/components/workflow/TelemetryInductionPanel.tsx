import { useMemo, useRef, useState } from "react";
import { Database, DownloadSimple, Sparkle, UploadSimple } from "@phosphor-icons/react";
import { parseCsvToRows } from "../../engine/localEngine";
import { downloadTextFile } from "../../utils/csvExport";
import { LiquidButton } from "../ui/animateui/LiquidButton";

interface TelemetryInductionPanelProps {
  inducing: boolean;
  onInducingChange: (active: boolean) => void;
  onInduceData: (datasetName: string, csvText: string) => Promise<void>;
  onInduceAiText: (datasetName: string, rawText: string) => Promise<{ count: number; mode: string; model: string }>;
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

export function TelemetryInductionPanel({
  inducing,
  onInducingChange,
  onInduceData,
  onInduceAiText,
}: TelemetryInductionPanelProps) {
  const [datasetName, setDatasetName] = useState("Induced Hospital EHR Feed");
  const [inductionMode, setInductionMode] = useState<"csv" | "ai-text">("csv");
  const [csvText, setCsvText] = useState(SAMPLE_HOSPITAL_CSV);
  const [rawNoteText, setRawNoteText] = useState(SAMPLE_CLINICAL_NOTE);
  const [aiExtractMeta, setAiExtractMeta] = useState<string | null>(null);
  const [induceError, setInduceError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const parsedPreview = useMemo(() => parseCsvToRows(csvText), [csvText]);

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
      onInducingChange(true);
      try {
        const res = await onInduceAiText(datasetName.trim() || "AI Clinical Dispatch", rawNoteText);
        setAiExtractMeta(`Extracted & induced ${res.count} records (${res.model} • ${res.mode})`);
      } catch (err) {
        setInduceError(err instanceof Error ? err.message : "Failed to parse clinical dispatch text.");
      } finally {
        onInducingChange(false);
      }
      return;
    }

    if (parsedPreview.length === 0) {
      setInduceError("Provide valid CSV rows with facility_code, medicine_name, current_stock, daily_consumption, expiry_days.");
      return;
    }
    onInducingChange(true);
    try {
      await onInduceData(datasetName.trim() || "Induced Clinical Feed", csvText);
    } catch (err) {
      setInduceError(err instanceof Error ? err.message : "Failed to induce dataset.");
    } finally {
      onInducingChange(false);
    }
  };

  return (
    <div className="lg:col-span-7 bezel-outer">
      <div className="bezel-core p-5 space-y-4 h-full">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database size={16} weight="light" className="text-teal-300" />
            <h2 className="text-sm font-semibold text-zinc-100">Telemetry Induction</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadTextFile("medsupply-telemetry-template.csv", SAMPLE_HOSPITAL_CSV, "text/csv;charset=utf-8")}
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
              aria-hidden="true"
              tabIndex={-1}
              className="hidden"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
          <div className="inline-flex rounded-full bg-[#0b0d13] border border-white/[0.08] p-1">
            <button
              type="button"
              aria-pressed={inductionMode === "csv"}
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
              aria-pressed={inductionMode === "ai-text"}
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
            {inductionMode === "ai-text" ? "Shadow-Qwen Extractor" : "CSV Schema"}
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

        {induceError && (
          <p role="alert" className="text-xs text-rose-300">
            {induceError}
          </p>
        )}
        {aiExtractMeta && (
          <p aria-live="polite" className="font-mono text-[11px] text-emerald-300">
            {aiExtractMeta}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {inductionMode === "csv" ? (
            <span className="font-mono text-[11px] text-zinc-400">
              <strong className="text-teal-300">{parsedPreview.length}</strong> rows ·{" "}
              <strong className="text-zinc-200">{new Set(parsedPreview.map((r) => r.facility_code)).size}</strong> facilities
            </span>
          ) : (
            <span className="font-mono text-[11px] text-zinc-400">
              <strong className="text-teal-300">{rawNoteText.split(/\r?\n/).filter((l) => l.trim()).length}</strong> lines
            </span>
          )}
          <LiquidButton variant="primary" showArrowPill disabled={inducing} onClick={handleInduceSubmit}>
            {inducing
              ? inductionMode === "ai-text"
                ? "Extracting..."
                : "Inducing..."
              : inductionMode === "ai-text"
                ? "Extract & Induce"
                : "Induce Data"}
          </LiquidButton>
        </div>
      </div>
    </div>
  );
}
