# PigTure Perfect

A joyful, unorthodox, cartoon-themed **100% client-side image editing studio and 16-tool creative suite** built with Astro, React, Tailwind CSS, and pure browser APIs — designed for zero-backend privacy and static GitHub Pages deployment.

## Highlights

- **100% Local / Zero Uploads:** Every pixel operation, layer composite, inpaint solve, 3D LUT interpolation, font extraction, compression pass, and PSD/TIFF/PDF/GIF/WebM export runs strictly inside your web browser.
- **17 Static Prerendered Routes + SEO/AEO:** Each tool ships as its own fast static HTML page with unique `<title>`, meta description, canonical URL, Open Graph & Twitter preview (`og-image.png`), `WebApplication`, `HowTo`, `FAQPage`, and `BreadcrumbList` JSON-LD schemas, plus generated `sitemap.xml`, `robots.txt`, `llms.txt`, `.nojekyll`, and a custom `404.html`.
- **Flagship PigTure Studio (`/studio/`):** Non-destructive layer stack (Image, Adjustment, Vector Shape, Text, Pattern/Fill), 16 blend modes, pixel & vector masks, marching-ants selections (Marquee, Lasso, Poly, Bezier Pen, Magic Wand, Subject-Aware), 4-corner perspective warp, undo/redo history, and export to PNG, JPEG, WebP, **Layered PSD** (`ag-psd`), **TIFF** (`utif`), **PDF** (`jspdf`), or `.pigture.json`.
- **15 Dedicated Tools:** Resize/Upscale (Lanczos-3, Bicubic, Progressive, Nearest, Edge-Preserving), Crop/Rotate/Straighten (Auto inner-bounds), Perspective Warp (3×3 homography), Format Converter (10 formats + batch ZIP), Image Compressor (Target KB binary search + UPNG quantizer + EXIF strip), Remove Background (Local AI + Magic Wand + Chroma Key + Edge Refine), Add Watermark, Remove Watermark (Telea FMM & Patch Exemplar), Healing & Retouch (Spot Heal + Clone Stamp), Blur Faces & Privacy Redactor (with Cartoon Pig Sticker!), Color/Camera Raw & `.cube` 3D LUTs, Paint/Brushes/Vectors & Live 3×3 Seamless Patterns, Typography & `opentype.js` Font Inspector, Asset Slicer & Favicon/Icon Pack, and GIF/Sprite Sheet/WebM Video Workflow.

## Development & Testing

```bash
npm install
npm run dev          # Local dev server
npm run typecheck    # TypeScript check
npm test             # Vitest unit tests for core image engines
npm run build        # Static build to dist/ (defaults to BASE_PATH=/; GitHub Actions sets /PigTurePerfect/)
```

## Deploying to GitHub Pages

This repository includes `.github/workflows/deploy.yml` configured with `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages`.

1. Merge this branch into `main`.
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Every push to `main` automatically builds and publishes PigTure Perfect to `https://frolicking-piggy.github.io/PigTurePerfect/` (and automatically adapts if a custom domain is configured).
