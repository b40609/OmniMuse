import datetime as dt
import subprocess
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlsplit

import omi_gate
import parking
from omi_gate import SAFE, check, dispatch, intercept
from parking import TAIWAN, coord, parse, rank, read_tdx, tainan, verified_curbs
from road_rules import way_ban

NOW = dt.datetime(2026, 12, 13, 12, tzinfo=TAIWAN)
P = (23.01, 120.2)
EVENT = {"text": "開車去測試館", "location": {"latitude": 23, "longitude": 120.21}}
ROW = {
    "停車場型態": "公有免費停車場",
    "停車場名稱": "甲",
    "一般小型車數量": "3",
    "備註欄": None,
    "收費時間": None,
    "收費費率": None,
    "即時車位": "-1",
    "經緯度": "23.01，120.2",
}


def valid():
    return {
        "action": "replace",
        "warnings": [],
        "complete": True,
        "reply": "收費停車場",
        "audit": {
            "destination": [23.01, 120.202],
            "finish": [23.2, 120.2],
            "origin": [23, 120.21],
        },
        "choices": [
            {
                "source": "TDX",
                "name": str(i),
                "minutes": i + 1,
                "point": [23.01 + i * 0.001, 120.2],
            }
            for i in range(3)
        ],
    }


class GateTests(unittest.TestCase):
    def test_tdx_city_does_not_use_start_city(self):
        initial = valid()
        initial["audit"]["city"] = "YunlinCounty"
        with (
            patch.object(omi_gate, "remote", side_effect=[initial, valid()]) as remote,
            patch.object(
                omi_gate, "city_snapshot", return_value={"CarParks": []}
            ) as live,
            patch.object(
                omi_gate.Path, "home", return_value=omi_gate.Path("unpopulated-sandbox")
            ),
        ):
            self.assertTrue(intercept(dict(EVENT, city="Taipei"))["complete"])
            live.assert_called_once_with("YunlinCounty")
            self.assertEqual(remote.call_count, 2)

    def test_trigger(self):
        for text in (
            "開車去劍湖山",
            "劍湖山，開車出發",
            "自駕前往劍湖山",
            "開車，劍湖山",
            "開去劍湖山",
        ):
            self.assertEqual(parse({"text": text}), (True, "劍湖山"))
        self.assertEqual(parse({"destination": "甲", "mode": "driving"}), (True, "甲"))

    def test_non_car(self):
        never = Mock(side_effect=AssertionError)
        for text in ("改騎重機去乙", "今天不開車去乙", "午餐"):
            self.assertEqual(
                dispatch({"text": text}, lambda _: "原回覆", never), "原回覆"
            )
        never.assert_not_called()

    def test_fail_closed(self):
        for backend in (
            Mock(side_effect=subprocess.TimeoutExpired("ssh", 1)),
            lambda _: {"action": "pass"},
            lambda _: {"action": "hold"},
            lambda _: {},
        ):
            self.assertEqual(
                dispatch(EVENT, Mock(side_effect=AssertionError), backend), SAFE
            )
        self.assertEqual(intercept({"text": "我要開車"})["action"], "hold")

    def test_message_position_and_no_injected_evidence(self):
        backend = Mock(return_value=valid())
        answer = dispatch(
            dict(EVENT, tdx=[{}], data={"curbs": [{}]}),
            Mock(side_effect=AssertionError),
            backend,
        )
        self.assertNotIn("收費", answer)
        backend.assert_called_once_with(
            {"mode": "car", "destination": "測試館", "location": EVENT["location"]}
        )

    def test_order_and_direct(self):
        result = valid()
        reply = check(result, "測試館")
        first, last = [
            parse_qs(urlsplit(l.split()[-1]).query)
            for l in reply.splitlines()
            if "https://" in l
        ]
        self.assertEqual(
            first["waypoints"][0].split("|"),
            [coord(c["point"]) for c in result["choices"]],
        )
        self.assertEqual(first["origin"], ["23.000000,120.210000"])
        self.assertEqual(last["destination"], ["23.200000,120.200000"])
        self.assertNotIn("origin", last)
        self.assertNotIn("waypoints", last)

    def test_bad_output(self):
        for key, value in (
            ("source", "街景"),
            ("minutes", 0),
            ("name", "私人用地"),
            ("name", "付費"),
            ("name", "https://example.com"),
            ("point", [23.011, 120.2]),
        ):
            r = valid()
            r["choices"][0][key] = value
            with self.assertRaises(ValueError):
                check(r, "甲")

    def test_incomplete(self):
        for n in range(3):
            r = valid()
            r["choices"] = r["choices"][:n]
            self.assertRaises(ValueError, check, r, "甲")
            r["complete"] = False
            answer = check(r, "甲")
            self.assertEqual(answer.count("步行約"), n)
            self.assertNotIn("沒有合法", answer)
            self.assertEqual(answer.count("https://"), 2 if n else 0)


