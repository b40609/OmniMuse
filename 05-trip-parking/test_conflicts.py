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
    def result(self, *rows, city="Taipei", scenario="outing", name="地圖場", **tags):
        local = [(name, "lot", POS, None, {"fee": "no", "access": "yes", **tags})]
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

    def test_map_veto_cannot_be_bypassed_by_tdx(self):
        for tags in (
            {"fee:motorcar": "yes"},
            {"charge:motorcar": "30 TWD/hour"},
            {"payment:cash": "yes"},
            {"opening_hours:conditional": "closed @ (Su)"},
            {"parking:condition": "ticket"},
            {"restriction": "residents"},
            {"description": "每小時30元"},
            {"operator": "私人停車場"},
            {"name": "大客車停車場"},
            {"note": "每次30元"},
        ):
            with self.subTest(tags=tags):
                self.assertEqual(self.result(FREE, **tags)["choices"], [])
        for distance in (34, 36):
            row = {
                **FREE,
                "CarParkPosition": {
                    "PositionLat": POS[0] + distance / 111195,
                    "PositionLon": POS[1],
                },
            }
            self.assertEqual(
                bool(self.result(row, **{"fee:motorcar": "yes"})["choices"]),
                distance > 35,
            )

    def test_tdx_hours_are_not_stay_limits(self):
        for note in (
            "開放24小時，前24小時免費",
            "24小時開放，超過24小時另行計費",
            "全天開放，逾24小時拖吊",
            "未全天開放",
            "非開放24小時",
            "並未全日開放",
            "無全天開放",
            "全天開放，24小時內免費",
            "非 24 小時開放",
            "開放24小時內免費",
            "開放24小時後另計",
            "並非提供24小時開放",
            "不一定全天開放",
            "不提供全天開放",
            "全天開放，前 24 小時免費",
            "無法全天開放",
            "無法24小時開放",
            "不再全天開放",
            "不再開放24小時",
            "不保證全天開放",
            "全天開放，當日免費，隔日另計",
            "全天開放，逾時另計",
            "24小時開放，前一天免費",
        ):
            with self.subTest(note=note):
                row = {**FREE, "Description": "公有小型車" + note}
                self.assertEqual(self.result(row, scenario="overnight")["choices"], [])
                self.assertEqual(self.result(row)["choices"], [])
        row = {**FREE, "Description": "公有小型車全年無休全天開放"}
        self.assertEqual(
            self.result(row, scenario="overnight")["choices"][0]["source"], p.ALL_DAY
        )

    def test_final_vehicle_and_destination_reach_backend(self):
        for mode, text in (
            ("yellow", "原本改開車，改騎黃牌去六福村"),
            ("yellow", "不改開車，改騎黃牌去六福村"),
            ("car", "原本騎黃牌去六福村，今天不騎黃牌，開車去"),
            (None, "今天不開車去六福村，也不改開車"),
            (None, "不改開車去六福村"),
            ("car", "原本騎黃牌，改開汽車去六福村"),
            ("car", "原本騎黃牌，改自駕去六福村"),
            ("car", "原本騎黃牌重機，不騎重機，開車去六福村"),
            ("car", "原本騎黃牌去南科考古館，改去六福村，改開車"),
            ("car", "六福村，改開車"),
            ("car", "改開車，六福村"),
            ("car", "去六福村改開車"),
            ("car", "原本騎黃牌去甲改去六福村改開車"),
            ("car", "開車去六福村，今天不去南科考古館"),
            ("car", "開車去六福村，不改去甲"),
            ("car", "開車去六福村，先到超商加油"),
            ("car", "開車去六福村，停到明早"),
            ("car", "開車去六福村停到明早"),
            ("car", "原本騎黃牌去甲，改開車，六福村"),
            ("yellow", "開車去甲，改騎黃牌到六福村"),
            ("car", "開車去六福村，順路去加油"),
            ("car", "原本開車去甲,改去六福村,改開車"),
            ("car", "開車去六福村，不改騎黃牌"),
            (None, "別改開車去六福村"),
            (None, "不要改開車去六福村"),
            (None, "沒改開車去六福村"),
            (None, "開車去六福村，改搭高鐵"),
            (None, "開車去六福村，改搭計程車"),
            (None, "開車去六福村，改騎白牌"),
            ("car", "開車去六福村，不再改去南科考古館"),
            ("car", "開車去六福村，不用改去南科考古館"),
            ("car", "開車去六福村，沒有改去南科考古館"),
            ("car", "開車去六福村，不想去南科考古館"),
            ("car", "開車去六福村，今天不往南科考古館"),
            ("car", "開車去六福村，玩到晚上"),
            ("car", "開車去六福村，待到明早"),
            ("car", "開車去六福村，到現場再看"),
            ("car", "開車去六福村，我順路去加油"),
            ("car", "開車去六福村，想先去超商買水"),
            ("car", "原本騎黃牌去六福村，今天不騎黃牌，開車去就好"),
            ("car", "去六福村改成開車"),
            ("car", "開車去六福村，不改搭計程車"),
            ("car", "開車去六福村，不改搭客運"),
            ("car", "開車去六福村，不改騎白牌"),
            ("car", "開車去六福村，不是騎黃牌"),
            (None, "不是開車去六福村"),
            (None, "並非開車去六福村"),
            (None, "沒有要開車去六福村"),
        ):
            with self.subTest(text=text):
                normal = Mock(return_value="normal")
                backend = Mock(side_effect=TimeoutError)
                reply = omi_gate.dispatch({"text": text}, normal, backend)
                if mode is None:
                    backend.assert_not_called()
                    self.assertEqual(reply, "normal")
                else:
                    normal.assert_not_called()
                    request = {"mode": mode, "destination": "六福村"}
                    if "順路去加油" in text:
                        request["stops"] = ["fuel"]
                    if "停到明早" in text:
                        request["scenario"] = "overnight"
                    backend.assert_called_once_with(request)
                    self.assertEqual(reply, omi_gate.SAFE)

    def test_no_destination_in_vehicle_only_switch(self):
        for text in ("改開車，改騎黃牌", "騎黃牌，改開車", "開車，不騎黃牌"):
            with self.subTest(text=text):
                self.assertEqual(p.parse({"text": text}), (True, None))

    def test_short_walk_estimate_cannot_displace_verified_stops(self):
        rows = [
            (str(i), (POS[0] + i * 0.001, POS[1]), s)
            for i, s in enumerate((p.AERIAL, p.OBSERVED, "TDX", p.OSM_LOT))
        ]
        ranked = p.rank(
            rows, POS, None, lambda a, *_: 60 if a == POS else 120, scenario="quick"
        )
        self.assertCountEqual([c["name"] for c in ranked], ["1", "2", "3"])

    def test_tainan_rejections_veto_other_sources(self):
        base = {
            "停車場型態": "公有免費停車場",
            "停車場名稱": "測試公有場",
            "一般小型車數量": "10",
            "備註欄": "",
            "收費時間": "",
            "收費費率": "",
            "即時車位": "5",
            "經緯度": p.coord(POS),
        }

        def feed(root, now, kind):
            other = {
                "經緯度": "23.1,120.2",
                "lnglat": "23.1,120.2",
                "chargeFee": None,
                "car": 5,
            }
            return {"success": True, "data": [row if kind == "tn" else other]}

        with patch.object(p, "refresh_tainan", side_effect=feed):
            row = base
            self.assertEqual(
                self.result(city="Tainan")["choices"][0]["name"], "測試公有場"
            )
            for bad in (
                {
                    "備註欄": "員工專用，施工封閉",
                    "收費時間": "08:00-22:00",
                    "收費費率": "每小時30元",
                    "即時車位": "0",
                },
                {"收費費率": "每小時30元"},
                {"收費時間": "晚間"},
                {"備註欄": "員工專用"},
                {"備註欄": "施工封閉"},
                {"即時車位": 0},
                {"一般小型車數量": "0"},
                {"停車場型態": "民營"},
                {"一般小型車數量": None},
            ):
                with self.subTest(bad=bad):
                    row = {**base, **bad}
                    self.assertEqual(self.result(city="Tainan")["choices"], [])

    def test_estimates_do_not_count_or_enter_navigation(self):
        for first, count in ((p.OBSERVED, 1), (p.AERIAL, 0)):
            with self.subTest(first=first):
                rows = [
                    (str(i), (POS[0] + i * 0.001, POS[1]), s)
                    for i, s in enumerate((first, p.INFERRED, p.AERIAL))
                ]
                with patch.object(p, "shoulder_options", return_value=rows):
                    result = self.result(scenario="quick", parking="underground")
                self.assertEqual(len(result["choices"]), 3)
                self.assertFalse(result["complete"])
                self.assertEqual(result["audit"]["plan"]["verified_count"], count)
                reply = omi_gate.check(result, "園區")
                self.assertIn(f"已核 {count}/3", reply)
                self.assertIn("推估", reply)
                links = [line for line in reply.splitlines() if "https://" in line]
                self.assertEqual(len(links), 2 if count else 0)
                for _, pos, _ in rows[1:]:
                    self.assertNotIn(p.coord(pos).replace(",", "%2C"), " ".join(links))
                result["audit"]["plan"]["verified_count"] = 3
                with self.assertRaises(ValueError):
                    omi_gate.check(result, "園區")
                del result["audit"]["plan"]["verified_count"]
                result["complete"] = True
                with self.assertRaises(ValueError):
                    omi_gate.check(result, "園區")
