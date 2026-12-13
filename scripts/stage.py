"""Read public Shanghai performance listings from theatre and presenter websites."""

import re
import json
from datetime import date, datetime
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

import requests
from lxml import html

TZ = ZoneInfo("Asia/Shanghai")
CULTURE = "https://www.shcstheatre.com"
EAST = "https://www.shoac.com.cn"
SMG = "https://smg.culture.cn"
DISTRICTS = "浦东新区 黄浦区 徐汇区 长宁区 静安区 普陀区 虹口区 杨浦区 闵行区 宝山区 嘉定区 金山区 松江区 青浦区 奉贤区 崇明区".split()
ART = {"音乐剧": "musical", "话剧": "drama", "歌剧": "opera"}
GENRES = {"Musical": "音乐剧", "HuaJu": "话剧", "Opera": "歌剧"}
EXCLUDED = re.compile(
    r"京剧|昆曲|昆剧|越剧|沪剧|黄梅戏|淮剧|锡剧|评弹|戏曲|滑稽|独脚戏|放映|高清影像|音乐会|特别现场音乐会"
)
# These listings are broadcasts of theatre productions.
SCREENINGS = {"6ae44d202a502f00014223da", "6ae44d202a502f00014223d5"}


def get(session, url, **kwargs):
    response = session.get(url, timeout=20, **kwargs)
    response.raise_for_status()
    return response


def stage_image(source_name, *candidates, base=""):
    for candidate in candidates:
        if not isinstance(candidate, str) or not candidate.strip():
            continue
        try:
            url = urljoin(base, candidate.strip())
            parts = urlsplit(url)
            if parts.scheme == "https" and parts.hostname:
                return {"image": {"url": url, "credit": source_name}}
        except ValueError:
            continue
    return {}


def first_still(images, separator):
    return images.split(separator, 1)[0] if isinstance(images, str) else None


def stage_item(
    item_id,
    title,
    category,
    venue,
    address,
    source,
    source_name,
    start,
    end,
    sessions,
    hall="",
    *pictures,
    picture_base="",
):
    return dict(
        id=item_id,
        kind="stage",
        title=title.strip(),
        category=category,
        art=ART[category],
        venue=venue,
        hall=hall,
        address=address,
        district=next((d for d in DISTRICTS if d in address), "区域待核"),
        source=source,
        sourceName=source_name,
        start=start,
        end=end,
        sessions=sorted(set(sessions)),
        **stage_image(source_name, *pictures, base=picture_base),
    )


def culture_square():
    session = requests.Session()
    listing = CULTURE + "/Program/programList.aspx"
    root = html.fromstring(get(session, listing).content.decode("utf-8-sig"))
    links = sorted(
        {
            urljoin(listing, h)
            for h in root.xpath('//a[contains(@href,"ProgramDetails.aspx")]/@href')
        }
    )
    if not links:
        raise ValueError("Culture Square did not return a programme listing")
    items = []
    for url in links:
        page = get(session, url).content.decode("utf-8-sig")
        marker = re.search(r'var r\s*=\s*(\{[^\n]*?"ParameterSCS_TIME")', page)
        if not marker:
            raise ValueError("Missing public programme data on " + url)
        data = json.JSONDecoder().raw_decode(page[marker.start(1) :])[0]["data"][
            "tblprogram"
        ][0]
        title = data["SCS_WEB_BRIEFNAME"]
        category = data["SCS_PERFORMANCE_TYPENAME"]
        if (
            category not in ART
            or EXCLUDED.search(title)
            or "上海文化广场" not in (data.get("I_GROUND_ID_NAME") or "")
        ):
            continue
        program_id = str(data["I_PROGRAM_ID"])
        response = session.post(
            CULTURE + "/webapi.ashx?op=Gettblprogram",
            data={"id": program_id, "token": ""},
            headers={
                "Referer": url,
                "X-Requested-With": "XMLHttpRequest",
                "Origin": CULTURE,
            },
            timeout=20,
        )
        response.raise_for_status()
        payload = response.json()
        if payload.get("code") != 0:
            raise ValueError("Could not read published Culture Square showtimes")
        sessions = [
            datetime.fromisoformat(row["DT_EVENT_DATETIME"]).strftime("%Y-%m-%d %H:%M")
            for row in (payload["data"].get("TBLEVENT") or [])
            if str(row["I_PROGRAM_ID"]) == program_id
        ]
        dates = re.findall(
            r"\d{4}[.-]\d{2}[.-]\d{2}", data.get("SCS_WEBPERCYCLE") or ""
        )
        if dates:
            start, end = dates[0].replace(".", "-"), dates[-1].replace(".", "-")
        elif sessions:
            start, end = min(sessions)[:10], max(sessions)[:10]
        else:
            raise ValueError("Missing performance dates for " + title)
        items.append(
            stage_item(
                "square-" + program_id,
                title,
                category,
                "上海文化广场",
                "黄浦区复兴中路597号",
                url,
                "上海文化广场",
                start,
                end,
                sessions,
                data.get("VC_VENUE_IDNAME") or "",
                first_still(data.get("SCS_PC_LUNBO_YCJS_PIC"), ";"),
                data.get("SCS_PC_YMXQ_PIC"),
                picture_base="https://pic.shcstheatre.com/",
            )
        )
    return items


