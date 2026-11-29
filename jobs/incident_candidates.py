"""Turn TCU closures into candidate rows for data/incidents.csv (read only).

  jobs/.venv/bin/python jobs/incident_candidates.py              # write data/incident_candidates.csv
  jobs/.venv/bin/python jobs/incident_candidates.py --dry-run    # print only, write nothing
  jobs/.venv/bin/python jobs/incident_candidates.py --include-demo  # also the seeded demo updates

Our incident history (data/incidents.csv) only grows by hand, and every row
needs a source, a quote and a second person's check (BUILD_PROMPT section 14).
This script does the first, boring part: it reads the official updates TCU
posted in the app and suggests one candidate row per closed zone.

* A "closure" update opens a closure for its zone (no zone = all 6 zones); the
  next "reopened" update for that zone closes it. Edited updates count once
  (only the current version is read), deleted ones not at all.
* The hazard is suggested from confirmed, not hidden road reports in that zone,
  from 12 h before the closure to its reopening (or 12 h after it, if it is
  still closed). No matching report: the hazard is left empty.
* Updates whose title starts with "Demo" (scripts/seed-demo.mts) are skipped
  unless --include-demo is given; those rows get is_demo = true.
* A zone and date already in data/incidents.csv is skipped.

The rows use the incidents.csv columns, so a person can move one across after
checking it. Fields only a person can fill from the source stay empty: date
basis, place, coordinates, the evidence quote, the published date, added_by.
The closure hours go into notes, not hours_closed: a number is only filled
when the evidence quote contains it (section 14, "no quote, no number").
Nothing here writes to the database; verified_by is always empty.
"""

from __future__ import annotations

import argparse
import csv
import os
import sys
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

ROOT = Path(__file__).resolve().parents[1]
JOBS = ROOT / "jobs"
INCIDENTS = ROOT / "data" / "incidents.csv"
OUT = ROOT / "data" / "incident_candidates.csv"

sys.path.insert(0, str(ROOT / "scripts"))
from validate_incidents import COLUMNS, HAZARDS  # noqa: E402

ALL_ZONES = (1, 2, 3, 4, 5, 6)
IST = timezone(timedelta(hours=5, minutes=30))  # India has no daylight saving
REPORT_WINDOW = timedelta(hours=12)
NOTES_MAX = 500  # validate_incidents.MAX_LEN["notes"]
# Most common hazard first; on a tie, this order (the hazard_type enum's).
HAZARD_ORDER = ["landslide", "rockfall", "flash_flood", "snow_ice", "accident", "other"]
assert set(HAZARD_ORDER) == HAZARDS


@dataclass(frozen=True)
class Update:
    id: str
    zone_id: int | None
    kind: str
    title: str
    source_url: str
    source_name: str
    issued_at: datetime


@dataclass(frozen=True)
class Report:
    zone_id: int | None
    hazard_type: str
    created_at: datetime
    is_demo: bool


@dataclass
class Closure:
    zone_id: int
    opened: Update
    reopened: Update | None = None
    repeats: list[Update] = field(default_factory=list)  # more closures while already closed


def parse_time(value: str) -> datetime:
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def is_demo_update(u: Update) -> bool:
    return u.title.strip().lower().startswith("demo")


def closures(updates: Iterable[Update]) -> list[Closure]:
    """Pair each zone's closure with the next reopening, oldest first.
    The same rule as src/shared/closures.ts, kept per zone over time."""
    open_now: dict[int, Closure] = {}
    done: list[Closure] = []
    for u in sorted(updates, key=lambda x: x.issued_at):
        if u.kind not in ("closure", "reopened"):
            continue
        for z in ALL_ZONES if u.zone_id is None else (u.zone_id,):
            current = open_now.get(z)
            if u.kind == "closure":
                if current:
                    current.repeats.append(u)
                else:
                    open_now[z] = Closure(z, u)
            elif current:
                current.reopened = u
                done.append(open_now.pop(z))
    done.extend(open_now.values())
    return sorted(done, key=lambda c: (c.opened.issued_at, c.zone_id))


def suggest_hazard(c: Closure, reports: Iterable[Report]) -> tuple[str, int]:
    """The most reported hazard in the zone around the closure, and how many reports."""
    start = c.opened.issued_at - REPORT_WINDOW
    end = c.reopened.issued_at if c.reopened else c.opened.issued_at + REPORT_WINDOW
    counts = Counter(r.hazard_type for r in reports
                     if r.zone_id == c.zone_id and start <= r.created_at <= end and r.hazard_type in HAZARDS)
    if not counts:
        return "", 0
    best = max(HAZARD_ORDER, key=lambda h: (counts[h], -HAZARD_ORDER.index(h)))
    return best, counts[best]


def ist_date(t: datetime) -> str:
    return t.astimezone(IST).date().isoformat()


