# Project MedSupply — AI Medicine Supply Intelligence Platform

**Predict • Plan • Prevent**

An AI-powered healthcare supply-chain intelligence platform that predicts essential medicine stockouts, detects stranded near-expiry inventory via **FEFO (First-Expired, First-Out)** lot simulation, and computes optimal inter-facility redistribution using **Linear Programming (`scipy.optimize.linprog` / HiGHS)**.

---

## Core Capabilities

1. **Predictive Stockout Intelligence**
   - Uses Holt-Winters double exponential smoothing on 30-day consumption histories to estimate daily burn rates, demand trends, days-to-stockout, and 90% confidence intervals.
2. **FEFO Medicine Expiry Intelligence**
   - Tracks batch/lot-level expiry dates and simulates FEFO depletion against predicted consumption to surface **stranded surplus units** that would expire unused without intervention.
3. **Smart Resource Redistribution (Linear Programming)**
   - Solves a multi-facility Min-Cost Flow / LP optimization problem balancing transport cost, cold-chain compatibility (`2–8°C`), donor reserve floors, and expiry rescue priority.
4. **Intelligent Procurement Planning (EOQ + Dynamic ROP)**
   - Computes Economic Order Quantity (EOQ) and lead-time-adjusted Reorder Points **net of approved inbound transfers** to prevent over-ordering.
5. **Explainable AI Decision Intelligence & What-If Simulator**
   - Generates causal root-cause explanations, counterfactual impact analyses, live surge/delay/blockage simulations, and live **openFDA Drug Shortages** context.

---

## UI Architecture & Component Libraries

Designed in an **Obsidian Hardware + Singular Clinical Teal (`#2dd4bf`)** aesthetic with `Geist` + `Geist Mono` typography, Double-Bezel machined enclosures, asymmetric Bento grids, and `@phosphor-icons/react` iconography, integrating genuine primitives from:
- **BoardUI** (`react-aria-components` `SegmentedControl`, interactive rising-dash `DashMeter`, `StatusDot`, `CommandPalette` `Ctrl+K`)
- **affectUI** (`DecisionInbox`, `SmartRecommendation` with 3-bar confidence signal & alternatives, `ThinkingLoader`, `ChangeSummary`)
- **React Bits** (`SpotlightCard`, `CountUp`, `DecryptedText`)
- **Animate UI** (`MotionHighlight` spring navigation island, `LiquidButton`)
- **Bencho** (frame-rate-independent damped spring `BenchoTactileSlider`, Liquid Glass refraction island, optional Web Audio tactile micro-clicks)
- **Skiper UI** (`SkiperExpandStrip` horizontal facility telemetry accordion)

---

## Quick Start

### 1. Start the FastAPI Optimization Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Start the React + Vite Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. (On Windows PowerShell, you can also run `./start-dev.ps1` from the project root.)

### Run Backend Tests
```bash
cd backend
python -m pytest -v
```
