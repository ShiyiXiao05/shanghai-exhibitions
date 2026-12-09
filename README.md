# 沪上看展

上海展览、话剧、音乐剧与歌剧指南。[访问网站](https://shiyixiao05.github.io/shanghai-exhibitions/)

每天北京时间 06:23 由 GitHub Actions 触发更新。同步范围包括上海博物馆特别展览与东馆常设展、西岸美术馆展览，以及 Fotografiska 上海当前展览。戏剧栏目每天读取上海大剧院、上海文化广场、上海东方艺术中心和演际（上海文广演艺）的公开剧目。剧场与演出方重复发布的同一演期优先展示场馆逐场信息。其他场馆由编辑根据官方展讯补录。各来源的实际同步日期可在页脚查看。单个来源暂时无法访问时保留此前的数据。

网站无需前端构建。打开 `site/index.html` 即可浏览，或在仓库根目录运行 `python -m http.server --directory site`。收藏保存在访问者的浏览器中。

更新馆方数据可在 Actions 中手动运行 **Refresh exhibitions and publish**，也可以在本地运行以下命令。需要 Python 3.9 或更新版本。

```sh
python3 -m pip install requests lxml
python3 scripts/collect.py site/data/collection.js
```

编辑收录的数据位于 `site/data/editorial.js`。只公布截止日的条目保留首次确认在展日期供日历筛选。展期筛选不计算每周闭馆日。演出按核实的场次进入日历，只公布起止日期的剧目可在演出栏目查阅。本站配图为原创主题图形。

[场馆名录](https://shiyixiao05.github.io/shanghai-exhibitions/#venues)列出实际收录的所有场馆。按公众辨识度、机构影响力和节目覆盖面综合分档，并可按场馆类别查询。编辑分档与排序位于 `site/data/venues.js`，新出现的场馆自动列入待归档的“新收录场馆”组。
