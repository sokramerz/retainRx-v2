# RetainRx — Buprenorphine Retention Clinical Support System

Full-stack clinical decision support tool for predicting and preventing 90-day 
buprenorphine dropout. Deployed across Florida hospital networks.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         HOSPITAL NETWORK                        │
│  EHR (Epic/Cerner) → CSV/FHIR Export → Secure SFTP Drop Zone  │
└──────────────────────────────┬──────────────────────────────────┘
                               │ batch upload (nightly or manual)
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                        DATA PIPELINE                            │
│  ingest.py → normalize.py → validate.py → model_inference.py  │
│  Writes to PostgreSQL · Triggers alert engine                  │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────┐
│           BACKEND  (FastAPI)             │
│  /api/patients    — CRUD + risk scores   │
│  /api/alerts      — alert queue + rules  │
│  /api/analytics   — population metrics  │
│  /api/pipeline    — trigger imports      │
│  /api/auth        — JWT authentication  │
└──────────────────────────────┬───────────┘
                               │ REST JSON
                               ▼
┌──────────────────────────────────────────┐
│           FRONTEND  (React + Vite)       │
│  Command Center · Patient Panel          │
│  Patient Profile · Alerts Inbox          │
│  Population Analytics · Alert Rules     │
└──────────────────────────────────────────┘
```

## Stack

| Layer      | Technology             | Why                                          |
|------------|------------------------|----------------------------------------------|
| Frontend   | React 18 + TypeScript  | Component model, strong typing for clinical  |
| Styling    | Tailwind CSS           | Rapid, consistent clinical UI                |
| Charts     | D3.js v7               | Full control for research-grade visualizations|
| Backend    | FastAPI (Python)       | Native to your model stack, async, fast      |
| Database   | PostgreSQL 15          | ACID, audit logging, row-level security      |
| ORM        | SQLAlchemy 2.0         | Async-compatible, typed                      |
| Auth       | JWT + bcrypt           | Stateless, role-based (physician/coordinator)|
| ML Serving | XGBoost (joblib pkl)   | Your existing model, inline inference        |
| Pipeline   | Python ETL workers     | Pandas + custom normalizers per EHR format   |
| Deployment | Docker Compose         | Single-command local + production parity     |

## HIPAA Compliance Notes

- No PHI leaves the hospital network perimeter
- All data encrypted at rest (PostgreSQL encryption) and in transit (TLS)
- Audit log table records every read/write with user ID and timestamp
- Role-based access: physicians see their panel only; admins see all
- Separate IRB-approved research schema (de-identified) vs clinical schema
- Data retention policy: configurable per institution (default 7 years)

## Directory Structure

```
retainrx/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app entry point
│   │   ├── config.py            # Settings (env vars)
│   │   ├── database.py          # SQLAlchemy async engine
│   │   ├── models/              # SQLAlchemy ORM models
│   │   │   ├── patient.py
│   │   │   ├── alert.py
│   │   │   ├── user.py
│   │   │   └── audit.py
│   │   ├── api/                 # FastAPI routers
│   │   │   ├── patients.py
│   │   │   ├── alerts.py
│   │   │   ├── analytics.py
│   │   │   ├── pipeline.py
│   │   │   └── auth.py
│   │   └── services/            # Business logic
│   │       ├── model_service.py # XGBoost inference
│   │       ├── alert_engine.py  # Alert rule evaluation
│   │       └── pipeline_service.py
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx
│   │   ├── components/          # Shared UI
│   │   ├── pages/               # Route-level pages
│   │   │   ├── CommandCenter.tsx
│   │   │   ├── PatientPanel.tsx
│   │   │   ├── PatientProfile.tsx
│   │   │   ├── AlertsInbox.tsx
│   │   │   ├── Analytics.tsx
│   │   │   └── AlertRules.tsx
│   │   ├── hooks/               # Data fetching hooks
│   │   └── lib/                 # API client, types
│   ├── package.json
│   └── Dockerfile
├── pipeline/
│   ├── ingest.py                # File watcher + parser dispatch
│   ├── normalizers/
│   │   ├── epic.py              # Epic CSV → canonical schema
│   │   ├── cerner.py            # Cerner CSV → canonical schema
│   │   └── fhir.py              # FHIR R4 bundle → canonical schema
│   ├── validate.py              # Schema validation + QA checks
│   ├── features.py              # Feature engineering (T0 + T14)
│   └── model_inference.py       # Load pkl, run prediction, write scores
├── docker-compose.yml
└── README.md
```

## Quick Start

```bash
# 1. Clone and configure
cp .env.example .env
# Edit .env: DATABASE_URL, SECRET_KEY, MODEL_PATH

# 2. Start everything
docker-compose up -d

# 3. Initialize database
docker-compose exec backend python -m app.database init

# 4. Load sample data (development only)
docker-compose exec pipeline python seed.py

# 5. Open dashboard
open http://localhost:3000
```