def candidate_row(c: Closure, hazard: str, n_reports: int, demo: bool) -> dict[str, str]:
    start = ist_date(c.opened.issued_at)
    notes = [f"Candidate from TCU update {c.opened.id[:8]} ({c.opened.title[:80]})."]
    if c.reopened:
        hours = (c.reopened.issued_at - c.opened.issued_at).total_seconds() / 3600
        notes.append(f"Reopened by update {c.reopened.id[:8]}: about {hours:.1f} h by the app's updates; "
                     "fill hours_closed only if the source quote says it.")
    else:
        notes.append("No reopening posted yet.")
    if hazard:
        notes.append(f"Hazard suggested from {n_reports} confirmed report(s) in zone {c.zone_id}.")
    else:
        notes.append("Hazard: no confirmed report matched; take it from the source.")
    if c.repeats:
        notes.append(f"{len(c.repeats)} more closure update(s) for this zone before it reopened.")
    notes.append("Check every field against the source before moving it to incidents.csv.")
    row = {col: "" for col in COLUMNS}
    second = c.reopened.source_url if c.reopened and c.reopened.source_url != c.opened.source_url else ""
    row.update({
        "id": f"inc-{start}-z{c.zone_id}-{hazard}" if hazard else "",
        "event_start_date": start,
        "event_end_date": ist_date(c.reopened.issued_at) if c.reopened else "",
        "zone_id": str(c.zone_id),
        "hazard_type": hazard,
        "source_url": c.opened.source_url,
        "source_publisher": c.opened.source_name,
        "second_source_url": second,
        "notes": " ".join(notes)[:NOTES_MAX],
        "is_demo": "true" if demo else "false",
    })
    return row


def known_keys(rows: Iterable[dict[str, str]]) -> set[tuple[str, str]]:
    """(date, zone) pairs already in incidents.csv, whatever the hazard."""
    return {(r["event_start_date"], r["zone_id"]) for r in rows}


def build_candidates(updates: list[Update], reports: list[Report], known: set[tuple[str, str]],
                     include_demo: bool = False) -> tuple[list[dict[str, str]], list[str]]:
    """Candidate rows, plus one line for each closure that was skipped and why."""
    demo_ids = {u.id for u in updates if is_demo_update(u)}
    kept = [u for u in updates if include_demo or u.id not in demo_ids]
    usable = [r for r in reports if include_demo or not r.is_demo]
    rows: list[dict[str, str]] = []
    skipped: list[str] = []
    for c in closures(kept):
        key = (ist_date(c.opened.issued_at), str(c.zone_id))
        if key in known:
            skipped.append(f"zone {c.zone_id} on {key[0]}: already in incidents.csv")
            continue
        hazard, n = suggest_hazard(c, usable)
        rows.append(candidate_row(c, hazard, n, c.opened.id in demo_ids))
    if not include_demo and demo_ids:
        skipped.append(f"{len(demo_ids)} demo update(s) skipped (use --include-demo to see them)")
    return rows, skipped


# --- database and files ------------------------------------------------------

def to_update(r: dict[str, Any]) -> Update:
    return Update(id=r["id"], zone_id=r["zone_id"], kind=r["kind"], title=r["title"] or "",
                  source_url=r["source_url"] or "", source_name=r["source_name"] or "",
                  issued_at=parse_time(r["issued_at"]))


def to_report(r: dict[str, Any]) -> Report:
    return Report(zone_id=r["zone_id"], hazard_type=r["hazard_type"],
                  created_at=parse_time(r["created_at"]), is_demo=bool(r["is_demo"]))


def read_database() -> tuple[list[Update], list[Report]]:
    from risk.db import Supabase

    try:
        from dotenv import load_dotenv

        load_dotenv(JOBS / ".env", override=False)  # local runs only
    except ImportError:
        pass
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        raise SystemExit("ERROR: SUPABASE_URL and SUPABASE_SECRET_KEY must be set (jobs/.env).")
    db = Supabase(url, key)
    try:
        # Current versions only: an edit soft-deletes the old version.
        updates = db.select("official_updates", {
            "select": "id,zone_id,kind,title,source_url,source_name,issued_at",
            "kind": "in.(closure,reopened)",
            "deleted_at": "is.null",
            "order": "issued_at.asc",
        })
        reports = db.select("reports", {
            "select": "zone_id,hazard_type,created_at,is_demo",
            "status": "eq.confirmed",
            "hidden_reason": "is.null",
        })
    finally:
        db.close()
    return [to_update(u) for u in updates], [to_report(r) for r in reports]


def read_incidents(path: Path = INCIDENTS) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_rows(rows: list[dict[str, str]], path: Path) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(rows)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Suggest incidents.csv rows from TCU closures (read only).")
    ap.add_argument("--dry-run", action="store_true", help="print the candidates, write no file")
    ap.add_argument("--include-demo", action="store_true", help="also use the seeded demo updates and reports")
    ap.add_argument("--out", type=Path, default=OUT, help=f"where to write (default {OUT.relative_to(ROOT)})")
    args = ap.parse_args(argv)

    updates, reports = read_database()
    rows, skipped = build_candidates(updates, reports, known_keys(read_incidents()), args.include_demo)
    print(f"read {len(updates)} closure/reopening update(s) and {len(reports)} confirmed report(s)")
    for line in skipped:
        print(f"skipped: {line}")
    for r in rows:
        print(f"candidate: zone {r['zone_id']} from {r['event_start_date']}"
              f"{' to ' + r['event_end_date'] if r['event_end_date'] else ''},"
              f" hazard {r['hazard_type'] or '(fill in)'}, source {r['source_url']}")
    if args.dry_run:
        print(f"dry run: {len(rows)} candidate(s); wrote nothing")
        return 0
    write_rows(rows, args.out)
    print(f"wrote {len(rows)} candidate(s) to {args.out}. Next: check each against its source, fill the empty "
          "fields, move it to data/incidents.csv, run scripts/validate_incidents.py and the checklist.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
