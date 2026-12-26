# Flow Chart

A free, zero-login, offline-first flowchart editor with drag-and-drop standard shapes, smart orthogonal connectors, live two-way **Mermaid** sync, and crisp **SVG / PNG / `.mmd` / JSON** export.

Built for phones, tablets, and desktops with no object count limit and no account or cloud uploads.

- **Status**: `v001 · Beta` (local build ready; awaiting GitHub Pages deployment)
- **Live site (planned)**: `https://peterkuo.github.io/flow-chart/`
- **Directory**: `https://peterkuo.github.io/webApps/`

## Features

- **Standard Flowchart Shapes**: Start / End (stadium), Process, Decision (diamond), Data I/O (parallelogram), Database (cylinder), Subroutine, and Connector (circle).
- **Smart Auto-Routing Connectors**: Drag from any anchor port (or use Connect mode on mobile) to connect nodes with rounded orthogonal elbow, smooth Bezier, or straight arrows — including self-loops and back-edge detours.
- **Bidirectional Mermaid Sync**: Edit the visual canvas or edit `flowchart TD` / `LR` Mermaid syntax directly — both update live while preserving manually dragged positions.
- **Multi-Diagram Workspace & Templates**: Starts immediately with a realistic Order Fulfillment workflow, plus Bug Triage and Blank Canvas templates, full Undo / Redo (50 steps), grid snap, pan & zoom, and auto-layout.
- **Export & Local Backup**: One-click standalone **SVG** (optional transparent background), **2× PNG**, **Mermaid `.mmd`**, **Share Mermaid text**, and full **JSON backup / restore**.
- **100% Local & Private**: Zero backend, zero ads, zero external CDNs. Diagrams stay in your browser `localStorage`.

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/flow-chart/`. The request uses a fixed title and a random cache buster, excluding URL parameters, fragments, diagrams, and actions. Local previews, offline launches, and downloaded HTML files skip counting.

## Updates and offline use

Browser tabs check for a new release when opened online. An installed Home Screen app keeps a separate copy and updates only when you choose **? → Check for updates and install**. Both modes work offline using their last complete copy.

Press `Ctrl+S` / `⌘S` or open **? → Download offline HTML** to save a standalone single-file copy that never updates itself automatically.

- **iPhone / iPad**: Open in Safari → Share → Add to Home Screen → Add.
- **Android**: Open in Chrome → ⋮ menu → Install or Add to Home screen.

## Languages

Beta includes full **English** and **Traditional Chinese (`zh-TW`)** UI, with 18-language help/update/install shell strings and automatic browser-primary-language detection (falling back to English when unsupported).

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

Open [the preview](http://127.0.0.1:4173/).

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md) · [Rights](docs/RIGHTS.md)
