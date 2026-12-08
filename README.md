<div align="center">

![Google for Developers](./docs/assets/logo-google-for-developers.png) &nbsp;&nbsp; ![Hack2Skill (H2S)](./docs/assets/logo-hack2skill.png) &nbsp;&nbsp; ![Build with AI](./docs/assets/logo-build-with-ai.png)

# Project MedSupply — AI Medicine Supply Intelligence Platform

**Predict · Plan · Prevent**

*Built for **Google for Developers × Hack2Skill — Build with AI (PromptWars)***

**[Live Production App on Vercel](https://med-supply-sepia.vercel.app)**

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](#quick-start)
[![FastAPI](https://img.shields.io/badge/FastAPI-HiGHS%20LP-009688?logo=fastapi&logoColor=white)](#api-reference)
[![React](https://img.shields.io/badge/React-19%20%2B%20Vite%206-61DAFB?logo=react&logoColor=black)](#ui-craft--component-libraries)
[![Pytest](https://img.shields.io/badge/Pytest-41%2F41%20Passing-22C55E)](#verification--tests)
[![AI](https://img.shields.io/badge/GenAI-Shadow--Qwen%20Copilot-2dd4bf)](#shadow-qwen-ai-integration)
[![License](https://img.shields.io/badge/License-MIT-zinc)](#license)

</div>

---

An AI-powered healthcare supply-chain intelligence platform that predicts essential medicine stockouts before they occur, rescues near-expiry batches through **FEFO (First-Expired, First-Out)** lot simulation, computes cost-optimal inter-facility transfers using **Linear Programming (`scipy.optimize.linprog` / HiGHS)**, and couples mathematical operations research with **`shadow-qwen` Generative AI** for executive clinical briefings and unstructured telemetry ingestion.

---

## Table of Contents

- [Chosen Vertical & Target Persona](#chosen-vertical--target-persona)
- [Approach and Logic](#approach-and-logic)
- [How the Solution Works](#how-the-solution-works)
- [Assumptions Made](#assumptions-made)
- [The Real-World Problem & Benchmark](#the-real-world-problem--benchmark)
- [System Architecture & Diagrams](#system-architecture--diagrams)
- [Live Application Snapshots](#live-application-snapshots)
- [Core Intelligence & AI Capabilities](#core-intelligence--ai-capabilities)
- [Shadow-Qwen AI Integration](#shadow-qwen-ai-integration)
- [UI Craft & Component Libraries](#ui-craft--component-libraries)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [Verification & Tests](#verification--tests)

---

## Chosen Vertical & Target Persona

- **Vertical**: **Healthcare Supply Chain & Essential Medicine Logistics**
- **Primary Personas**:
  - **Hospital Pharmacy Directors** — monitor daily unit burn, upcoming critical depletion horizons (`P10`/`P50`/`P90`), and expiring cold-chain lots before ward shortages occur.
  - **Network Supply-Chain Coordinators** — rebalance stranded surplus stock across neighboring hospitals via auditable, stress-tested linear programming transfers and VRP courier chains.
  - **Clinical Operations & Procurement Officers** — issue EOQ-sized replenishment orders net of inbound transfers and authorize AI-synthesized transfer memos.

---

## Approach and Logic

Pure generative AI models cannot guarantee strict physical inventory conservation or optimal multi-constraint transportation routing without arithmetic hallucination. **Project MedSupply** solves this with a **Neuro-Symbolic / Quantitative OR + GenAI Hybrid Architecture**:

1. **Deterministic Operations Research Handles Quantitative Guarantees**:
   - **Holt-Winters Exponential Smoothing + CUSUM** detect upward demand regimes and trend shifts early.
   - **200-Path Paired Monte Carlo FEFO Simulation** quantifies probabilistic 7-day/14-day stockout exposure while modeling exact batch shelf-life depletion.
   - **SciPy `HiGHS` Min-Cost Flow LP** optimizes transfers subject to cold-chain compatibility, courier transit-vs-expiry cutoff, and **`P80` donor safety buffers**, chained into multi-stop **VRP routes**.
2. **Context-Aware `shadow-qwen` Assistant Handles Clinical Reasoning & Actions**:
   - Ingests messy clinical emails/WhatsApp shift notes into validated inventory rows (`POST /api/ai/induce-text`).
   - Powers a **multi-turn, context-aware Supply Copilot** (`POST /api/ai/copilot`) aware of the user's active view (`active_tab`) and conversation history (`history`), surfacing **one-click executable `suggested_actions`** (authorize transfer, issue PO, simulate `+1 Day`, or inspect view) grounded strictly in verified backend IDs.
   - Generates concise 3-bullet audit memos inside the Transfer Drawer (`POST /api/ai/transfers/{id}/explain`) with instant deterministic fallback if the private tailnet LLM endpoint is offline.

---

## How the Solution Works

1. **Telemetry Ingestion**: Load the `3×3` benchmark (`NET-3X3`), `6×8` WHO Essential Medicines regional network (`Regional 6x8`), custom CSV upload, or messy clinical shift text via `AI Text Extractor`.
2. **Forecasting & Expiry Analysis**: Every facility-medicine pair runs Holt-Winters smoothing, CUSUM anomaly classification (`Shortage Fingerprinter`), 200-path FEFO Monte Carlo quantiles, and **SIS Domino Contagion** scoring.
3. **Optimal Redistribution & EOQ Replenishment**: HiGHS LP balances deficit hospitals against donors holding surplus above their `P80` reserve buffer; EOQ procurement adds supplier orders strictly net of incoming LP transfers.
4. **Human-in-the-Loop Decision Gate & Dynamic Assistant**: Coordinators review rationales/counterfactuals in the Decision Inbox, query the multi-turn **Shadow-Qwen Copilot**, draft authorization memos, or click contextual action buttons directly from chat.
5. **18-Day Counterfactual Digital Twin Verification**: Stepping forward in time (`+1d`, `+4d`, or `Auto-Mitigate & Sim 14d`) runs two parallel simulations—comparing **AI-Managed** outcomes (`0 stockouts`) against an **Unmitigated Baseline** (`27 stockouts / 54 missed doses`).
6. **Audit & Compliance Export**: Every manual adjustment, transfer authorization, PO issuance, and data induction is recorded in an immutable audit log exportable as **CWE-1236 formula-safe CSV** or JSON.

---

## Assumptions Made

| Domain | Engineering / Operational Assumption | Rationale |
| --- | --- | --- |
| **Courier Speed & Range** | Average ground speed `42 km/h` + `0.6h` loading/hand-off; `1.32×` road tortuosity on Haversine distance; `450 km` single-hop max & `transit_hours/24 < expiry_days - 1`. | Prevents infeasible long-haul proposals and guarantees transferred lots never expire in transit. |
| **Inventory Dispatch Rule** | Strict **FEFO (First-Expired, First-Out)** lot consumption across both live wards and the baseline digital twin. | Accurately identifies stranded lots that even FEFO ward consumption cannot finish before expiration. |
| **Donor Protection** | Donors retain stock covering `P80_daily_burn × donor_min_buffer_days` (default `10d`, `minimum >= 8` units surplus). | Protects sending hospitals against post-transfer stockouts during unexpected demand surges. |
| **Service Level SLA** | Dual-variance safety stock uses `Z = 2.33` (`99%` SLA) for Vital medicines and `Z = 1.65` (`95%` SLA) for Essential items. | Aligns hospital capital allocation with clinical patient risk severity. |
| **CSV History Synthesis** | When custom CSV uploads omit 30-day historical time-series, a deterministic weekly seasonal baseline (`±8%`) is generated around `daily_consumption`. | Allows instant plug-and-play real-world onboarding from point-in-time ERP/EHR snapshots. |
| **Simulation & Governance** | Simulated demand/inventory telemetry (`2026-12-07` anchor); pharmacist verification required before physical drug movement. | Fulfills software intelligence workflow without requiring physical pharmacy integration. |

---

## The Real-World Problem & Benchmark

Across hospital networks, critical stockouts often occur even while the exact same life-saving drug sits unused—or approaches expiration—at a nearby facility. The bottleneck is rarely global supply; it is **predictive visibility and coordinated redistribution**.

### Problem-Solution Alignment Matrix

| Challenge Requirement | MedSupply Implementation | Impact |
|---|---|---|
| Predict essential medicine stockouts before they occur | Holt-Winters forecasting + 200-path Monte Carlo FEFO simulation (P10/P50/P90 quantiles) | Early depletion warning with probabilistic risk scoring |
| Rescue near-expiry batches | Strict FEFO (First-Expired, First-Out) lot simulation + stranded-expiry expiry rescue | Expired units minimized; shelf life maximized |
| Compute cost-optimal inter-facility transfers | SciPy HiGHS Min-Cost Flow LP with P80 donor buffers + VRP courier chaining | Globally optimal redistribution, cold-chain verified |
| Couple mathematical OR with Generative AI for clinical briefings | Shadow-Qwen Copilot + AI Transfer Memos + offline deterministic fallback | Audit-ready executive briefings with zero secret leakage |
| Ingest unstructured clinical telemetry (WhatsApp, emails, EHR notes) | `POST /api/ai/induce-text` — Shadow-Qwen JSON extractor + regex fallback | Messy shift notes converted to validated inventory rows |
| Human-in-the-loop decision gate for transfers & POs | One-click `suggested_actions` from Copilot; approve/dismiss transfers and POs | Pharmacist authorization before physical movement |
| Verify intervention outcomes vs. unmitigated baseline | 18-day counterfactual digital twin (AI-Managed vs Baseline) | 27 baseline stockouts → 0 AI-managed stockouts |

### Reference 3-Facility Benchmark (`NET-3X3`)

| Essential Medicine | Facility A (`FAC-A`) | Facility B (`FAC-B`) | Facility C (`FAC-C`) | AI Intelligence Verdict |
| --- | :---: | :---: | :---: | --- |
| **Medicine X** *(Insulin Glargine 100U)* | **5 units** *(3.7d left)* | **100 units** *(Batch `BX-B01` exp. 16d)* | 20 units | Dispatch **21 units** `FAC-B → FAC-A` (extends to **19.4d**, rescues **15** expiring units, protects **\$1,026.90**) |
| **Medicine Y** *(Ceftriaxone 1g IV)* | **80 units** *(expiring lots)* | **10 units** | **15 units** | Multi-stop VRP chain `FAC-A → FAC-B (32u) → FAC-C (33u)`, saving courier fixed dispatch cost |
| **Medicine Z** *(Epinephrine 1mg/mL)* | 20 units | 15 units | **120 units** | Balance surplus `FAC-C → FAC-A / FAC-B` while preserving donor `P80` stress safety buffers |

Beyond the `3×3` benchmark, the platform ships a **Regional Hospital Network (`6×8`: 6 facilities × 8 WHO Essential Medicines)** plus a live **CSV & Unstructured AI Text Telemetry Induction Workbench** so real-world hospital feeds execute identically through the full optimization and counterfactual digital twin pipeline.

---

## System Architecture & Diagrams

### 1. End-to-End Intelligence & Optimization Pipeline

```mermaid
flowchart LR
    A["Telemetry Sources<br/>(Seed / Live CSV / WhatsApp & EHR Text)"] --> B["Ingestion & Parsing<br/>(Shadow-Qwen JSON Extractor + Regex Fallback)"]
    B --> C["Demand Forecasting<br/>(Holt-Winters Smoothing + CUSUM Drift)"]
    C --> D["Stochastic FEFO Risk<br/>(200-Path Monte Carlo · P10 / P50 / P90)"]
    D --> E["Diagnostics & Contagion<br/>(Shortage Fingerprinter + SIS Domino Score)"]
    E --> F["SciPy HiGHS LP Solver<br/>(Min-Cost Flow + P80 Donor Guard)"]
    E --> G["EOQ & Safety Stock<br/>(Net of Inbound · 99% Vital SLA)"]
    F --> H["Multi-Stop VRP Chaining<br/>(Road Haversine Consolidation)"]
    F --> I["18-Day Counterfactual Digital Twin<br/>(AI-Managed vs Unmitigated Baseline)"]
    G --> I
    H --> J["Shadow-Qwen Copilot & AI Transfer Memos<br/>(Telemetry-Grounded Executive Action)"]
    I --> J
```

### 2. Multi-Facility FEFO Redistribution Topology (`NET-3X3`)

```mermaid
flowchart TD
    FB["FAC-B · North Regional Hub<br/>Medicine X: 100u (54.1d)<br/>Batch BX-B01 expires in 16d"] -->|"HiGHS LP Transfer: 21u<br/>15.3 km · 1.0h · Cold-Chain OK<br/>Rescues 15 Expiring Units"| FA["FAC-A · Metro Acute Care<br/>Before: 5u (3.7d · MC 100%)<br/>After: 26u (19.4d · Donor P80 Safe 42.7d)"]
    FA_Y["FAC-A · Medicine Y Surplus (80u)"] -->|"VRP Stop 1: 32u<br/>Route RTE-FAC-A (25.5 km total)"| FB_Y["FAC-B · Medicine Y Low (10u)"]
    FB_Y -->|"VRP Stop 2: 33u<br/>Saves $48.37 Courier Dispatch"| FC_Y["FAC-C · Medicine Y Low (15u)"]
    PO["EOQ + 99% SLA Procurement<br/>Reorders net of inbound LP transfers"] -->|"Lead-Time Replenishment"| FA
```

### 3. Closed-Loop Human-in-the-Loop & Shadow-Qwen Sequence

```mermaid
sequenceDiagram
    actor Director as Pharmacy Director
    participant UI as Obsidian React UI
    participant API as FastAPI + HiGHS Engine
    participant LLM as Shadow-Qwen Endpoint
    participant Twin as FEFO Digital Twin

    Director->>UI: Open Command Center / Ask AI / Inspect Transfer
    UI->>API: GET /api/snapshot or POST /api/ai/copilot
    API->>LLM: Prompt grounded with live telemetry JSON (via .env secret)
    alt Tailnet Shadow API Reachable
        LLM-->>API: Clinical reasoning / 3-bullet memo / Extracted rows
    else Offline Tailnet Fallback
        API-->>API: Deterministic grounded synthesis / Regex extractor
    end
    API-->>UI: Decision brief + model mode badge
    Director->>UI: Authorize LP Transfer & Advance 14 Days
    UI->>API: POST /api/transfers/{id}/decision + /api/advance-day
    API->>Twin: Simulate daily burn, arrivals & unmitigated baseline
    Twin-->>UI: 27 Baseline Stockouts vs 0 AI Stockouts (Counterfactual Proof)
```

---

## Live Application Snapshots

### 1. Executive Command Center & AI Decision Gate (`Overview`)
> Asymmetric Bento overview with live KPI telemetry, **P10 / P50 / P90** 14-day Monte Carlo depletion trajectory, **affectUI Decision Inbox**, and human-in-the-loop transfer authorization.

![Overview Command Center](docs/assets/screenshots/01-overview-dashboard.webp)

---

### 2. Shadow-Qwen Clinical Supply Copilot (`Ask AI`)
> Accessible from every view via the top navigation island. Answers urgency queries, prepares leadership authorization memos, and surfaces domino contagion bottlenecks directly from live backend snapshots.

![Shadow-Qwen Clinical Supply Copilot](docs/assets/screenshots/02-shadow-qwen-copilot.webp)

---

### 3. Closed-Loop 5-Stage Workflow & 14-Day Digital Twin Proof (`Workflow`)
> Interactive time-stepped twin proving intervention outcomes side-by-side: **27 stockouts / 54 missed doses without MedSupply** reduced to **0 stockouts / 0 missed doses** with AI workflow orchestration, complete with `DashMeter` progress indicators for deliveries and supplier POs. Also includes the **CSV & AI Unstructured Text Induction Workbench**.

![Closed-Loop Workflow & Digital Twin Proof](docs/assets/screenshots/03-workflow-digital-twin.webp)

---

### 4. Transfer Proposal Drawer & Live `shadow-qwen` AI Memo (`Redistribute`)
> Inspects donor post-transfer `P80` stress safety, FEFO lot allocation (`BX-B01 · 16d`), cold-chain compliance, counterfactual deltas, and on-demand **AI Authorization Memos** generated via `/api/ai/transfers/{id}/explain`.

![Transfer Drawer with Live AI Authorization Memo](docs/assets/screenshots/04-transfer-drawer-ai-memo.webp)

---

### 5. Regional Network (`6×8`) — Shortage Fingerprints & SIS Domino Contagion (`Intelligence`)
> Combines CUSUM structural break fingerprinting (`DEMAND_SURGE`, `SUPPLY_DISRUPTION`, `PANIC_HOARDING`, `CHRONIC_EROSION`) with SIS Contagion Domino scoring, causal root-cause briefs, and live openFDA drug shortage feeds.

![Regional Intelligence & Domino Contagion Diagnostic](docs/assets/screenshots/05-intelligence-domino-diagnostic.webp)

---

## Core Intelligence & AI Capabilities

1. **Predictive Stockout Engine (`Holt-Winters` + `200-Path Monte Carlo FEFO`)**
   - Combines double exponential smoothing with **200 Common-Random-Number stochastic demand paths** simulating actual batch expiration ordering (`P10`, `P50`, `P90` stockout quantiles and `P80` conservative burn rate).
2. **CUSUM Anomaly Detection & Shortage Fingerprinter**
   - Classifies every facility-SKU alert into actionable operational archetypes (`DEMAND_SURGE`, `SUPPLY_DISRUPTION`, `PANIC_HOARDING`, `CHRONIC_EROSION`) so pharmacies select the right intervention.
3. **SIS Contagion & Domino Risk Scoring**
   - Models cascading overload pressure across adjacent hospitals when an upstream facility stocks out and shifts patient volume regionally.
4. **Min-Cost Flow LP Redistribution (`SciPy HiGHS`) & VRP Route Chaining**
   - Solves globally optimal inter-facility transfers balancing transport cost, cold-chain verification (`2–8°C`), expiry rescue rewards, and donor `P80` reserve protection, then consolidates shared origins into multi-stop courier chains (`haversine_km * 1.32`).
5. **Dual-Variance Criticality Safety Stock & Net-of-Inbound EOQ**
   - Uses `99%` service level (`Z = 2.33`) for critical drugs while subtracting approved inbound transfers so procurement orders never double-order stock.
6. **Telemetry Induction Workbench (Structured CSV + Unstructured AI Text)**
   - Induces custom CSV uploads or messy shift-handoff prose/WhatsApp notes into the optimization and multi-day digital twin pipeline.

---

## Shadow-Qwen AI Integration

AI reasoning uses OpenAI-compatible chat completions (`SHADOW_API_BASE_URL`, `SHADOW_API_MODEL=shadow-qwen`, `SHADOW_API_KEY`) strictly from the Python backend (`backend/app/ai_copilot.py`):

- **Copilot Q&A (`POST /api/ai/copilot`)**: Grounds `shadow-qwen` in a compact telemetry summary of critical SKUs, domino scores, LP transfers, consolidated courier routes, and EOQ orders.
- **Transfer Authorization Memos (`POST /api/ai/transfers/{id}/explain`)**: Generates concise, audit-ready 3-bullet clinical memos verifying FEFO shelf life, coverage delta, and donor `P80` safety.
- **Unstructured Clinical Dispatch Extractor (`POST /api/ai/induce-text`)**: Converts unstructured pharmacy notes into validated `InduceRow` schemas and immediately runs optimization.
- **Zero Secret Leakage & Offline Resilience**: `.env` is excluded via `.gitignore` and never read by Vite/React. When the private tailnet host (`*.ts.net`) is disconnected, the server cleanly falls back to deterministic synthesis/regex extraction with a `grounded-fallback` indicator and zero errors.

---

## UI Craft & Component Libraries

Designed in an **Obsidian Hardware + Singular Clinical Teal (`#2dd4bf`)** workspace aesthetic using `Geist` + `Geist Mono`, machined Double-Bezel enclosures, and `@phosphor-icons/react` light/regular iconography, integrating tailored components under `frontend/src/components/ui/`:

| Library / Pattern | Integrated Primitives |
| --- | --- |
| **BoardUI** | `SegmentedControl` (`react-aria-components`), interactive `DashMeter` tick bars, `StatusDot`, `CommandPalette` (`Ctrl+K`) |
| **affectUI** | `DecisionInbox`, `SmartRecommendation` (3-bar signal strength + alternatives toggle), `ThinkingLoader`, `ChangeSummary` |
| **React Bits** | `SpotlightCard`, tabular `CountUp`, `DecryptedText` |
| **Animate UI** | `MotionHighlight` spring navigation island pill, tactile `LiquidButton` |
| **Bencho** | Frame-rate-independent damped spring `BenchoTactileSlider`, optional Web Audio synthesized micro-clicks |
| **Skiper UI** | `SkiperExpandStrip` horizontal facility expansion accordion |

---

## API Reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Engine status, active scenario, and `shadow-qwen` configuration state (no secrets exposed) |
| `GET` | `/api/snapshot` | Full `DashboardSnapshot` (predictions, LP transfers, VRP routes, EOQ orders, metrics) |
| `POST` | `/api/simulate` | Apply live demand surge, lead-time delay, safety buffer, or donor reserve sliders |
| `POST` | `/api/advance-day` | Step the paired FEFO digital twin forward `1..30` days |
| `POST` | `/api/induce` | Induce real-world hospital stock datasets via CSV or JSON rows |
| `POST` | `/api/ai/induce-text` | Parse unstructured clinical dispatch text via `shadow-qwen` and induce into the engine |
| `POST` | `/api/ai/copilot` | Ask telemetry-grounded operational or executive memo questions |
| `POST` | `/api/ai/transfers/{id}/explain` | Generate a 3-bullet `shadow-qwen` clinical authorization brief for a transfer |
| `POST` | `/api/transfers/{id}/decision` | Authorize (`approve`) or dismiss (`dismiss`) a transfer proposal |
| `POST` | `/api/procurements/{id}/decision` | Issue or dismiss an EOQ purchase order |
| `POST` | `/api/inventory/adjust` | Log a manual FEFO stock arrival or consumption adjustment |
| `GET` | `/api/fda-shortages` | Fetch live openFDA Drug Shortages context with WHO EML offline reference fallback |

---

## Project Structure

```text
Project-MedSupply/
├── backend/
│   ├── app/
│   │   ├── main.py             # FastAPI app + OWASP security headers, body/rate limits & AI routes
│   │   ├── models.py           # Strict Pydantic v2 telemetry & API schemas (`extra="forbid"`)
│   │   ├── engine.py           # State lifecycle, FEFO lot deduction & multi-day digital twin
│   │   ├── optimizer.py        # Holt-Winters, HiGHS LP redistribution, EOQ & causal briefs
│   │   ├── ingestion.py        # CWE-1236 CSV sanitization & induced telemetry builders
│   │   ├── intelligence.py     # 200-path MC FEFO, CUSUM, Fingerprinter, Domino SIS, VRP
│   │   ├── ai_copilot.py       # Hardened httpx Shadow-Qwen client (SSRF + DNS guard)
│   │   └── data_seed.py        # NET-3X3 benchmark & WHO EML Regional (6x8) datasets
│   ├── tests/
│   │   └── test_engine.py      # 23 pytest tests (LP, FEFO, OWASP 413/429, SSRF, concurrency, AI)
│   ├── pyproject.toml          # Dependencies + Ruff, strict Mypy, Bandit & coverage config
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/         # AiCopilotModal, TransferDrawer, workflow/{...}, __tests__/
│   │   ├── hooks/              # useSupplyWorkspace.ts + __tests__/useSupplyWorkspace.test.tsx
│   │   ├── pages/              # DashboardView, WorkflowView, ReportsView, __tests__/workspaceViews.test.tsx
│   │   ├── styles/             # ui-primitives.css (externalized CSS for strict CSP)
│   │   ├── engine/             # apiClient.ts, localEngine.ts, forecastMath.ts, seedDatasets.ts, __tests__/
│   │   ├── types/supply.ts     # Shared TypeScript interfaces mirroring backend models
│   │   ├── utils/              # csvExport.ts (CWE-1236 safe), useModalA11y.ts (focus trap), cx.ts
│   │   └── App.tsx
│   ├── eslint.config.js        # ESLint 9 + jsx-a11y + react-hooks static quality gate
│   └── package.json
├── .github/workflows/ci.yml    # Automated Ruff, Mypy, Bandit, Pytest, ESLint, Vitest & Build CI
├── docs/assets/                # PNG partner logos + compressed WebP website snapshots
├── .env.example                # Non-secret Shadow-Qwen config template
├── .gitignore                  # Protects .env, .vercel, and build caches from git
├── .vercelignore               # Keeps local dev caches out of Vercel uploads
├── vercel.json                 # Vercel Services config (Vite frontend + FastAPI backend)
├── LICENSE                     # MIT License
├── start-dev.ps1               # Windows one-command launcher (FastAPI + Vite)
└── README.md
```

---

## Quick Start

### Prerequisites
- **Python 3.11+** (`fastapi`, `uvicorn`, `scipy`, `numpy`, `pydantic`, `pytest`)
- **Node.js 18+** & `npm`

### 1. Configure Environment (`.env`)
Copy `.env.example` to `.env` in the repository root and set your Shadow API key *(never commit `.env`)*:

```env
SHADOW_API_BASE_URL=https://shadow-api.tail200b02.ts.net/v1
SHADOW_API_MODEL=shadow-qwen
SHADOW_API_KEY=your_api_key_here
```

### 2. Start Backend & Frontend

**Option A — Windows PowerShell (One-Click):**
```powershell
./start-dev.ps1
```

**Option B — Manual Setup:**
```bash
# Terminal 1: FastAPI Optimization & AI Backend
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2: React + Vite Frontend (proxies /api/* -> :8000)
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

---

## Verification & Tests

Run both verification suites (backend pytest: 23 tests covering HiGHS LP matching, FEFO expiry rescue, counterfactual twin, CSV/formula bypass sanitization, SSRF & DNS guards, OWASP 413/429/extra-forbid validation, security headers, concurrency, and mocked Shadow-Qwen paths; frontend Vitest: 21 tests across `LocalSupplyEngine`, `apiClient`, `useSupplyWorkspace`, UI accessibility primitives, and all 8 workspace pages):

```bash
# Backend static quality, typecheck, security scan & test coverage (23 tests)
cd backend
ruff check app tests
mypy app
bandit -r app
pytest --cov=app --cov-fail-under=90

# Frontend lint, typecheck, and coverage test suite (21 tests)
cd frontend
npm run lint
npm run typecheck
npm run test:coverage
```

Build and type-check the frontend production bundle:

```bash
cd frontend
npm run build
```

---

## License

Released under the [MIT License](LICENSE). Telemetry and simulations are decision-support tools; licensed pharmacist authorization is required before physical inventory redistribution.
