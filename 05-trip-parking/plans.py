"""Trip preferences and parking policy shared by the host and the gate."""

import datetime as dt
import re

OBSERVED = "白線路肩・曾實停免費"
INFERRED = "白線路肩・同段免費推估"
AERIAL = "白線路肩・航照推估免費"
OSM_LOT = "OSM 標示免費"
TAICHUNG = "臺中市公有免費停車場"
TAINAN_LOT = "臺南市公有免費停車場"
ALL_DAY = "TDX・全天開放"
STALL = "路側車格查核"
UNMARKED = "無標線路側查核"
CURB_SOURCES = (OBSERVED, INFERRED, AERIAL, "路側查核", STALL, UNMARKED)
# Lower grades require fewer on-site assumptions. No grade asserts legality.
CLASSES = {
    "TDX": ("公有場", 0),
    ALL_DAY: ("公有場", 0),
    TAICHUNG: ("公有場", 0),
    TAINAN_LOT: ("公有場", 0),
    STALL: ("路邊車格", 1),
    "路側查核": ("白線路肩", 2),
    UNMARKED: ("無標線路側", 2),
    OBSERVED: ("白線路肩", 3),
    OSM_LOT: ("地圖停車場", 3),
    AERIAL: ("白線路肩", 5),
    INFERRED: ("白線路肩", 4),
}
STRATEGY = {
    "outing": "久停出遊｜公有場、查核車格優先，再看路側證據與步行時間",
    "quick": "短停採買｜步行短優先，同時間選證據較強者，離車仍按停車規定",
    "overnight": "過夜｜只選明列全天開放且免費的公有場，先確認夜間出入及連停限制",
}
SERVICES = {"convenience": "超商", "fuel": "加油站"}


DRIVING = r"開車|自駕|開汽車|開小客車|開愛車|開著車|開轎車|開過去|開去"
YELLOW = r"騎黃牌(?:重機)?|黃牌重機|黃牌(?=去|到|出發|前往)"
TRANSPORT = re.compile(
    rf"(?P<neg>不是|並非|沒有要|不要|不用|不再|不想|不|沒(?:有)?|別)?"
    rf"(?:(?:改(?:成|為)?)?"
    rf"(?:(?P<car>{DRIVING})|(?P<yellow>{YELLOW})|(?P<other>騎重機|重機|騎車|騎機車|搭車|搭公車|搭高鐵|搭捷運|搭火車))"
    r"|(?P<switch>改騎|改搭))"
)


def travel_mode(event):
    """Honor structured input, otherwise process switches and cancellations in order."""
    mode = event.get("mode")
    if mode in ("yellow", "yellow_plate", "黃牌", "黃牌重機"):
        return "yellow"
    if mode:
        return "car" if mode in ("car", "driving", "汽車", "開車", "drive") else None
    text = event.get("text", "")
    current = "car" if re.search("找車位|汽車停車|免費停車", text) else None
    for match in TRANSPORT.finditer(text):
        kind = match.lastgroup
        if match["neg"]:
            if current == kind or (current == "yellow" and "重機" in match[0]):
                current = None
        else:
            current = kind if kind in ("car", "yellow") else None
    return current


def vehicle(event):
    return travel_mode(event) or "car"


def preferences(event):
    text = event.get("text", "")
    scenario = event.get("scenario")
    if scenario is None:
        if re.search("過夜|隔天|住一晚|停到明早", text) and not re.search(
            "不過夜|不需過夜", text
        ):
            scenario = "overnight"
        elif re.search(
            "短停|買東西|採買|買完就走",
            re.split("沿途|順路|途中|路上|中途|沿路", text)[0],
        ):
            scenario = "quick"
        else:
            scenario = "outing"
    if not isinstance(scenario, str) or scenario not in STRATEGY:
        raise ValueError("行程類型")
    stops = event.get("stops")
    if stops is None:
        stops = []
        for clause in re.split("[，。！？,；]", text):
            if not re.search("沿途|順路|途中|路上|中途|沿路", clause) or re.search(
                "不必|不要|不用|不去|不需", clause
            ):
                continue
            if re.search("超商|便利商店", clause):
                stops.append("convenience")
            if "加油" in clause:
                stops.append("fuel")
    if not isinstance(stops, list) or any(
        not isinstance(k, str) or k not in SERVICES for k in stops
    ):
        raise ValueError("停靠類型")
    return scenario, list(dict.fromkeys(stops))


def window(event, now, scenario):
    if event.get("until"):
        until = dt.datetime.fromisoformat(event["until"])
        if until.tzinfo is None:
            raise ValueError("缺少時區")
        until = until.astimezone(now.tzinfo)
        if until.date() > now.date():
            scenario = "overnight"
        elif scenario == "quick" and until - now > dt.timedelta(minutes=30):
            scenario = "outing"
    elif scenario == "overnight":
        until = now.replace(hour=8, minute=0, second=0, microsecond=0)
        if until <= now:
            until += dt.timedelta(days=1)
    else:
        until = now + dt.timedelta(minutes=20 if scenario == "quick" else 240)
    return scenario, until


def classify(source):
    kind, grade = CLASSES[source]
    return {
        "kind": kind,
        "risk": ("低", "低", "中", "中", "較高", "高")[grade],
        "fee": "航照推估免費"
        if source == AERIAL
        else "圖資標示免費"
        if source == OSM_LOT
        else "附近實停推估免費"
        if source == INFERRED
        else "曾實停免費"
        if source == OBSERVED
        else "免費",
        "stay": "全天開放"
        if source == ALL_DAY
        else "查核涵蓋本次"
        if source in (STALL, UNMARKED, "路側查核")
        else "時限現場確認",
    }


def verified_choices(choices):
    """Only documented free lots, checked curbs and actual parking reports count."""
    return [
        c
        for c in choices
        if c["source"]
        in (
            "TDX",
            ALL_DAY,
            TAICHUNG,
            TAINAN_LOT,
            STALL,
            "路側查核",
            UNMARKED,
            OBSERVED,
            OSM_LOT,
        )
    ]


def priority(c, scenario):
    grade = CLASSES[c["source"]][1]
    minutes = c["minutes"]
    return (
        (minutes, grade, c["name"])
        if scenario == "quick"
        else (grade, minutes, c["name"])
    )


def eligible(source, scenario):
    return source in CLASSES and (scenario != "overnight" or source == ALL_DAY)
