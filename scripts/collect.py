"""Update the public exhibition feeds; preserve the last snapshot on upstream failures."""
import argparse
import concurrent.futures
import json
import os
import re
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from html import unescape
from zoneinfo import ZoneInfo

import requests
from lxml import html
from stage import culture_square, oriental_arts, presenter_list, grand_theatre

SHM = 'https://www.shanghaimuseum.net/mu/'
WBM = 'https://wbmshanghai.com'
NOW = datetime.now(ZoneInfo('Asia/Shanghai'))
TODAY = NOW.date()
EAST = ('上海博物馆东馆', '浦东新区', '浦东新区世纪大道1952号')
WEST = ('上海博物馆人民广场馆', '黄浦区', '黄浦区人民大道201号')
PIECES = {
    'E00004238': ('archaeology', '从中美洲到安第斯山脉，透过不同文明的器物、信仰与建筑，看美洲古代社会如何理解天地。'),
    'E00004253': ('jewel', '纽约大都会艺术博物馆的珠宝藏品来到上海，串联不同地区的工艺、审美与身份表达。'),
    'E00004245': ('glaze', '从暂得楼捐赠的明清瓷器入手，观察釉色、器形与收藏趣味。'),
}
def exhibition_image(base, path, credit):
    if not isinstance(path, str) or not path.strip():
        return {}
    url = urljoin(base, unescape(unescape(path.strip())))
    if urlsplit(url).scheme != 'https':
        return {}
    return {'image': {'url': url, 'credit': credit}}

def museum_rows(endpoint, params):
    response = requests.post(urljoin(SHM, 'frontend/pg/display/' + endpoint),
                             json={'params': params, 'page': 1, 'limit': 200}, timeout=25)
    response.raise_for_status()
    result = response.json()
    if result.get('code') != 0 or not isinstance(result.get('data'), list) or result.get('count') != len(result['data']):
        raise ValueError('Unexpected or incomplete Shanghai Museum response')
    return result['data']

def museum_item(row, location, category, art, summary):
    venue, district, address = location
    return dict(id=row['code'], title=row['name'].strip(), venue=venue, district=district,
                address=address, category=category, art=art, summary=summary, sourceName='上海博物馆',
                source=urljoin(SHM, 'frontend/pg/m/article/id/' + row['code']))

def specials():
    result = []
    for row in museum_rows('search-exhibit', {'exhibitTypeCode':'OFFLINE_EXHIBITION','langCode':'CHINESE','offlineExhibitionType':'PRESENT'}):
        place = row.get('exhibitPlace') or ''
        location = EAST if '东馆' in place else WEST if '人民广场馆' in place else None
        if not location:  # Entries may be touring outside Shanghai.
            continue
        dates = re.findall(r'\d{4}-\d{2}-\d{2}', row['exhibitDateRange'])
        if len(dates) != 2:
            raise ValueError('Unrecognized exhibit date range')
        start, end = [date.fromisoformat(v).isoformat() for v in dates]
        art, summary = PIECES.get(row['code'], ('archaeology', ''))
        entry = museum_item(row, location, '文物考古', art, summary)
        picture = exhibition_image(SHM, row.get('picPath') or row.get('bannerPath'), '上海博物馆')
        result.append(dict(entry, start=start, end=end, hall=place, **picture))
    return result

def galleries():
    result = []
    for row in museum_rows('search-gallery', {'roadId':0,'langCode':'CHINESE','location':'EAST'}):
        if row['openFlag']['entryItemCode'] != 'TRUE':
            continue
        title = row['name']
        painting = any(k in title for k in ['书法','绘画','书画'])
        category = '绘画书法' if painting else '文物考古'
        art = 'ink' if painting else 'glaze' if '陶瓷' in title else 'jewel' if '玉器' in title else 'archaeology'
        entry = museum_item(row, EAST, category, art, '')
        picture = exhibition_image(SHM, row.get('widePicPath') or row.get('picPath'), '上海博物馆')
        result.append(dict(entry, permanent=True, **picture))
    return result

def westbund():
    response = requests.get(WBM+'/zh-hans/exhibition', timeout=25)
    response.raise_for_status()
    doc = html.fromstring(response.content.decode('utf-8'))
    cards = doc.xpath('//a[starts-with(@href,"/zh-hans/exhibition/")][.//time]')
    if not cards:
        raise ValueError('No dated cards found on the West Bund exhibition page')
    result = []
    for card in cards:
        value = card.find('.//time').text_content().strip()
        match = re.fullmatch(r'(\d{4})\.(\d{2})\.(\d{2})\s*[-–]\s*(?:(\d{4})\.)?(\d{2})\.(\d{2})', value)
        if not match:
            raise ValueError('Unrecognized West Bund dates: '+value)
        yr, m, d, endyear, em, ed = match.groups()
        start, end = date.fromisoformat(f'{yr}-{m}-{d}'), date.fromisoformat(f'{endyear or yr}-{em}-{ed}')
        if end < TODAY:
            continue
        title = card.xpath('.//*[contains(@class,"t-h6")]')[0].text_content().strip()
        path = card.get('href')
        hall = ' '.join(card.xpath('.//*[contains(@class,"t-overline")]/text()'))
        is_computer = '1615-event-computer-worlds' in path
        result.append(dict(id=path.rsplit('/', 1)[-1], title=title, venue='西岸美术馆', district='徐汇区',
                           address='徐汇区龙腾大道2600号', hall=hall, start=start.isoformat(), end=end.isoformat(),
                           category='当代艺术', art='computer' if is_computer else 'studio',
                           summary='从早期算法绘图到数字装置，近180件作品与档案串起艺术家和计算机共同创作的历史。' if is_computer else '',
                           source=urljoin(WBM,path), sourceName='西岸美术馆',
                           **exhibition_image(WBM, card.xpath('string(.//img[1]/@src)'), '西岸美术馆')))
    return result

