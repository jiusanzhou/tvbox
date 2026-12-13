# QuickJS runtime jar

`js.jar` is the unmodified `jar/custom_spider.jar` from FongMi/CatVodSpider at commit
`3516d2815708ad03fc2dd2ad1b86d9cbaf924200` (2026-10-04).

This pinned build supplies `com.github.catvod.js.Function` and its DOM parser for QuickJS
spiders. It uses the `com.whl.quickjs.wrapper` API required by FongMi/TV 4.0.1 / AeroMi.
Newer upstream builds switched to `com.fongmi.quickjs` and are not drop-in compatible.

- Upstream: https://github.com/FongMi/CatVodSpider/tree/3516d2815708ad03fc2dd2ad1b86d9cbaf924200
- Original artifact: https://github.com/FongMi/CatVodSpider/blob/3516d2815708ad03fc2dd2ad1b86d9cbaf924200/jar/custom_spider.jar
- Size: 188592 bytes
- MD5: `dbc93cb9a14cff520dc4f26e6eddb68c`
- SHA-256: `3d530a7d545fffb38df667606b10b2314b9dc71cb3bd2aef0f39dc6c4121f346`

The generated `tvbox.json` advertises this file through the top-level `spider` field with
its MD5. Do not replace it with an unversioned upstream download: verify QuickJS package
compatibility and update both hashes when intentionally upgrading.
