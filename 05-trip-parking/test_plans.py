import datetime as dt
import unittest
from unittest.mock import patch

import omi_gate as gate
import parking as p
from plans import (
    ALL_DAY,
    INFERRED,
    OBSERVED,
    STALL,
    TAINAN_LOT,
    UNMARKED,
    preferences,
    vehicle,
    window,
)

NOW = dt.datetime(2026, 12, 13, 12, tzinfo=p.TAIWAN)
D = (23.01, 120.20)
A = (23.011, 120.20)
B = (23.012, 120.20)
C = (23.013, 120.20)


class PlanTests(unittest.TestCase):
    def test_language(self):
        e = {"text": "騎黃牌重機去甲，過夜，順路超商與加油"}
        self.assertEqual(p.parse(e), (True, "甲"))
        self.assertEqual(vehicle(e), "yellow")
        self.assertEqual(preferences(e), ("overnight", ["convenience", "fuel"]))
        self.assertEqual(
            preferences({"text": "開車去甲，順路超商買東西"}),
            ("outing", ["convenience"]),
        )
        self.assertEqual(
            preferences({"text": "開車去甲短停，不用順路加油"}), ("quick", [])
        )
        self.assertEqual(p.parse({"text": "開車去甲短停"}), (True, "甲"))
        self.assertRaises(ValueError, preferences, {"scenario": "paid"})
        self.assertRaises(ValueError, preferences, {"stops": [{"name": "自填"}]})

    def test_time_coverage(self):
        self.assertEqual(window({}, NOW, "quick")[1], NOW + dt.timedelta(minutes=20))
        self.assertEqual(window({}, NOW, "overnight")[1], NOW + dt.timedelta(hours=20))
        self.assertEqual(
            window({"until": "2026-12-13T16:01:00Z"}, NOW, "quick")[0], "overnight"
        )
        self.assertEqual(
            window({"until": "2026-12-13T13:01:00+08:00"}, NOW, "quick")[0], "outing"
        )
        self.assertRaises(
            ValueError, window, {"until": "2026-12-13T13:01:00"}, NOW, "outing"
        )

    def test_priority_and_free(self):
        items = [("實停", B, OBSERVED), ("場", C, TAINAN_LOT), ("推估", A, INFERRED)]
        for name in ("臨停", "付費", "消費折抵", "限時", "員工專用", "私人", "月租"):
            self.assertFalse(p.rank([(name, A, TAINAN_LOT)], D, None, lambda *_: 60))

        def route(a, b, m, *_):
            self.assertIn(m, ("foot", "yellow"))
            return {A: 60, B: 120, C: 180}[a]

        for scenario, order in (
            ("quick", [A, B, C]),
            ("outing", [C, B, A]),
            ("overnight", []),
        ):
            result = p.rank(items, D, None, route, scenario=scenario, mode="yellow")
            self.assertEqual([c["point"] for c in result], order)
        self.assertFalse(
            p.rank(
                items,
                D,
                None,
                lambda a, b, m, *_: None if m == "yellow" else 60,
                mode="yellow",
            )
        )

    def test_overnight_requires_hours_and_free(self):
        def items(description, fee="免費"):
            rows = [
                {
                    "CarParkName": {"Zh_tw": str(i)},
                    "CarParkPosition": {"PositionLat": lat, "PositionLon": lon},
                    "Description": description,
                    "FareDescription": fee,
                }
                for i, (lat, lon) in enumerate((A, B, C))
            ]
            return p.read_tdx({"UpdateTime": NOW.isoformat(), "CarParks": rows}, NOW)

        for desc, fee in (
            ("公有小型車全天免費", "免費"),
            ("公有小型車全天開放禁止過夜", "免費"),
            ("公有小型車全天開放", "消費折抵"),
        ):
            self.assertFalse(
                p.rank(items(desc, fee), D, None, lambda *_: 60, scenario="overnight")
            )
        picks = p.rank(
            items("公有小型車全天開放"), D, None, lambda *_: 60, scenario="overnight"
        )
        self.assertEqual([c["source"] for c in picks], [ALL_DAY] * 3)
        self.assertEqual(
            p.render("甲", D, picks, None, D, plan={"scenario": "overnight"}).count(
                "步行約"
            ),
            3,
        )

    def test_wheels_and_restrictions(self):
        self.assertFalse(p.curb_ban({"front_cm": 30, "rear_cm": 80}, "yellow"))
        self.assertTrue(p.curb_ban({"front_cm": 31, "rear_cm": 39}, "yellow"))
        self.assertFalse(p.curb_ban({"front_cm": 31, "rear_cm": 39}, "car"))
        self.assertTrue(p.curb_ban({"allowed_modes": ["car"]}, "yellow"))
        self.assertTrue(p.curb_ban({"marking": "yellow"}, "yellow"))
        for field in (
            {"fee": "消費折抵"},
            {"fee": "yes"},
            {"maxstay": "20"},
            {"temporary_only": True},
        ):
            self.assertTrue(p.curb_ban(field))
        row = dict.fromkeys(p.CURB_CHECKS, True)
        row.update(
            point=A,
            checked=NOW.isoformat(),
            expires=(NOW + dt.timedelta(hours=5)).isoformat(),
            source="field_audit",
            reference="example",
            side="南",
            road="甲",
            sample_id="a",
        )
        for marking, source in (
            ("stall", STALL),
            ("unmarked", UNMARKED),
            ("white_edge", "路側查核"),
        ):
            self.assertEqual(
                next(
                    p.verified_curbs(
                        [dict(row, marking=marking)],
                        NOW,
                        [],
                        NOW + dt.timedelta(hours=4),
                    )
                )[2],
                source,
            )

    def test_detour_total_and_fallback(self):
        direct = {
            "geometry": {"coordinates": [A[::-1], B[::-1]]},
            "distance": 10000,
            "duration": 600,
            "gap": 0,
        }

        def fake(points, *_, **kwargs):
            if kwargs:
                return direct
            return dict(direct, duration=721 if len(points) == 4 else 602)

        services = [["convenience", "全家", *A], ["fuel", "中油", *B]]
        args = (D, C, "yellow", ["fuel", "convenience"], services)
        with patch.object(p, "routed", side_effect=fake):
            result = p.along_route(*args)
            self.assertEqual(len(result["stops"]), 1)
        with patch.object(
            p,
            "routed",
            side_effect=lambda *a, **kw: direct if kw else dict(direct, distance=10501),
        ):
            self.assertIsNone(p.along_route(*args))
        self.assertFalse(p.service_allowed("convenience", "蝦皮店到店"))
        self.assertFalse(p.service_allowed("fuel", "私人加油站"))
        self.assertFalse(p.service_allowed("convenience", "全家\nhttps://example.org"))

    def test_gate_rebuilds_and_checks_policy(self):
        picks = p.rank(
            [("甲", A, INFERRED), ("乙", B, OBSERVED)],
            D,
            None,
            lambda a, *_: 60 if a == A else 120,
        )
        plan = {
            "scenario": "outing",
            "vehicle": "car",
            "options": picks,
            "requested": ["fuel"],
        }
        result = {
            "action": "replace",
            "complete": False,
            "choices": picks,
            "audit": {"destination": D, "origin": C, "finish": D, "plan": plan},
        }
        self.assertIn("實停", gate.check(result, "甲"))
        self.assertRaises(
            ValueError, gate.check, result, "甲", {"mode": "yellow", "stops": ["fuel"]}
        )
        picks.reverse()
        self.assertRaises(ValueError, gate.check, result, "甲")
        picks.reverse()
        plan["detour"] = {
            "seconds": 121,
            "meters": 20,
            "stops": [{"kind": "fuel", "name": "中油", "point": B}],
        }
        self.assertRaises(ValueError, gate.check, result, "甲")
        plan.pop("detour")
        picks[0]["fee"] = "付費"
        self.assertRaises(ValueError, gate.check, result, "甲")