def fotografiska():
    base = 'https://shanghai.fotografiska.com'
    response = requests.get(base+'/zh/current', timeout=25)
    response.raise_for_status()
    doc = html.fromstring(response.content.decode('utf-8'))
    cards = {a.get('href'):a for a in doc.xpath('//main//a[starts-with(@href,"/zh/exhibitions/")]')}
    if not cards:
        raise ValueError('No exhibition links on the Fotografiska listing')
    result = []
    for path, card in sorted(cards.items()):
        url = urljoin(base, path)
        response = requests.get(url, timeout=20)
        response.raise_for_status()
        detail = html.fromstring(response.content.decode('utf-8'))
        heading = detail.xpath('//main//h1')[0]
        subtitle = heading.xpath('following-sibling::h2[1]')
        title = heading.text_content().strip()
        if subtitle:
            title += '：' + subtitle[0].text_content().strip()
        dates = detail.xpath('//main//time/@datetime')
        if len(dates) < 2:
            raise ValueError('Missing starting or ending date for '+url)
        start, end = [date.fromisoformat(s[:10]).isoformat() for s in dates[:2]]
        is_hk = path.endswith('group-exhibition-hk')
        thumb = card.xpath('string(.//img[1]/@src)')
        if thumb.startswith('https://cdn.sanity.io/'):
            thumb = thumb.split('?')[0] + '?w=1280&q=82&auto=format'
        credit = card.xpath('string(.//img[1]/@alt)') or 'Fotografiska 上海'
        picture = exhibition_image(base, thumb, credit)
        result.append(dict(id='hong-kong' if is_hk else 'foto-'+path.rsplit('/',1)[-1], title=title,
                           venue='Fotografiska 影像艺术中心', district='静安区', address='静安区光复路127号',
                           category='摄影视像', art='light', start=start, end=end, source=url,
                           sourceName='Fotografiska 上海', **picture, summary='从何藩与同代摄影师的镜头，看香港街巷的光影、构图和城市生活。' if is_hk else ''))
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    dest = parser.parse_args().output
    prefix = 'window.COLLECTION = '
    old = json.loads(dest.read_text()[len(prefix):].rstrip(';\n')) if dest.exists() else {}
    registry = Path(__file__).resolve().parents[1] / 'site/data/venues.js'
    venues = json.loads(registry.read_text().removeprefix('window.VENUES = ').strip().removesuffix(';'))
    allowed = {venue['name'] for venue in venues}
    for feed in old.values():
        feed['items'] = [row for row in feed['items'] if row['venue'] in allowed]
    snapshot = dict(old)
    sources = {'shanghai-specials':specials, 'shanghai-east':galleries, 'west-bund':westbund, 'fotografiska':fotografiska,
               'grand-stage':grand_theatre, 'culture-square':culture_square, 'oriental-arts':oriental_arts,
               'smg-stage':lambda: presenter_list(old.get('smg-stage', {}).get('items', []))}
    successful = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        pending = {pool.submit(fn):key for key,fn in sources.items()}
        for task in concurrent.futures.as_completed(pending):
            key = pending[task]
            try:
                rows = [row for row in task.result() if row['venue'] in allowed]
                # Keep previously recorded, dated exhibitions for the calendar archive.
                previous = {r['id']:r for r in old.get(key, {}).get('items', [])}
                for row in rows:
                    prior = previous.get(row['id'], {})
                    if (not row.get('image') and prior.get('image') and
                            (row['venue'],row['title']) == (prior.get('venue'),prior.get('title'))):
                        row['image'] = prior['image']
                    if row.get('kind') == 'stage' and row['id'] in previous:
                        # Ticketing feeds can hide today's matinee as soon as it starts.
                        archived = [t for t in prior.get('sessions', [])
                                    if t[:10] < TODAY.isoformat() or
                                    (len(t) == 16 and t < NOW.strftime('%Y-%m-%d %H:%M'))]
                        row['sessions'] = sorted(set(row.get('sessions', []) + archived))
                ids = {r['id'] for r in rows}
                past = [r for r in old.get(key, {}).get('items', [])
                        if r['id'] not in ids and r.get('end', '9999') < TODAY.isoformat()]
                snapshot[key] = dict(checked=TODAY.isoformat(), items=rows+past)
                successful += 1
                print(key, len(rows), 'current')
            except (requests.RequestException, KeyError, IndexError, ValueError) as error:
                print(f'::warning::{key}: {error}',file=sys.stderr)
    if not successful:
        raise SystemExit('All upstream feeds failed; the previous site remains published')
    if set(snapshot) != set(sources):
        raise SystemExit('An initial snapshot is required for each source')
    payload = prefix + json.dumps(snapshot, ensure_ascii=False, indent=2, sort_keys=True) + ';\n'
    temp = dest.with_suffix('.tmp')
    temp.write_text(payload)
    os.replace(temp, dest)
if __name__ == '__main__':
    main()
