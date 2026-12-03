"""Write data/hex_tunnels.csv: the corridor cells that lie wholly inside a road tunnel.

  jobs/.venv/bin/python jobs/tools/mark_tunnels.py            # write the CSV
  jobs/.venv/bin/python jobs/tools/mark_tunnels.py --dry-run  # print, write nothing

Reads data/nh44_line.json and data/tunnels.json (portals from OpenStreetMap); no
network. The rule is in jobs/risk/tunnels.py. Run it again whenever the line or
the tunnel list changes; jobs/tests/test_tunnels.py fails while the CSV is stale.
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from risk.tunnels import HEX_TUNNELS, build  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    with (DATA / "corridor_hexes.csv").open(newline="") as f:
        corridor = [r["h3_index"] for r in csv.DictReader(f)]
    tunnels, cells = build(DATA)
    missing = sorted(set(cells) - set(corridor))
    if missing:
        print(f"ERROR: {len(missing)} tunnel cells aren't in corridor_hexes.csv: {missing[:3]}", file=sys.stderr)
        return 1
    for t in tunnels:
        n = sum(1 for v in cells.values() if v == t.id)
        print(f"{t.id}: km {t.km_from:.2f}–{t.km_to:.2f} along our line, {n} cells wholly inside")
    if args.dry_run:
        return 0
    with (DATA / HEX_TUNNELS).open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["h3_index", "tunnel_id"])
        w.writerows((c, cells[c]) for c in corridor if c in cells)  # driving order, like the corridor file
    print(f"wrote {HEX_TUNNELS} ({len(cells)} cells)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
