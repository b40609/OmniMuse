"""Free-only and evidence boundaries for map-based candidates."""

import datetime as dt
import unittest

from parking import TAIWAN, aerial_bays, mapped_lot
from plans import AERIAL, OSM_LOT, classify, eligible


class MapEvidence(unittest.TestCase):
    pos = (24.826149, 121.1828309)
    dest = (24.821792, 121.184076)

    def lot(self, name="公園停車場", mode="car", **updates):
        tags = {"access": "yes", "fee": "no", **updates}
        return mapped_lot(name, tags, self.pos, self.dest, mode)

    def test_map_requires_explicit_free_access(self):
        self.assertEqual(self.lot(), "公園停車場")
        self.assertEqual(self.lot(name=""), "無名停車場（目的地北方直線約500公尺）")
        self.assertIn(
            "西北",
            mapped_lot(
                "", {"access": "yes", "fee": "no"}, (24.825, 121.180), self.dest, "car"
            ),
        )
        self.assertEqual(self.lot(name="", operator="活動中心停車場"), "活動中心停車場")
        self.assertIsNone(mapped_lot("場", {}, self.pos, self.dest, "car"))
        for update in (
            {"access": None},
            {"fee": None},
            {"fee": "yes"},
            {"fee:conditional": "yes @ (Sa)"},
            {"charge": "20 TWD"},
            {"access": "customers"},
            {"access": "private"},
            {"motorcar": "no"},
            {"vehicle": "private"},
            {"motor_vehicle:conditional": "no @ (Su)"},
            {"opening_hours": "09:00-17:00"},
            {"maxstay": "15 minutes"},
            {"description": "消費折抵"},
            {"operator": "私人停車場"},
            {"name": "大客車停車場"},
            {"name": "https://example.org"},
            {"mode": "yellow"},
        ):
            with self.subTest(update=update):
                self.assertIsNone(self.lot(**update))

    def bays(self, *, section=None, sample=None, hazards=(), conflicts=(), **updates):
        now = dt.datetime(2026, 12, 13, 10, tzinfo=TAIWAN)
        bay = {
            "name": "北側",
            "point": self.pos,
            "marking": "white_edge",
            "photo": "https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/20/449601/877258",
            "evidence": "vehicle_outside_edge",
            **updates,
        }
        road = {
            "road": "桃21",
            "way": "42",
            "side": "-1",
            "reviewed": "2026-12-13",
            "bays": [bay],
            **(section or {}),
        }
        sweep = [
            {"road": "桃21", "id": "42/1/2/-1", "point": self.pos, **(sample or {})}
        ]
        return list(
            aerial_bays(
                road, sweep, hazards, conflicts, now, now + dt.timedelta(hours=4), "car"
            )
        )

    def test_aerial_independent_of_reports(self):
        self.assertEqual(self.bays(), [("北側", self.pos, AERIAL)])
        self.assertEqual(self.bays(evidence="edge_width", width_m=2.3), self.bays())
        self.assertIn("推估", classify(AERIAL)["fee"])
        for source in (AERIAL, OSM_LOT):
            self.assertFalse(eligible(source, "overnight"))

    def test_no_guess_from_unverified_sample(self):
        for update in (
            {"photo": ""},
            {
                "photo": "https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/20/449601/877262"
            },
            {"marking": None},
            {"marking": "yellow"},
            {"evidence": "unverified"},
            {"width_m": 2.1},
            {"evidence": "edge_width"},
            {"fee": "yes"},
            {"no_sign_or_marking_ban": False},
            {"clear_access": False},
            {"sample": {"blocked": "missing_rules"}},
            {"sample": {"id": "42/1/2/1"}},
            {"sample": {"id": "43/1/2/-1"}},
            {"sample": {"point": self.dest}},
            {"section": {"avoid": ["12-13"]}},
            {"section": {"reviewed": "2026-11-13"}},
            {"hazards": [("stop", self.pos)]},
            {"conflicts": [self.pos]},
        ):
            with self.subTest(update=update):
                self.assertEqual(self.bays(**update), [])
