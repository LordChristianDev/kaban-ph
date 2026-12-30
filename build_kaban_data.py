#!/usr/bin/env python3
"""
Build static KabanPH JSON slices from:
  gaa-2000-2026.parquet
  coverage.parquet
  series.json

Install: python3 -m pip install duckdb
Run from the folder containing these inputs:
  python3 build_kaban_data.py

No overlapping grains are combined. Agency and expense outputs are separately
aggregated from exactly GRAIN_FOR_DETAIL. The output retains budget_scope and
quality_status on every row. National/department series are copied separately
from series.json.
"""
from __future__ import annotations
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
GAA = ROOT / "gaa-2000-2026.parquet"
COVERAGE = ROOT / "coverage.parquet"
SERIES = ROOT / "series.json"
OUT = ROOT / "data"
GRAIN_FOR_DETAIL = "program_operunit_fund_expense_object"

def require(path: Path) -> None:
    if not path.exists():
        raise FileNotFoundError(f"Required input not found: {path.name} (place it beside build_kaban_data.py)")

def rows_as_dicts(cursor):
    columns = [item[0] for item in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]

def write_json(name: str, payload) -> None:
    path = OUT / name
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {path.relative_to(ROOT)} ({path.stat().st_size:,} bytes)")

def main() -> int:
    for p in (GAA, COVERAGE, SERIES):
        require(p)
    try:
        import duckdb
    except ImportError:
        print("DuckDB is required. Install with: python3 -m pip install duckdb", file=sys.stderr)
        return 2

    OUT.mkdir(exist_ok=True)
    series = json.loads(SERIES.read_text(encoding="utf-8"))
    # Keep the national and department series separate from Parquet detail.
    write_json("national.json", {
        "source": series.get("source"),
        "years": series.get("years", []),
        "national": series.get("national", []),
    })
    write_json("departments.json", {
        "source": series.get("source"),
        "departments": series.get("departments", []),
    })

    con = duckdb.connect(database=":memory:")
    gaa = str(GAA).replace("'", "''")
    coverage = str(COVERAGE).replace("'", "''")

    # Aggregation is restricted to one grain. Scope and quality remain dimensions,
    # so separate scopes/statuses never collapse into a misleading single figure.
    agency_rows = rows_as_dicts(con.execute(f"""
      SELECT fy, department_dsc AS department, agency_dsc AS agency,
             grain, budget_scope, quality_status, SUM(amount)::BIGINT AS amount,
             COUNT(*)::BIGINT AS source_rows
      FROM read_parquet('{gaa}')
      WHERE grain = '{GRAIN_FOR_DETAIL}'
        AND agency_dsc IS NOT NULL AND TRIM(agency_dsc) <> ''
      GROUP BY fy, department_dsc, agency_dsc, grain, budget_scope, quality_status
      ORDER BY fy DESC, department, agency
    """))
    write_json("agencies.json", {"grain": GRAIN_FOR_DETAIL, "rows": agency_rows})

    expense_rows = rows_as_dicts(con.execute(f"""
      SELECT fy, department_dsc AS department,
             COALESCE(expense_dsc, expense_code, 'Unclassified') AS expense,
             grain, budget_scope, quality_status, SUM(amount)::BIGINT AS amount,
             COUNT(*)::BIGINT AS source_rows
      FROM read_parquet('{gaa}')
      WHERE grain = '{GRAIN_FOR_DETAIL}'
      GROUP BY fy, department_dsc, COALESCE(expense_dsc, expense_code, 'Unclassified'),
               grain, budget_scope, quality_status
      ORDER BY fy DESC, department, expense
    """))
    write_json("expenses.json", {"grain": GRAIN_FOR_DETAIL, "rows": expense_rows})

    coverage_rows = rows_as_dicts(con.execute(f"""
      SELECT * FROM read_parquet('{coverage}') ORDER BY year
    """))
    write_json("coverage.json", {"rows": coverage_rows})

    # Metadata documents available grains/statuses for transparent inspection.
    meta = rows_as_dicts(con.execute(f"""
      SELECT grain, budget_scope, quality_status, COUNT(*)::BIGINT AS source_rows
      FROM read_parquet('{gaa}')
      GROUP BY grain, budget_scope, quality_status
      ORDER BY grain, budget_scope, quality_status
    """))
    write_json("meta.json", {
      "detail_grain": GRAIN_FOR_DETAIL,
      "grain_scope_quality_counts": meta,
      "warning": "Grains overlap. Never add totals across grains. Scope/status groups are separate."
    })
    con.close()
    print("Done. Copy the generated data/ folder with the static site for deployment.")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