class EvidenceTests(unittest.TestCase):
    def test_city_conflict(self):
        raw = {
            "paid": [{"經緯度": "23.01，120.2"}],
            "private": [{"lnglat": "23.02，120.2"}],
            "available": [
                {
                    "lnglat": "23.03,120.2",
                    "chargeFee": None,
                    "car": 0,
                    "update_time": "2026-12-13 11:58:00",
                }
            ],
        }
        points = list(
            parking.city_conflicts(
                {k: {"success": True, "data": v} for k, v in raw.items()}, NOW
            )
        )
        self.assertIn((23.096305, 120.284649), points)
        for i in [23.01, 23.02, 23.03]:
            self.assertIn((i, 120.2), points)

    def test_polygon(self):
        square = [(120, 22), (120, 23), (121, 23), (121, 22), (120, 22)]
        self.assertTrue(parking.in_ring((22.5, 120.5), square))
        self.assertFalse(parking.in_ring((21.5, 120.5), square))

    def test_city(self):
        def extract(*rows):
            return list(tainan({"success": True, "data": rows}))

        self.assertEqual(len(extract(ROW)), 1)
        self.assertEqual(extract(ROW, dict(ROW, 停車場名稱="乙")), [])
        for key, value in (
            ("停車場型態", "民營"),
            ("一般小型車數量", "0"),
            ("收費時間", "晚上"),
            ("收費費率", "30"),
            ("即時車位", "0"),
            ("備註欄", "員工專用"),
            ("備註欄", "消費折抵"),
        ):
            self.assertEqual(extract({**ROW, key: value}), [])

    def test_tdx(self):
        row = {
            "CarParkPosition": {"PositionLat": 23, "PositionLon": 120},
            "CarParkName": {"Zh_tw": "甲"},
            "Description": "公有全天小型車停車場",
            "FareDescription": "免費",
        }

        def read(changes, age=0):
            return next(
                iter(
                    read_tdx(
                        {
                            "UpdateTime": (NOW - dt.timedelta(hours=age)).isoformat(),
                            "CarParks": [{**row, **changes}],
                        },
                        NOW,
                    )
                )
            )[2]

        self.assertEqual(read({}), "TDX")
        for change in (
            {"FareDescription": None},
            {"ChargeTypes": [1, 4]},
            {"SpecialOfferDescription": "限員工"},
            {"FareDescription": "前30分鐘免費"},
            {"VehicleRestriction": "小型車"},
            {"Description": "私人全天小型車停車場"},
            {"FareDescription": "每小時20元"},
        ):
            self.assertEqual(read(change), "conflict")
        with self.assertRaises(ValueError):
            read({}, 25)

    def test_shoulder_without_painted_stalls(self):
        flags = [
            "public_road",
            "edge_not_lane",
            "width_ok",
            "no_sign_or_marking_ban",
            "clear_access",
            "outside_junction_and_stop",
            "clear_fire_access",
            "no_crossing_or_sidewalk",
            "no_obstruction",
            "free_all_day",
            "no_special_restriction",
            "no_temporary_control",
            "legal_direction",
        ]
        row = dict.fromkeys(flags, True)
        row.update(
            point=P,
            road="甲路",
            sample_id="22/1/0/-1",
            side="南",
            source="field_audit",
            reference="查核單1",
            checked=NOW.isoformat(),
            expires=(NOW + dt.timedelta(hours=5)).isoformat(),
        )

        def accept(changes, hazards=()):
            return list(
                verified_curbs(
                    [{**row, **changes}], NOW, hazards, NOW + dt.timedelta(hours=4)
                )
            )

        self.assertEqual(len(accept({})), 1)
        self.assertEqual(
            len(accept({"marking": "unmarked", "front_cm": 40, "rear_cm": 40})), 1
        )
        for changes in [
            {"marking": "red"},
            {"marking": "yellow"},
            {"marking": "divider"},
            {"road_kind": "expressway"},
            {"road_kind": "motorway"},
            {"rear_cm": 41},
            {"front_cm": 41},
            {"front_cm": -1},
            {"front_cm": float("nan")},
            {"prohibitions": ["signed_bend"]},
            {"prohibitions": ["public_entrance"]},
            {"marking": "unmarked", "free_all_day": False},
            {"hazard": "crossing"},
        ]:
            self.assertFalse(accept(changes), changes)
        for kind, limit in [
            ("stop", 10),
            ("junction", 10),
            ("fire_exit", 5),
            ("hydrant", 5),
        ]:
            for value in (0, limit, None, -1):
                self.assertFalse(accept({kind + "_m": value}))
            self.assertEqual(len(accept({kind + "_m": limit + 0.1})), 1)
            for direction in (-1, 1):
                for offset, allowed in [(4.9, False), (5.1, True)]:
                    pos = (P[0] + direction * (limit + offset) / 111195, P[1])
                    self.assertEqual(bool(accept({}, [(kind, pos)])), allowed)
        for flag in flags:
            self.assertFalse(accept({flag: False}))
        self.assertFalse(accept({"source": "streetview"}))
        self.assertFalse(accept({"expires": (NOW + dt.timedelta(hours=3)).isoformat()}))
        for kind in ("stop", "gate", "hydrant"):
            self.assertFalse(accept({}, [(kind, P)]))

    def test_observation_is_not_a_route(self):
        data = Mock()
        data.exists.return_value = True
        data.read_bytes.return_value = b'[{"road":"R","point":[23.01,120.2],"type":"white_edge","source":"observed_free","name":"R south"}]'
        root = Mock()
        root.__truediv__ = Mock(return_value=data)
        sweep = [{"id": "2/4/1/-1", "road": "R", "point": P}]

        def leads(hazards=(), conflicts=(), selected=()):
            return parking.observed_shoulders(
                root, sweep, list(selected), hazards, conflicts
            )

        result = valid()
        result.update(choices=[], complete=False, leads=leads())
        reply = check(result, "測試館")
        self.assertIn("白線路肩候選", reply)
        self.assertIn("曾實停免費", reply)
        self.assertNotIn("https://", reply)
        self.assertEqual(leads([("stop", P)])[0]["status"], "conflict")
        self.assertEqual(leads(conflicts=[P])[0]["status"], "conflict")
        self.assertEqual(leads(selected=[{"point": P}]), [])
        sweep[0]["road"] = "X"
        self.assertEqual(leads(), [])
        result["leads"][0]["name"] = "https://example.org"
        self.assertRaises(ValueError, check, result, "測試館")

    def test_route_missing_or_duplicate(self):
        items = [("甲", P, "TDX"), ("乙", (23.01001, 120.2), "TDX")]
        self.assertEqual(rank(items, P, None, lambda *_: None), [])
        self.assertEqual(
            rank(items, P, None, lambda a, b, m, *_: 61 if m == "foot" else None), []
        )
        ranked = rank(items, P, None, lambda *_: 61)
        self.assertEqual(len(ranked), 1)
        self.assertEqual(ranked[0]["minutes"], 2)


