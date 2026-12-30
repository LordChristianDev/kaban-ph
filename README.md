# KabanPH — SUC & Agency Budget Glance

A static, source-aware Philippine GAA budget explorer. Built with vanilla HTML, CSS and JavaScript. No backend, database, login, or build framework.

## Project files

```text
KabanPH/
├── index.html
├── styles.css
├── app.js
├── build_kaban_data.py
├── README.md
├── series.json                 # input: national + department series
├── gaa-2000-2026.parquet       # input: detailed GAA extract
├── coverage.parquet            # input: annual coverage notes
└── data/                       # generated JSON slices
    ├── national.json
    ├── departments.json
    ├── agencies.json
    ├── expenses.json
    ├── coverage.json
    └── meta.json
```

The three input data files are intentionally not fabricated or bundled. Place your own source files beside the Python builder. The initial `data/` folder is empty; the site will show explicit missing-data messages until real data is generated.

## Build the data

Requires Python 3.9+ and DuckDB:

```bash
python3 -m pip install duckdb pandas
python3 build_kaban_data.py
```

The builder reads `gaa-2000-2026.parquet`, `coverage.parquet`, and `series.json`, then writes JSON files to `data/`.

The national and department series are kept separate from the Parquet detail. Agency and expense slices are aggregated from exactly one grain:

`program_operunit_fund_expense_object`

Every detailed output row retains `grain`, `budget_scope`, and `quality_status`. The builder never combines overlapping grains. Separate budget scopes and reconciliation statuses remain separate rows. The app's default detail view filters to `existing_gaa_extract_scope` and `reconciled_to_existing_extract`; it does not imply independent PDF reconciliation.

## Run locally

From this folder:

```bash
python3 -m http.server 8080
```

Open <http://localhost:8080>. Do not open `index.html` directly from Finder; browsers need HTTP to load JSON files.

## Interpretation notes

- Appropriations are not obligations, disbursements or actual expenditures.
- Grain levels overlap. Do not sum department totals, agency totals, program totals and detailed records together.
- `existing_gaa_extract_scope` is a scope label, not a claim of independent PDF reconciliation.
- `reconciled_to_existing_extract`, `source_normalized_pending_pdf_reconciliation`, and `vision_control_reconciled_pending_review` are distinct source quality labels.
- Missing, null, reenacted and partial-coverage years are not silently converted to zero.
- CSS bars are proportional visualizations of loaded values; they are not independent estimates.
