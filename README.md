# Flipbook Viewer

Turn your scanned notebooks, sketchbooks, or journals into a real-feeling flipbook you can browse in your browser — and share as video.

## What you can do

- **Flip through your pages** like a real book, with 3D corner-drag and page curl.
- **Build a notebook** by uploading images or a PDF. Reorder, insert blank pages, or mark two-page spreads.
- **Design the cover** — pick colors, upload a front/back cover image, adjust the title font, or let it auto-generate one from the notebook name.
- **Tune the feel** — set paper stiffness (floppy to stiff), flip speed, reading direction (LTR/RTL), and whether covers open to blank endpapers like a hardback.
- **Record a video** — export an MP4 of the book flipping cover-to-cover in 16:9, 9:16 (Reels/Shorts), 3:4 (Rednote), or 1:1, with an optional watermark.
- **Export a PDF** — raw pages or a two-up "book" layout.
- **View a single page up close** — tap any page to open a pinch-zoom detail view.

## Getting started

```bash
npm install
npm run dev           # open http://localhost:3456
```

Or run it in Docker:

```bash
docker compose up --build
```

Everything you upload and every setting you change is stored under `./data/`, so your notebooks survive restarts.

## How to use it

1. **Create a notebook.** Click *+ New Notebook* on the home page and pick a page ratio (A4, A5, square, custom…).
2. **Add pages.** Drag-and-drop images or a PDF onto the notebook page. PDFs get split automatically; very large ones import in the background while you keep working.
3. **Open it.** Click the notebook on the home page to enter the flipbook viewer. Drag a corner, swipe, use the arrow buttons, or press ← / →.
4. **Customize.** The ⚙ icon on a notebook's detail page opens the editor — cover, colors, title, paper, RTL, video background, watermark.
5. **Share.** From the notebook page, choose *Export → Video* for an MP4, or *Export → PDF* for a printable version.

Global preferences (flip speed, realistic page-flip on/off, flip origin) live behind the ⚙ on the home page and apply across every notebook.

## Requirements

- Node.js 20+
- `pdftoppm` (part of poppler-utils) for PDF import
- `ffmpeg` for video export

The Docker image already bundles both.

## More

See [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) for a fuller walkthrough and tips.

## Roadmap

- Mosaic / pixelate regions on a page before exporting video.
- Selective-page video export.
- Tags per notebook & per page for organizing.

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — free to use, modify, and self-host for any **noncommercial** purpose. Commercial use requires a separate license.
