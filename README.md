# 智慧农业 · 术语提取与管理（汇报网页）

- 大屏：打开首页。← → / 空格 / 翻页笔 翻页，鼠标拖动旋转，F 全屏，Q 显示/隐藏遥控二维码，Home / End 跳到首屏 / 末屏。
- 手机：扫大屏右下角二维码（或打开 `?remote=房间号`）。手机上逐屏显示讲稿原文（上下滑动阅读），上方是当前屏和下一屏的缩略图；第 14 屏会提示“现场演示 · 切换到审核平台”。
- 同步走公共 MQTT 中继（broker.emqx.io），只传“第几屏”。连不上时大屏仍可用键盘或翻页笔操作。
- 文案和数字都在 `js/data.js`；`notes` 是终版讲稿原文，一字不改。
- 手机缩略图在 `assets/thumbs/`，改了画面后用无界面浏览器打开 `?s=屏号(从0起)&thumb&still` 重新截图生成。
- 术语库截图：`assets/multiterm.jpg`。
- 字体：思源宋体（Noto Serif SC）、JetBrains Mono（均为 OFL 授权）；three.js、mqtt.js、qrcode-generator 为 MIT 授权。