class RoadRuleTests(unittest.TestCase):
    def test_osm_exclusions(self):
        for tags in [
            {"highway": "trunk"},
            {"highway": "motorway_link"},
            {"motorroad": "yes"},
            {"expressway": "yes"},
            {"bridge": "viaduct"},
            {"tunnel": "yes"},
            {"junction": "roundabout"},
            {"parking:both:restriction": "no_stopping"},
            {"parking:lane:left": "no_parking"},
            {"parking:right:fee": "yes"},
            {"parking:condition:both": "ticket"},
            {"motor_vehicle": "private"},
        ]:
            self.assertTrue(way_ban(tags), tags)
        self.assertIsNone(
            way_ban({"highway": "tertiary", "bridge": "no", "parking:left:fee": "no"})
        )

    def test_junction_requires_three_distinct_arms(self):
        db = Mock()
        db.execute.return_value = [
            (1, "R", "[[23.009,120.2],[23.01,120.2],[23.011,120.2]]"),
            (2, "S", "[[23.01,120.2],[23.01,120.201]]"),
            (3, "R", "[[23.011,120.2],[23.01,120.2]]"),
        ]
        hazards = []
        self.assertTrue(list(parking.curbs(db, P, junctions=hazards)))
        self.assertEqual(hazards, [("junction", P)])

    def test_match_map_version_and_apply_restrictions(self):
        data = Mock()
        data.is_file.return_value = True
        data.read_bytes.return_value = b'{"stamp":"v1","blocked":{"1":"bridge"},"points":[["crossing",23.01,120.2]]}'
        root = Mock()
        root.__truediv__ = Mock(return_value=data)
        for version, reason in (("v1", "bridge"), ("v2", "missing_rules")):
            samples = [{"id": "1/0/0/-1"}, {"id": "2/1/0/1"}]
            hazards = []
            self.assertEqual(
                parking.road_screen(root, root, version, samples, P, hazards),
                version == "v1",
            )
            self.assertEqual(samples[0]["blocked"], reason)
            self.assertEqual("blocked" in samples[1], version == "v2")
            self.assertEqual(hazards, [("crossing", P)] if version == "v1" else [])


class ParkingEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.other = (P[0], P[1] + 0.001)
        self.lead = {
            "status": "observed_free",
            "reported": "2026-12-13",
            "name": "甲",
            "point": P,
            "road": "R",
            "sample": "123/0/0/-1",
        }
        self.bay = {
            "name": "乙",
            "point": self.other,
            "photo": "photo",
            "evidence": "edge_width",
            "width_m": 2.4,
        }
        self.edge = {
            "road": "R",
            "way": "123",
            "side": "-1",
            "reviewed": "2026-12-13",
            "bays": [self.bay],
            "avoid": ["12-30"],
        }
        self.samples = [{"road": "R", "point": self.other, "id": "123/1/0/-1"}]

    def options(self, now=NOW, hazards=(), conflicts=()):
        return list(
            parking.shoulder_options(
                [self.lead.copy()],
                [self.edge],
                self.samples,
                hazards,
                conflicts,
                now,
                now + dt.timedelta(hours=4),
            )
        )

    def test_same_side_requires_dated_observation(self):
        self.assertEqual(
            self.options(),
            [("甲", P, parking.OBSERVED), ("乙", self.other, parking.INFERRED)],
        )
        for date in [None, "2026-12-14", "2026-11-13", "bad"]:
            self.lead["reported"] = date
            self.assertEqual(self.options(), [])

    def test_nearest_sample_controls_side_and_way(self):
        for key in ["123/1/0/1", "124/1/0/-1"]:
            self.samples = [
                {
                    "road": "R",
                    "point": (P[0] + 0.00004, self.other[1]),
                    "id": "123/1/0/-1",
                },
                {"road": "R", "point": self.other, "id": key},
            ]
            self.assertEqual(len(self.options()), 1)

    def test_insufficient_aerial_evidence(self):
        for update in [
            {"width_m": 2.1},
            {"photo": None},
            {"evidence": "unknown"},
            {"width_ok": False},
            {"free_all_day": False},
            {"no_sign_or_marking_ban": False},
        ]:
            self.edge["bays"] = [dict(self.bay, **update)]
            self.assertEqual(len(self.options()), 1)
        self.edge.update(bays=[self.bay], reviewed="2026-11-01")
        self.assertEqual(len(self.options()), 1)

    def test_restrictions_override_reports(self):
        self.assertEqual(self.options(hazards=[("stop", P)]), [])
        self.assertEqual(self.options(conflicts=[P]), [])
        self.assertEqual(len(self.options(conflicts=[self.other])), 1)
        row = {
            "source": "field_audit",
            "point": self.other,
            "no_sign_or_marking_ban": False,
            "checked": NOW.isoformat(),
            "expires": (NOW + dt.timedelta(hours=1)).isoformat(),
        }
        self.assertEqual(
            len(self.options(hazards=list(parking.curb_restrictions([row], NOW)))), 1
        )
        self.assertEqual(self.options(NOW.replace(day=29, hour=23)), [])
        survey = dict(row, marking="unmarked", no_sign_or_marking_ban=True)
        self.assertEqual(list(parking.curb_restrictions([survey], NOW)), [])
        hazards = list(parking.curb_restrictions([survey], NOW, white_only=True))
        self.assertEqual(len(self.options(hazards=hazards)), 1)

    def test_exclusion_applies_to_inferred_bay(self):
        for changes in (
            {"marking": "red"},
            {"marking": "unmarked"},
            {"prohibitions": ["traffic_island"]},
            {"fire_exit_m": 5},
        ):
            self.edge["bays"] = [dict(self.bay, **changes)]
            self.assertEqual(len(self.options()), 1)
        self.edge["bays"] = [self.bay]
        self.samples[0]["blocked"] = "tunnel"
        self.assertEqual(len(self.options()), 1)

    def test_gate_requires_matching_map_elements(self):
        place = ("甲", "place", P, "w1", {})
        gate = ("", "gate", self.other, "n2", {})
        for local, expected in [
            ([place, gate], self.other),
            ([gate], P),
            ([place], P),
            ([place, gate, gate], P),
        ]:
            self.assertEqual(parking.arrival(local, P, {"w1": "n2"}), expected)

    def test_closure_includes_overnight_and_final_day(self):
        notes = {"closures": [{"point": P, "start": "2026-12-15", "end": "2026-12-22"}]}
        for day, expected in [(13, []), (14, [P]), (15, [P]), (22, [P]), (23, [])]:
            arrival = NOW.replace(day=day, hour=23)
            departure = arrival + dt.timedelta(hours=4)
            self.assertEqual(
                list(parking.closures(notes, arrival, departure)), expected
            )

    def test_public_car_lot_requires_unique_free_tariff(self):
        fee = {
            "編號": "1",
            "停車場名稱": "甲",
            "車格數": "12",
            "收費資訊": "免費",
            "收費時段": "24HR",
        }
        loc = {
            "停車場類別": "公有",
            "停車場編號": "1",
            "緯度（Y座標）": P[0],
            "經度（X座標）": P[1],
        }
        self.assertEqual(
            list(parking.taichung([fee], [loc])), [("甲", P, parking.TAICHUNG)]
        )
        for rows in [
            [],
            [fee, fee],
            [dict(fee, 收費資訊="")],
            [dict(fee, 收費資訊="首小時免費")],
            [dict(fee, 停車場名稱="機車場")],
            [dict(fee, 收費時段="夜間")],
        ]:
            self.assertEqual(next(iter(parking.taichung(rows, [loc])))[2], "conflict")


if __name__ == "__main__":
    unittest.main()
