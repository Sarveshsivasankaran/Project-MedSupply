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
   - Generates causal root-cause explanations, counterfactual impact analyses, live surge/delay/blockage simulations, and optional openFDA Drug Shortages context.

---

## Built-in Benchmark & Regional Scenarios

- **3-Facility Challenge Benchmark (`challenge`)**: Exact implementation of Facility A, B, and C with Medicines X, Y, and Z (`Fac A: X=5, Y=80, Z=20`; `Fac B: X=100, Y=10, Z=15`; `Fac C: X=20, Y=15, Z=120`), demonstrating Facility A running out of Medicine X in ~4 days while Facility B holds stranded near-expiry Medicine X stock.
- **Metro Regional Network (`regional`)**: 6 healthcare facilities and 8 WHO Essential Medicines List (EML) drugs including cold-chain biologics (Insulin Glargine, Oxytocin).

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
