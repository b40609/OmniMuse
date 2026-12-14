"""Extract county polygons for local TDX selection from the same Taiwan PBF."""

import json
import sys
from pathlib import Path

import osmium as osm

CITIES = dict(
    zip(
        [
            "臺北市",
            "新北市",
            "桃園市",
            "臺中市",
            "臺南市",
            "高雄市",
            "基隆市",
            "新竹市",
            "嘉義市",
            "新竹縣",
            "苗栗縣",
            "彰化縣",
            "南投縣",
            "雲林縣",
            "嘉義縣",
            "屏東縣",
            "宜蘭縣",
            "花蓮縣",
            "臺東縣",
            "澎湖縣",
            "金門縣",
            "連江縣",
        ],
        [
            "Taipei",
            "NewTaipei",
            "Taoyuan",
            "Taichung",
            "Tainan",
            "Kaohsiung",
            "Keelung",
            "Hsinchu",
            "Chiayi",
            "HsinchuCounty",
            "MiaoliCounty",
            "ChanghuaCounty",
            "NantouCounty",
            "YunlinCounty",
            "ChiayiCounty",
            "PingtungCounty",
            "YilanCounty",
            "HualienCounty",
            "TaitungCounty",
            "PenghuCounty",
            "KinmenCounty",
            "LienchiangCounty",
        ],
        strict=True,
    )
)


def build(pbf, out):
    processor = (
        osm.FileProcessor(pbf)
        .with_locations()
        .with_areas(
            osm.filter.TagFilter(("boundary", "administrative")),
            osm.filter.TagFilter(
                ("admin_level", "4"),
                ("admin_level", "6"),
                ("admin_level", "7"),
                ("admin_level", "8"),
            ),
        )
        .with_filter(osm.filter.EntityFilter(osm.osm.AREA))
    )
    factory = osm.geom.GeoJSONFactory()
    counties = {}
    districts = {}
    for area in processor:
        name = area.tags.get("name")
        if area.from_way():
            continue
        parent = area.tags.get("is_in:city", "") + area.tags.get("is_in", "")
        if name in CITIES:
            polygons = json.loads(factory.create_multipolygon(area))["coordinates"]
            counties[CITIES[name]] = polygons
        elif parent:
            for key, city in CITIES.items():
                if key in parent:
                    districts.setdefault(city, []).extend(
                        json.loads(factory.create_multipolygon(area))["coordinates"]
                    )
                    break
    for city, polygons in districts.items():
        if city not in counties:
            print("district fallback", city, len(polygons))
            counties[city] = polygons
    if not counties:
        raise ValueError("未擷取縣市界")
    print(
        "areas",
        len(counties),
        "missing",
        sorted(set(CITIES.values()) - counties.keys()),
    )
    with Path(out).open("x", encoding="utf8") as stream:
        json.dump(counties, stream, separators=(",", ":"))


if __name__ == "__main__":
    build(*sys.argv[1:])
