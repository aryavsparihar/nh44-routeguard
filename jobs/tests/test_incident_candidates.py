"""Tests for jobs/incident_candidates.py: fake rows only, no network."""

from __future__ import annotations

import csv
from datetime import datetime, timedelta, timezone
from pathlib import Path

import incident_candidates as ic
from validate_incidents import COLUMNS

T0 = datetime(2026, 7, 10, 3, 0, tzinfo=timezone.utc)  # 08:30 IST on 10 July
H = timedelta(hours=1)


def upd(id_: str, kind: str, at: datetime, zone: int | None = 3, title: str = "Road closed at Ramban",
        url: str = "https://example.org/tcu/1", name: str = "TCU Jammu") -> ic.Update:
    return ic.Update(id=id_, zone_id=zone, kind=kind, title=title, source_url=url, source_name=name, issued_at=at)


def rep(hazard: str, at: datetime, zone: int | None = 3, demo: bool = False) -> ic.Report:
    return ic.Report(zone_id=zone, hazard_type=hazard, created_at=at, is_demo=demo)


def test_closure_pairs_with_next_reopening():
    cs = ic.closures([upd("b", "reopened", T0 + 30 * H), upd("a", "closure", T0)])
    assert len(cs) == 1
    assert cs[0].zone_id == 3 and cs[0].opened.id == "a"
    assert cs[0].reopened is not None and cs[0].reopened.id == "b"


def test_reopening_without_closure_is_ignored_and_open_closure_kept():
    cs = ic.closures([upd("r", "reopened", T0 - H), upd("c", "closure", T0)])
    assert [(c.opened.id, c.reopened) for c in cs] == [("c", None)]


def test_second_closure_while_closed_is_a_repeat_not_a_new_row():
    cs = ic.closures([upd("a", "closure", T0), upd("b", "closure", T0 + 2 * H), upd("c", "reopened", T0 + 5 * H)])
    assert len(cs) == 1 and [u.id for u in cs[0].repeats] == ["b"]


def test_whole_road_closure_opens_every_zone():
    cs = ic.closures([upd("a", "closure", T0, zone=None), upd("b", "reopened", T0 + H, zone=4)])
    assert [c.zone_id for c in cs] == [1, 2, 3, 4, 5, 6]
    assert [c.zone_id for c in cs if c.reopened] == [4]


def test_hazard_is_most_reported_in_zone_and_window():
    c = ic.closures([upd("a", "closure", T0), upd("b", "reopened", T0 + 10 * H)])[0]
    reports = [
        rep("landslide", T0 - 2 * H), rep("rockfall", T0 + H), rep("rockfall", T0 + 3 * H),
        rep("landslide", T0 - 13 * H),           # before the 12 h window
        rep("landslide", T0 + 2 * H, zone=4),    # other zone
        rep("landslide", T0 + 11 * H),           # after the reopening
    ]
    assert ic.suggest_hazard(c, reports) == ("rockfall", 2)


def test_hazard_tie_uses_enum_order():
    c = ic.closures([upd("a", "closure", T0)])[0]
    assert ic.suggest_hazard(c, [rep("rockfall", T0), rep("landslide", T0 + H)]) == ("landslide", 1)


def test_no_reports_leaves_hazard_and_id_empty():
    rows, _ = ic.build_candidates([upd("a", "closure", T0)], [], set())
    assert rows[0]["hazard_type"] == "" and rows[0]["id"] == ""
    assert "take it from the source" in rows[0]["notes"]


def test_row_has_exactly_the_incidents_columns_and_nothing_verified():
    rows, _ = ic.build_candidates([upd("a", "closure", T0), upd("b", "reopened", T0 + 30 * H, url="https://x/2")],
                                  [rep("landslide", T0)], set())
    r = rows[0]
    assert list(r) == COLUMNS
    assert r["id"] == "inc-2026-07-10-z3-landslide"
    assert r["event_end_date"] == "2026-07-11"
    assert r["second_source_url"] == "https://x/2"
    for col in ("verified_by", "verified_on", "evidence_quote", "added_by", "hours_closed", "confidence"):
        assert r[col] == ""
    assert "about 30.0 h" in r["notes"] and len(r["notes"]) <= ic.NOTES_MAX
    assert r["is_demo"] == "false"


def test_dates_are_ist_not_utc():
    late = datetime(2026, 7, 10, 20, 0, tzinfo=timezone.utc)  # 01:30 IST on 11 July
    assert ic.ist_date(late) == "2026-07-11"
    assert ic.parse_time("2026-07-10T20:00:00+00:00") == late
    assert ic.parse_time("2026-07-10T20:00:00Z") == late


def test_demo_updates_and_reports_skipped_unless_asked():
    updates = [upd("d", "closure", T0, title="Demo update: Ramban closed")]
    reports = [rep("landslide", T0, demo=True)]
    rows, skipped = ic.build_candidates(updates, reports, set())
    assert rows == [] and "1 demo update(s) skipped" in skipped[0]
    rows, _ = ic.build_candidates(updates, reports, set(), include_demo=True)
    assert rows[0]["is_demo"] == "true" and rows[0]["hazard_type"] == "landslide"


def test_zone_and_date_already_in_incidents_is_skipped():
    rows, skipped = ic.build_candidates([upd("a", "closure", T0)], [], {("2026-07-10", "3")})
    assert rows == [] and "already in incidents.csv" in skipped[0]


def test_known_keys_read_from_the_real_csv():
    keys = ic.known_keys(ic.read_incidents())
    assert keys and all(len(d) == 10 and z in "123456" for d, z in keys)


def test_write_rows_round_trips(tmp_path: Path):
    rows, _ = ic.build_candidates([upd("a", "closure", T0)], [rep("snow_ice", T0)], set())
    out = tmp_path / "c.csv"
    ic.write_rows(rows, out)
    with out.open(newline="", encoding="utf-8") as f:
        back = list(csv.DictReader(f))
    assert back == rows
