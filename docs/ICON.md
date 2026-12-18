# 图标与视觉素材（Icon Composer）

## 设计源文件

`design/BookmarkAuditor.icon/` 是 **Icon Composer** 原生文档（可直接双击用 Icon Composer 打开、继续调图层/材质）：

```
BookmarkAuditor.icon/
├── icon.json          # 图层、填充、支持平台
└── Assets/
    └── mark.svg       # 书签 + 对勾 + 体检脉冲 图形层（1024×1024 画布）
```

`icon.json` 结构：

```json
{
  "fill":  { "automatic-gradient": "extended-srgb:0.10196,0.45098,0.90980,1.00000" },
  "groups": [ { "layers": [ { "image-name": "mark.svg", "name": "Mark" } ] } ],
  "supported-platforms": { "squares": [ "macOS" ] }
}
```

> 注意：`supported-platforms` 里的平台名必须是系统认识的枚举（`macOS` / `iOS` …），写错会得到
> `Invalid encoding of supported platforms - unknown platform values.`。

## 用系统工具验证 / 编译

Icon Composer 的文档由 Xcode 的 `actool` 编译，可用来验证文档合法性并导出：

```bash
actool --compile out/ \
  --output-format human-readable-text \
  --app-icon BookmarkAuditor \
  --output-partial-info-plist out/partial.plist \
  --platform macosx --minimum-deployment-target 26.0 \
  design/BookmarkAuditor.icon
# 产物：out/BookmarkAuditor.icns、out/Assets.car
```

从 `.icns` 取各尺寸：

```bash
iconutil -c iconset out/BookmarkAuditor.icns -o design/render/mac.icon.iconset
```

`design/render/` 下是编译产物的 16/32/128/256 PNG（macOS 圆形遮罩 + 系统材质版本）。

## Chrome 扩展图标（全出血版本）

Chrome 工具栏图标不适合带系统遮罩（16px 会偏小），因此扩展使用的 PNG 由同一套矢量母版
`design/svg/icon.svg`（含圆角底 + 高光 + 图层阴影）直接渲染：

```bash
npm run icons          # → extension/icons/icon{16,32,48,128}.png
```

- `design/svg/icon.svg`：全出血方形图标（蓝→深蓝渐变底 + 白色书签 + 绿色对勾 + 脉冲点）
- `design/svg/mark.svg`：只有图形层的版本，即 Icon Composer 文档中的层素材
- `design/svg/promo-tile.svg`：商店 440×280 促销图

## 视觉含义

| 元素 | 含义 |
|---|---|
| 蓝色渐变圆角底 | 与 Chrome 一致的浏览器语境 |
| 白色书签丝带 | 书签（核心对象） |
| 绿色对勾 | 「已核验」——只删确认失效的 |
| 右上角脉冲点 | 「体检」——探活检查 |

## 商店素材

| 文件 | 用途 |
|---|---|
| `design/promo/store-1280x800.png` | 商店截图（由 `design/promo/console-demo.html` 渲染，mock 数据） |
| `design/promo/promo-440x280.png` | 小型促销图 |
| `design/promo/console-demo.html` | 截图用静态演示页（`npm run demo` 生成） |
