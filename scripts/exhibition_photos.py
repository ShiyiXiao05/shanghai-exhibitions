"""Maintain small, credited site-local previews of verified, freely licensed venue photos."""

from concurrent.futures import ThreadPoolExecutor
from html import unescape
from io import BytesIO
import json
from pathlib import Path
from urllib.parse import urlsplit

import requests
from lxml import html
from PIL import Image, ImageOps

SITE = Path(__file__).resolve().parents[1] / "site"
COMMONS = "https://commons.wikimedia.org/w/api.php"
VENUE_FILES = {
    "上海博物馆人民广场馆": ("shm-square", "Shanghai Museum on People's Square.jpg"),
    "上海博物馆东馆": ("shm-east", "Shanghai East Museum - 54128132235.jpg"),
    "上海市历史博物馆": ("history", "Shanghai History Museum 20181021.jpg"),
    "上海自然博物馆": ("nature", "Shanghai Natural History Museum (New) 01.JPG"),
    "上海天文馆": ("astronomy", "Shanghai Astronomy Museum 1.jpg"),
    "上海科技馆": ("science", "Shanghai Science and Technology Museum.jpg"),
    "上海中国航海博物馆": ("maritime", "China Maritime Museum Entrance.JPG"),
    "上海世博会博物馆": ("expo", "Expo Museum Shanghai, main gate and flags.jpg"),
    "浦东美术馆": ("map", "Museum of Art Pudong from the Bund.jpg"),
    "龙美术馆（西岸馆）": ("long-west", "20251129 Long Museum West Bund (II).jpg"),
    "刘海粟美术馆": ("liu-haisu", "Liu Haisu Art Museum 01.jpg"),
    "程十发美术馆": ("cheng-shifa", "程十发美术馆 20231114.jpg"),
    "上海美术馆（中华艺术宫）": ("china-art", "China Art Museum, Shanghai.jpg"),
    "上海油罐艺术中心": ("tank", "Appearance of Tank Shanghai,Jul 2020.jpg"),
    "上海当代艺术博物馆": ("psa", "Shanghai - Power Station of Art (12250847504).jpg"),
    "上海外滩美术馆": ("ram", "Rockbund Art Museum, Shanghai.JPG"),
    "西岸美术馆": (
        "west-bund",
        "Appearance of west bund museum shanghai, June 2020.jpg",
    ),
}
HEADERS = {
    "User-Agent": "ShanghaiExhibitionIndex/1.0 (+https://github.com/ShiyiXiao05/shanghai-exhibitions)"
}


def metadata_text(meta, key):
    value = meta.get(key, {}).get("value", "")
    if not value:
        return ""
    return " ".join(
        unescape(
            html.fragment_fromstring(value, create_parent=True).text_content()
        ).split()
    )


def commons_metadata(filenames):
    params = {
        "action": "query",
        "format": "json",
        "formatversion": 2,
        "prop": "imageinfo",
        "titles": "|".join("File:" + name for name in filenames),
        "iiprop": "url|extmetadata",
        "iiurlwidth": 960,
        "iiextmetadatafilter": "Artist|Credit|LicenseShortName|LicenseUrl",
        "redirects": 1,
    }
    response = requests.get(COMMONS, params=params, headers=HEADERS, timeout=20)
    response.raise_for_status()
    query = response.json()["query"]
    pages = {p["title"]: p for p in query["pages"]}
    redirects = {r["from"]: r["to"] for r in query.get("redirects", [])}
    results = {}
    for f in filenames:
        title = "File:" + f
        page = pages.get(redirects.get(title, title), {})
        result = page.get("imageinfo", [])
        if result:
            results[f] = result[0]
    return results


def cache_photo(slug, info):
    meta = info["extmetadata"]
    author = metadata_text(meta, "Artist")
    license_name = metadata_text(meta, "LicenseShortName")
    license_url = metadata_text(meta, "LicenseUrl")
    if not author or not (
        license_name.startswith(("CC BY", "CC0")) or license_name == "Public domain"
    ):
        raise ValueError("missing author or unrecognized licence")
    if not license_url and license_name == "Public domain":
        license_url = "https://creativecommons.org/publicdomain/mark/1.0/"
    if license_url.startswith("//"):
        license_url = "https:" + license_url
    if not license_url:
        raise ValueError("missing licence link")
    url = info.get("thumburl") or info["url"]
    if urlsplit(url).scheme != "https" or urlsplit(url).hostname not in {
        "thumb.wikimedia.org", "upload.wikimedia.org"
    }:
        raise ValueError("unexpected image host")
    with requests.get(url, headers=HEADERS, timeout=25, stream=True) as response:
        response.raise_for_status()
        buffer = BytesIO()
        for chunk in response.iter_content(65536):
            buffer.write(chunk)
            if buffer.tell() > 12_000_000:
                raise ValueError("image too large")
    buffer.seek(0)
    with Image.open(buffer) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        if image.width < 240 or image.height < 140:
            raise ValueError("image too small")
        image.thumbnail((1152, 864))
        path = SITE / "assets" / "venues" / (slug + ".webp")
        path.parent.mkdir(exist_ok=True)
        temp = path.with_suffix(".tmp")
        image.save(temp, "WEBP", quality=84, method=6)
        temp.replace(path)
    return {
        "url": path.relative_to(SITE).as_posix(),
        "source": info["descriptionurl"],
        "credit": author,
        "license": license_name,
        "licenseUrl": license_url.replace("http://", "https://", 1),
    }


def refresh_venue_photos():
    dest = SITE / "data" / "venue-photos.js"
    prefix = "window.VENUE_PHOTOS = "
    previous = (
        json.loads(dest.read_text().removeprefix(prefix).strip().removesuffix(";"))
        if dest.exists()
        else {}
    )
    needed = {
        name: (slug, f)
        for name, (slug, f) in VENUE_FILES.items()
        if name not in previous or not (SITE / previous[name]["url"]).is_file()
    }
    if not needed:
        return
    try:
        information = commons_metadata([f for _, f in needed.values()])
    except (requests.RequestException, ValueError, KeyError) as e:
        print(f"::warning::Venue photo catalogue unavailable: {e}")
        return

    def process(item):
        name, (slug, f) = item
        try:
            photo = cache_photo(slug, information[f])
            return name, photo
        except (requests.RequestException, OSError, ValueError, KeyError) as e:
            print(f"::warning::Venue photo {name}: {e}")
            return name, None

    with ThreadPoolExecutor(max_workers=2) as pool:
        for name, photo in pool.map(process, needed.items()):
            if photo:
                previous[name] = photo
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(
        prefix
        + json.dumps(previous, ensure_ascii=False, indent=2, sort_keys=True)
        + ";\n"
    )
    tmp.replace(dest)
    print(f"Cached {len(previous)} credited venue photographs")


if __name__ == "__main__":
    refresh_venue_photos()