def oriental_arts():
    session = requests.Session()
    session.headers.update(
        {"theater": "1323", "channel": "theatre_pc", "Referer": EAST + "/"}
    )

    def feed(path):
        data = get(session, EAST + "/platform-backend/" + path).json()
        if str(data["code"]) != "200" or not isinstance(data.get("data"), list):
            raise ValueError("Unrecognized Oriental Art Center response")
        return data["data"]

    items = {}
    for floor in feed("cms/theater/dongyi-floor"):
        for module in floor.get("pageModDTO") or []:
            for show in module.get("recommendProducts") or []:
                category = show.get("subCategoryName")
                title = show["productNameShort"]
                place = show.get("placeCname") or ""
                if (
                    category not in ART
                    or EXCLUDED.search(title)
                    or show.get("cityName") != "上海"
                    or "东方艺术中心" not in place
                ):
                    continue

                def day(ms):
                    return datetime.fromtimestamp(ms / 1000, TZ).date().isoformat()

                pid = str(show["productId"])
                items[pid] = stage_item(
                    "shoac-" + pid,
                    title,
                    category,
                    "上海东方艺术中心",
                    "浦东新区丁香路425号",
                    EAST + "/#/detail?projectId=" + str(show["projectId"]),
                    "上海东方艺术中心",
                    day(show["productStartTime"]),
                    day(show["productEndTime"]),
                    [],
                    place,
                    show.get("productImg"),
                    show.get("verticalPictureUrl"),
                )
    # The public monthly calendar supplies actual curtain times, separately from the run dates.
    today = datetime.now(TZ).date()
    months = set()
    for e in items.values():
        first = max(date.fromisoformat(e["start"]).replace(day=1), today.replace(day=1))
        end = date.fromisoformat(e["end"])
        while first <= end:
            months.add((first.year, first.month))
            first = date(first.year + first.month // 12, first.month % 12 + 1, 1)
    for year, month in sorted(months):
        for day in feed(f"good/theater/dongyi-products/{year}/{month}"):
            for show in day.get("products") or []:
                event = items.get(str(show["productId"]))
                if event:
                    stamp = datetime.fromisoformat(
                        day["date"] + " " + show["showTime"]
                    ).strftime("%Y-%m-%d %H:%M")
                    event["sessions"].append(stamp)
    for event in items.values():
        event["sessions"] = sorted(set(event["sessions"]))
    return list(items.values())


def advertised_dates(label):
    matches = re.findall(r"(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日", label)
    if not matches or not matches[0][0] or len(matches) > 2:
        raise ValueError("Unrecognized advertised performance dates: " + label)
    year, month, day = map(int, matches[0])
    start = date(year, month, day)
    if len(matches) == 1:
        return start.isoformat(), start.isoformat()
    last_year, last_month, last_day = matches[1]
    end = date(
        int(last_year or year + (int(last_month) < month)),
        int(last_month),
        int(last_day),
    )
    if end < start:
        raise ValueError("Reversed performance dates")
    return start.isoformat(), end.isoformat()


def presenter_list(previous):
    session = requests.Session()
    params = {
        "cityId": "BL1106",
        "siteId": "65717f3a7562ec0001345252",
        "lang": "zh",
        "src": "WEB",
        "terminalSrc": "WEB",
        "utcOffset": "480",
        "currency": "CNY",
    }

    def feed(path, extra=None):
        data = get(
            session, SMG + "/cyy_gatewayapi/" + path, params={**params, **(extra or {})}
        ).json()
        if str(data.get("statusCode")) != "200":
            raise ValueError("Could not read the public SMG programme")
        return data["data"]

    layout = feed("home/pub/v5/layouts", {"page": "HOME"})
    ids = set()

    def visit(node):
        if isinstance(node, list):
            for child in node:
                visit(child)
        elif isinstance(node, dict):
            if (
                node.get("targetType") == "SHOW"
                and node.get("showType") in GENRES
                and node.get("cityName") == "上海市"
            ):
                ids.add(node["showId"])
            for child in node.values():
                if isinstance(child, (dict, list)):
                    visit(child)

    if not layout.get("components"):
        raise ValueError("Empty SMG homepage layout")
    visit(layout["components"])
    today = datetime.now(TZ).date().isoformat()
    # Homepage recommendations rotate; continue checking previously found current productions.
    ids.update(e["id"][4:] for e in previous if e.get("end", "") >= today)
    shows = []
    for sid in sorted(ids - SCREENINGS):
        data = feed(f"show/pub/v5/show/{sid}/static", {"source": "FROM_QUICK_ORDER"})[
            "basicInfo"
        ]
        title = data["showName"]
        category = GENRES.get(data.get("showType", {}).get("name"))
        if (
            not category
            or EXCLUDED.search(title)
            or data.get("cityName") != "上海市"
            or data.get("venueDisplayAdvance")
        ):
            continue
        start, end = advertised_dates(data["showDate"])
        full = data["venueName"].strip()
        venue, hall = full, ""
        for prefix in (
            "上海大剧院",
            "上海大歌剧院",
            "上海文化广场",
            "上海艺海剧院",
            "美琪大戏院",
            "兰心大戏院",
            "话剧艺术中心",
        ):
            if full.startswith(prefix):
                venue = "上海话剧艺术中心" if prefix == "话剧艺术中心" else prefix
                hall = full[len(prefix) :].strip(" -·（）")
                break
        item = stage_item(
            "smg-" + sid,
            title,
            category,
            venue,
            data["venueAddress"].strip(),
            SMG + "/content/" + sid + "?showId=" + sid,
            "演际 · 上海文广演艺",
            start,
            end,
            [start] if start == end else [],
            hall,
            data.get("posterUrl"),
        )
        if "剧院魅影" in title:
            item.update(
                aliases=["歌剧魅影", "The Phantom of the Opera"],
                summary="安德鲁·劳埃德·韦伯的音乐剧在上海大剧院上演。故事发生在巴黎歌剧院，年轻歌者克里斯汀与藏身剧院的魅影相遇。",
            )
        shows.append(item)
    return shows


def grand_theatre():
    base = "https://www.shgtheatre.com"
    api = base + "/thvendor/ticket/"
    session = requests.Session()
    session.headers.update({"cmpappkey": "grandtheatrepc"})

    def posted(route, fields):
        response = session.post(api + route, data=fields, timeout=20)
        response.raise_for_status()
        body = response.json()
        if body.get("success") is not True:
            raise ValueError("Unrecognized Shanghai Grand Theatre response")
        return body["data"]

    listings = posted("program/getHotProgramList.xhtml", {"showSite": "pclist"})
    if not isinstance(listings, list):
        raise ValueError("Invalid Shanghai Grand Theatre catalogue")
    items = []
    for show in listings:
        genre = (show.get("category") or "").split()
        if not genre or genre[0] not in ART or show.get("stadiumName") != "上海大剧院":
            continue
        pid = str(show["id"])
        detail = posted("program/getProgramById.xhtml", {"programId": pid})
        if EXCLUDED.search(detail["fullCnName"]):
            continue
        sessions = []
        if detail.get("programKey"):
            body = get(
                session,
                api + "listScheduleByDate.xhtml",
                params={"programId": pid, "date": "", "action": "commit"},
                headers={"programkey": detail["programKey"]},
            ).json()
            if body.get("success") is not True or not isinstance(
                body.get("data"), list
            ):
                raise ValueError("Unrecognized Shanghai Grand Theatre schedule")
            sessions = [
                datetime.fromisoformat(s["playTime"]).strftime("%Y-%m-%d %H:%M")
                for s in body["data"]
            ]
        e = stage_item(
            "grand-" + pid,
            detail["fullCnName"],
            genre[0],
            "上海大剧院",
            "黄浦区人民大道300号",
            base + "/shtheatre/index.html#/ticket/detail/" + pid,
            "上海大剧院",
            detail["startTime"][:10],
            detail["endTime"][:10],
            sessions,
            detail.get("venueName") or "",
            first_still(detail.get("posters1"), ","),
            detail.get("horizontalPoster"),
            detail.get("verticalPoster"),
            detail.get("otherPoster"),
        )
        if "剧院魅影" in e["title"]:
            e.update(
                aliases=["歌剧魅影", "The Phantom of the Opera"],
                summary="安德鲁·劳埃德·韦伯的音乐剧在上海大剧院上演。故事发生在巴黎歌剧院，年轻歌者克里斯汀与藏身剧院的魅影相遇。",
            )
        items.append(e)
    return items
