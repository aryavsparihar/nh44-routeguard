"""Tunnel cells: which corridor cells are wholly inside a road tunnel, and how they score. No network."""

import csv
import json
from dataclasses import replace
from pathlib import Path

import h3
import pytest

import run_risk
from helpers import T, series, spread
from risk.config import HAZARDS, load_config, load_reason_codes
from risk.hexes import read_hexes
from risk.tunnels import HEX_TUNNELS, Tunnel, build, project_on_line, tunnel_cells, tunnels_on_line

DATA = Path(__file__).resolve().parents[2] / "data"
CFG = load_config()
POINTS = run_risk.load_points()
LINE = json.loads((DATA / "nh44_line.json").read_text())["points"]
SPEC = json.loads((DATA / "tunnels.json").read_text())


def committed() -> dict[str, str]:
    with (DATA / HEX_TUNNELS).open(newline="") as f:
        return {r["h3_index"]: r["tunnel_id"] for r in csv.DictReader(f)}


def test_committed_csv_matches_the_line_and_the_tunnel_list():
    # Fails when data/nh44_line.json or data/tunnels.json changed without
    # running jobs/tools/mark_tunnels.py.
    _, cells = build(DATA)
    assert cells == committed()


def test_every_tunnel_cell_is_a_corridor_cell_and_each_tunnel_has_some():
    with (DATA / "corridor_hexes.csv").open(newline="") as f:
        corridor = {r["h3_index"] for r in csv.DictReader(f)}
    cells = committed()
    assert set(cells) <= corridor
    assert {t["id"] for t in SPEC["tunnels"]} == set(cells.values())


def test_portal_cells_stay_open_road():
    # Snow, slips and rockfall close the road at the approaches.
    cells = committed()
    for t in SPEC["tunnels"]:
        for lat, lng in t["portals"]:
            assert h3.latlng_to_cell(lat, lng, 8) not in cells, t["id"]


def test_portals_lie_on_our_line():
    for t in SPEC["tunnels"]:
        for lat, lng in t["portals"]:
            off, _ = project_on_line((lat, lng), LINE)
            assert off < 50, t["id"]


def test_a_portal_far_from_the_line_is_refused():
    spec = {"tunnels": [{"id": "x", "name": "X", "portals": [[33.0, 75.0], LINE[10]]}]}
    with pytest.raises(ValueError, match="from our line"):
        tunnels_on_line(spec, LINE)


def test_a_cell_with_any_open_road_is_not_a_tunnel_cell():
    # A straight test line about 5 km long with a "tunnel" from km 1 to km 4.
    line = [[33.0, 75.0], [33.045, 75.0]]
    inner = tunnel_cells(line, [Tunnel("t", "T", 1.0, 4.0)])
    start, end = h3.latlng_to_cell(33.0, 75.0, 8), h3.latlng_to_cell(33.045, 75.0, 8)
    assert inner and start not in inner and end not in inner
    assert set(inner.values()) == {"t"}
    assert tunnel_cells(line, []) == {}


def test_tunnel_cells_score_zero_with_their_own_reason():
    hexes = read_hexes(DATA)
    assert hexes is not None
    tunnel = next(h for h in hexes if h.tunnel == "banihal_qazigund")
    portal = next(h for h in hexes if h.h3_index == h3.latlng_to_cell(*SPEC["tunnels"][1]["portals"][0], 8))
    # Heavy snow and rain at every point: the portal cell scores, the tunnel cell doesn't.
    weather = {p["id"]: series(hours=120, end=T + run_risk.timedelta(hours=48), rain=spread(80, 0, 12),
                               snow={i: 3.0 for i in range(12)}, depth=0.5, temp=-3.0) for p in POINTS}
    zone_rows, rows = run_risk.score_all(POINTS, weather, CFG, T, T, set(), [], [tunnel, portal])
    plain, _ = run_risk.score_all(POINTS, weather, CFG, T, T, set(), [], [])
    assert zone_rows == plain  # zone rows don't change
    for r in (r for r in rows if r["h3_index"] == tunnel.h3_index):
        assert all(r[h] == 0 for h in HAZARDS)
        assert (r["overall"], r["risk_low"], r["risk_high"], r["level"]) == (0, 0, 0, "low")
        assert (r["top_hazard"], r["confidence"]) == (None, "low")
        assert r["reason_code"] == "in_tunnel"
        assert r["reason_params"] == {"tunnel": "banihal_qazigund", "zone": tunnel.zone_id}
        assert r["reason"].startswith("Inside the Banihal–Qazigund (Navyug) Tunnel")
        assert len(r["reason"]) <= CFG["reason_max_chars"]
    assert any(r["overall"] > 0 for r in rows if r["h3_index"] == portal.h3_index)


def test_in_tunnel_is_a_listed_code():
    assert load_reason_codes()["in_tunnel"] == ["tunnel", "zone"]


def test_without_the_tunnel_file_no_cell_is_a_tunnel(tmp_path):
    for name in ("corridor_hexes.csv", "hex_slope.csv"):
        (tmp_path / name).write_text((DATA / name).read_text())
    hexes = read_hexes(tmp_path)
    assert hexes is not None and not any(h.tunnel for h in hexes)


def test_an_unknown_tunnel_id_is_refused(tmp_path):
    for name in ("corridor_hexes.csv", "hex_slope.csv", "tunnels.json"):
        (tmp_path / name).write_text((DATA / name).read_text())
    first = next(iter(committed()))
    (tmp_path / HEX_TUNNELS).write_text(f"h3_index,tunnel_id\n{first},nope\n")
    with pytest.raises(ValueError, match="nope"):
        read_hexes(tmp_path)


def test_hex_keeps_working_without_tunnel_fields():
    hexes = read_hexes(DATA)
    assert hexes is not None
    h = replace(hexes[0], tunnel=None, tunnel_name=None)
    assert h.tunnel is None
