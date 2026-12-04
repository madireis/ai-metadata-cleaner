# Metadata Cleaner

Free, private browser-based image metadata remover and AI provenance checker. Strip hidden EXIF (GPS coordinates, camera serial numbers, timestamps), XMP, IPTC, C2PA Content Credentials, and AI generator prompts (Stable Diffusion, ComfyUI) from JPG, PNG, WebP, and AVIF files with zero server uploads.

Live site: https://madireis.github.io/ai-metadata-cleaner/

## Features

- **100% client-side:** All scanning, stripping, redrawing, and verification run locally in your browser.
- **Two cleaning modes:** Redraw image (with optional subtle fingerprint alteration) or Preserve original pixels (byte-level removal).
- **Before & after verification:** Re-scans every output file to confirm hidden metadata is removed.
- **AI check tab:** Inspects embedded AI prompts, generator signatures, C2PA assertions, camera EXIF, and advisory pixel heuristics.
- **Auto-purge:** Downloaded files automatically clear from browser memory after 2 minutes.

## Development

```bash
npm install
npm run dev
npm test
npm run build
```
