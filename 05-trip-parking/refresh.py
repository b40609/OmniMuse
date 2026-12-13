"""Stage an adjacent Geofabrik daily update without touching active routers or index."""

import gzip
import sys
from pathlib import Path
from urllib.request import urlopen

import osmium

from build_counties import build as boundaries
from build_index import build as index
from parking import stamp
from road_rules import build_rules


def state(sequence):
    path = "/".join(f"{sequence:09d}"[i : i + 3] for i in (0, 3, 6))
    prefix = "https://download.geofabrik.de/asia/taiwan-updates/" + path
    with urlopen(prefix + ".state.txt", timeout=25) as response:
        fields = dict(
            row.split("=", 1)
            for row in response.read().decode().splitlines()
            if "=" in row and not row.startswith("#")
        )
    if int(fields["sequenceNumber"]) != sequence:
        raise ValueError("錯誤序號")
    return fields["timestamp"].replace("\\:", ":"), prefix


def stage(base, folder, sequence):
    folder.mkdir(exist_ok=False)
    prev, _ = state(sequence - 1)
    current, prefix = state(sequence)
    changes = folder / "update.osc.gz"
    output = folder / "tw.osm.pbf"
    with osmium.io.Reader(str(base)) as reader:
        header = reader.header()
        if header.get("osmosis_replication_timestamp") != prev or stamp(
            current
        ) <= stamp(prev):
            raise ValueError("更新非連續")
        with urlopen(prefix + ".osc.gz", timeout=90) as data:
            changes.write_bytes(data.read())
        with gzip.open(changes, "rb") as compressed:
            while compressed.read(1048576):
                pass
        diff = osmium.MergeInputReader()
        count = diff.add_file(str(changes))
        if not count:
            raise ValueError("空異動檔")
        header.set("osmosis_replication_timestamp", current)
        header.set("osmosis_replication_sequence_number", str(sequence))
        header.set("osmosis_replication_base_url", prefix.rsplit("/", 3)[0])
        writer = osmium.io.Writer(str(output), header)
        try:
            diff.apply_to_reader(reader, writer)
        finally:
            writer.close()
    print(prev, current, count, flush=True)
    boundaries(str(output), str(folder / "counties.json"))
    index(str(output), str(folder / "tw.db"))
    build_rules(str(output), folder / "road_rules.json")


if __name__ == "__main__":
    stage(Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]))
