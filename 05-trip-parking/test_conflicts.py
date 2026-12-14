"""Regression tests for vetoes across feeds and the pre-reply gate."""

import datetime as dt
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import omi_gate
import parking as p

NOW = dt.datetime(2026, 12, 14, 19, tzinfo=p.TAIWAN)
POS = (23.0383895, 120.31006185)
FREE = {
    "CarParkPosition": {"PositionLat": POS[0], "PositionLon": POS[1]},
    "CarParkName": {"Zh_tw": "測試公有場"},
    "Description": "公有小型車全天開放",
    "FareDescription": "免費",
}


class CrossFeed(unittest.TestCase):
    def result(self, *rows, city="Taipei", scenario="outing", **tags):
        local = [("地圖場", "lot", POS, None, {"fee": "no", "access": "yes", **tags})]
        snapshot = {"UpdateTime": NOW.isoformat(), "CarParks": list(rows)}
        with (
            patch.object(p.sqlite3, "connect") as db,
            patch.object(p, "county", return_value=city),
            patch.object(p, "nearby", return_value=local),
            patch.object(p, "routed", return_value={"duration": 60, "gap": 0}),
        ):
            db.return_value.execute.return_value.fetchone.return_value = (
                NOW.isoformat(),
            )
            return p.handle(
                {"mode": "car", "destination": POS, "scenario": scenario},
                Path("unused-test-directory"),
                NOW,
                {"tdx": [snapshot]},
            )

    def test_city_failure_cannot_restore_paid_lot(self):
        def feed(root, now, kind):
            if kind == "available":
                raise OSError("offline")
            return {"success": True, "data": [{"經緯度": p.coord(POS)}]}

        with (
            self.subTest(city="Tainan"),
            patch.object(p, "refresh_tainan", side_effect=feed),
        ):
            self.assertEqual(self.result(city="Tainan")["action"], "hold")
        with (
            self.subTest(city="Taichung"),
            patch.object(p, "taichung_feeds", side_effect=OSError),
        ):
            self.assertEqual(self.result(FREE, city="Taichung")["action"], "hold")

    def test_bad_row_does_not_cancel_fee_veto(self):
        paid = {**FREE, "FareDescription": "每小時30元"}
        broken = {"CarParkPosition": {"PositionLat": 25}}
        self.assertEqual(self.result()["choices"][0]["source"], p.OSM_LOT)
        self.assertEqual(self.result(paid)["choices"], [])
        for rows in ([paid, broken], [broken, paid], [{**paid, "CarParkName": None}]):
            with self.subTest(rows=rows):
                result = self.result(*rows)
                self.assertEqual(result["choices"], [])
                self.assertTrue(any("TDX" in warning for warning in result["warnings"]))

    def test_conditional_access_is_not_all_day(self):
        for desc in ("公有小型車全天開放", "公有小型車開放24小時。"):
            row = {
                **FREE,
                "Description": desc,
                "CarParkName": {"Zh_tw": "元智公園停車場"},
            }
            self.assertEqual(
                self.result(row, scenario="overnight")["choices"][0]["source"],
                p.ALL_DAY,
            )
        for note in ("最多2小時", "限本里居民使用", "非全天開放"):
            with self.subTest(note=note):
                row = {**FREE, "Description": FREE["Description"] + "，" + note}
                self.assertEqual(self.result(row, scenario="overnight")["choices"], [])
                self.assertEqual(self.result(row)["choices"], [])

    def test_vehicle_veto_applies_to_tdx_too(self):
        for key in (
            "vehicle",
            "motor_vehicle",
            "motorcar",
            "motor_vehicle:conditional",
        ):
            with self.subTest(key=key):
                self.assertEqual(self.result(FREE, **{key: "no"})["choices"], [])
        self.assertFalse(p.lot_conflict("甲", {"motorcar": "no"}, "yellow"))
        self.assertTrue(p.lot_conflict("甲", {"motor_vehicle": "no"}, "yellow"))

    def test_switch_to_driving_must_intercept_before_normal_reply(self):
        for text in (
            "不騎黃牌，改開車去六福村",
            "開車去六福村，不騎重機",
            "原本騎黃牌，改開車去六福村",
            "原本騎黃牌去甲，改開車去六福村",
            "去六福村，改開車",
        ):
            with self.subTest(text=text):
                normal = Mock(return_value="一般回覆")
                backend = Mock(side_effect=TimeoutError)
                self.assertEqual(
                    omi_gate.dispatch({"text": text}, normal, backend), omi_gate.SAFE
                )
                normal.assert_not_called()
                self.assertEqual(backend.call_args.args[0]["mode"], "car")
                self.assertEqual(backend.call_args.args[0]["destination"], "六福村")
        for text in ("不騎黃牌，改搭公車去六福村", "不開車，改騎重機去六福村"):
            self.assertEqual(p.parse({"text": text}), (False, None))
