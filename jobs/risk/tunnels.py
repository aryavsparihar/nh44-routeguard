"""Which corridor cells lie wholly inside a road tunnel.

The NH-44 line (data/nh44_line.json) runs through two long tunnels, Chenani–Nashri
and Banihal–Qazigund (data/tunnels.json, portals from OpenStreetMap). A truck in
there is under the mountain: rain, snow and rockfall don't reach the road. Before
this, the cells above the tunnels were scored like open road (a snow replay showed
cells inside the Banihal–Qazigund tunnel as High for snow and ice).

A cell counts as a tunnel cell only if every part of our line in that cell lies
between the two portals. The cells holding a portal keep their normal score: the
approaches are where snow, slips and rockfall close the road.

The h3 library is imported only inside the functions that need it, like
risk/hexes.py, so the job still runs without it when there are no hexagon files.
"""

from __future__ import annotations

import csv
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TUNNELS = "tunnels.json"
HEX_TUNNELS = "hex_tunnels.csv"
RES = 8
STEP_M = 5.0  # sampling step along the line; a res-8 cell is several hundred metres across
MAX_PORTAL_OFF_LINE_M = 50.0  # a portal further than this from our line means the data disagree


@dataclass(frozen=True)
class Tunnel:
    id: str
    name: str
    km_from: float  # along our line, Jammu end = 0
    km_to: float


def _haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def project_on_line(p: tuple[float, float], points: list[list[float]]) -> tuple[float, float]:
    """(metres from the line, km along it) for the nearest place on the line to p."""
    best: tuple[float, float] | None = None
    km = 0.0
    for a, b in zip(points, points[1:]):
        seg = _haversine_m((a[0], a[1]), (b[0], b[1]))
        kx = math.cos(math.radians(a[0]))  # flat projection: fine over one ~100 m segment
        ax, ay, bx, by = a[1] * kx, a[0], b[1] * kx, b[0]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        t = 0.0 if length2 == 0 else max(0.0, min(1.0, ((p[1] * kx - ax) * dx + (p[0] - ay) * dy) / length2))
        q = (ay + dy * t, (ax + dx * t) / kx)
        d = _haversine_m(p, q)
        if best is None or d < best[0]:
            best = (d, km + seg * t / 1000)
        km += seg / 1000
    if best is None:
        raise ValueError("the line needs at least two points")
    return best


def tunnels_on_line(spec: dict[str, Any], points: list[list[float]]) -> list[Tunnel]:
    out = []
    for t in spec["tunnels"]:
        kms = []
        for portal in t["portals"]:
            off, km = project_on_line((portal[0], portal[1]), points)
            if off > MAX_PORTAL_OFF_LINE_M:
                raise ValueError(f"{t['id']}: a portal is {off:.0f} m from our line; check data/tunnels.json")
            kms.append(km)
        out.append(Tunnel(t["id"], t["name"], min(kms), max(kms)))
    return out


def tunnel_cells(points: list[list[float]], tunnels: list[Tunnel]) -> dict[str, str]:
    """h3 index -> tunnel id, for cells where all of our line inside the cell is in that tunnel."""
    import h3

    inside: dict[str, set[str | None]] = {}  # cell -> tunnel ids (None = open road) seen in it
    km = 0.0
    for a, b in zip(points, points[1:]):
        seg = _haversine_m((a[0], a[1]), (b[0], b[1]))
        steps = max(1, math.ceil(seg / STEP_M))
        for i in range(steps + 1):
            t = i / steps
            at_km = km + seg * t / 1000
            cell = h3.latlng_to_cell(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, RES)
            tunnel = next((x.id for x in tunnels if x.km_from < at_km < x.km_to), None)
            inside.setdefault(cell, set()).add(tunnel)
        km += seg / 1000
    return {cell: next(iter(ids)) for cell, ids in inside.items() if len(ids) == 1 and None not in ids}


def build(data_dir: Path) -> tuple[list[Tunnel], dict[str, str]]:
    points = json.loads((data_dir / "nh44_line.json").read_text())["points"]
    tunnels = tunnels_on_line(json.loads((data_dir / TUNNELS).read_text()), points)
    return tunnels, tunnel_cells(points, tunnels)


def read_hex_tunnels(data_dir: Path) -> dict[str, str]:
    """h3 index -> tunnel id from data/hex_tunnels.csv; empty if the file isn't there."""
    path = data_dir / HEX_TUNNELS
    if not path.exists():
        return {}
    with path.open(newline="") as f:
        return {r["h3_index"].strip(): r["tunnel_id"].strip() for r in csv.DictReader(f) if r.get("tunnel_id")}
