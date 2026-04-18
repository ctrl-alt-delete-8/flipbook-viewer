# Flipbook Viewer — User Guide

## Getting Started

### Running the App

```bash
npm install
npm run dev     # http://localhost:3456
```

Or with Docker:
```bash
docker compose up --build   # http://localhost:3456
```

## Creating a Notebook

1. Click **"+ New Notebook"** on the home page
2. Enter a name
3. Select a page ratio (A4, Letter, Square, or Custom with width:height)
4. Click **Create**

## Uploading Pages

1. Open a notebook
2. Click the **"+ Upload pages or PDF"** zone at the end of the page grid
3. Select images (JPEG, PNG, WebP) or PDF files
4. PDFs are automatically split into individual pages

### Large PDF Import
- Light PDFs: processed immediately
- Heavy PDFs (>20 pages, or >30MB, or >3MB/page): processed in the background with a progress bar
  - The upload returns instantly — pages appear gradually as they're processed
  - DPI adjusts automatically based on file size (300 for small, 150 for >100MB)
  - 3 batches of 10 pages run in parallel for ~3x speedup
  - If a batch fails, remaining batches continue

## Managing Pages

### Reorder
- **Desktop**: Drag and drop thumbnails
- **Mobile**: Use the ◀/▶ arrow buttons on each thumbnail

### Spread Mode
- Hover (or tap on mobile) a thumbnail → click **"2x"** to mark it as a two-page spread
- The image will span both left and right pages in the viewer
- Click **"1x"** to revert

### Delete
- Hover (or tap) a thumbnail → click the **×** button

## Viewing a Notebook

Click any page thumbnail to open the 3D viewer.

### Navigation
- **Swipe/drag** left or right to flip pages
- **Arrow keys** (← →) for keyboard navigation
- **Nav arrows** on screen edges (visible on hover/always on mobile)
- **Tap** a page to open it fullscreen with pinch-to-zoom

### Page Indicator
- Shows current page numbers (e.g., "3–4 / 25")
- Shows "Front Cover" / "Back Cover" on cover pages
- Shows "–" for blank filler pages

### Closing
- Click the **×** button or press **Escape**
- Returns to the notebook detail with the current page highlighted

## Notebook Settings

Click the **✏️** button to open settings:

### Basic
- **Name**: Notebook title
- **Page Ratio**: Controls the aspect ratio of all pages in the viewer

### Colors
- **Inner/Padding Color**: Background color when images don't fill the page
- **Cover Background Color**: Color for front/back covers

### Covers
- Upload **front** and **back** cover images
- **Cover Image Fit**: "Crop to fill" or "Pad (show full image)"
- **Show title on front cover**: Toggle title rendering
- **Title Color**: Text color for the title
- **Title Backdrop**: Background behind the title (color + opacity slider)

### Book Options
- **Blank inside covers**: Adds blank pages (in cover color) inside front and back covers, like a real book
- **Paper Type**: Soft / Medium / Stiff — controls how much pages curl during flip
- **Right-to-left (RTL)**: Reverses reading direction for Arabic, Hebrew, Japanese manga, etc. Front cover moves to left, pages flip left-to-right, arrow keys reversed

## Export Options

Click the **⬇️** button for export options:

| Option | Description |
|--------|-------------|
| **📦 Raw Images (ZIP)** | Original uploaded images + covers (if uploaded) |
| **📄 Raw Pages (PDF)** | Covers (if uploaded) + each source image as a PDF page at native size |
| **📖 Book Format (PDF)** | Full book layout with covers, padding, spreads split, filler pages |

### Book Format PDF
Mirrors exactly what you see in the viewer:
- Front cover with title (if enabled)
- Inside cover blanks (if enabled)
- Content pages padded to the notebook's page ratio
- Spread images split into two separate pages
- Filler pages for proper pairing
- Back cover

## Cover Rendering

The front cover is rendered identically across:
- Library gallery thumbnails
- 3D viewer
- Book-format PDF export

All three use the same server-side renderer. Changing cover settings updates all contexts.

### Title Sizing
- Title uses a fixed font size (5% of cover width) — consistent across all notebooks
- Only shrinks if a single word is too wide to fit within 70% of cover width
- Long titles wrap to multiple lines at 70% cover width
- The center of the title block is at 25% from the top of the cover
