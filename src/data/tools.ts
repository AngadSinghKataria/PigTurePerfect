export type PigVariant =
  | 'artist'
  | 'studio'
  | 'resize'
  | 'crop'
  | 'perspective'
  | 'convert'
  | 'compress'
  | 'remove-bg'
  | 'add-watermark'
  | 'remove-watermark'
  | 'healing'
  | 'blur-faces'
  | 'color-raw'
  | 'brushes'
  | 'text-fonts'
  | 'slice-export'
  | 'video-gif';

export type ToolCategory = 'Flagship' | 'Transform & Export' | 'Cleanup & Privacy' | 'Color, Paint & Motion';

export interface ToolFaq {
  question: string;
  answer: string;
}

export interface ToolSpec {
  label: string;
  value: string;
}

export interface ToolMeta {
  slug: string; // '' for home, otherwise 'studio', 'resize', etc.
  name: string;
  shortName: string;
  category: ToolCategory;
  badge: string;
  accentColor: string;
  pigVariant: PigVariant;
  title: string;
  description: string;
  tagline: string;
  comicTip: string;
  quickAnswer: string;
  howToSteps: { name: string; text: string }[];
  specs: ToolSpec[];
  faqs: ToolFaq[];
  relatedSlugs: string[];
  samplePreset: 'barn-portrait' | 'pig-cutout' | 'watermarked-landscape' | 'tilted-document' | 'group-portrait' | 'sunset-raw' | 'pixel-pig';
}

export const TOOLS: ToolMeta[] = [
  {
    slug: 'studio',
    name: 'PigTure Studio — Non-Destructive Layer Editor',
    shortName: 'PigTure Studio',
    category: 'Flagship',
    badge: 'Flagship Studio',
    accentColor: '#FF5470',
    pigVariant: 'studio',
    title: 'PigTure Studio — Free Non-Destructive Online Layer Photo Editor (100% Local)',
    description:
      'Edit images non-destructively with layers, blend modes, masks, selection tools, marching ants, perspective warp, and layered PSD/TIFF/PDF export — 100% locally in your browser with zero uploads.',
    tagline: 'Layers, blend modes, vector & pixel masks, marching-ants selections, perspective warp, and layered PSD export right in your browser.',
    comicTip: 'Oink! Every image layer keeps its original full-resolution bitmap so scaling and adjustments never degrade quality!',
    quickAnswer:
      'PigTure Studio is a free, 100% client-side non-destructive layer image editor that runs completely in your browser. It supports image, adjustment, vector shape, text, and pattern layers, 16 standard blend modes, pixel and vector masks, marching-ants selection tools (marquee, lasso, pen/bezier, magic wand, subject-aware), 4-corner perspective warp, undo/redo history, and direct export to PNG, JPEG, WebP, layered PSD, TIFF, PDF, or .pigture.json projects — with zero server uploads.',
    howToSteps: [
      { name: 'Load or start a canvas', text: 'Drop one or more images onto the workspace or click Load Sample to create your base full-resolution image layer.' },
      { name: 'Build non-destructive layers', text: 'Add Image, Adjustment, Vector Shape, Text, or Pattern layers, adjust opacity and blend modes, and paint on Layer Masks without altering source pixels.' },
      { name: 'Select and transform precisely', text: 'Use Marquee, Lasso, Pen/Bezier, Magic Wand, or Subject-Aware selection tools with feathering and marching ants, or warp layers with 4-corner perspective.' },
      { name: 'Export in any format', text: 'Download flattened PNG/JPEG/WebP/TIFF/PDF, a multi-layer Adobe PSD file, or a reusable .pigture.json project file directly from your browser.' },
    ],
    specs: [
      { label: 'Processing', value: '100% Client-Side Canvas 2D + Pure TS (Zero Uploads)' },
      { label: 'Layer Types', value: 'Image, Adjustment, Vector Shape, Text, Pattern/Fill' },
      { label: 'Blend Modes', value: '16 Modes (Normal, Multiply, Screen, Overlay, Soft/Hard Light, Color Dodge/Burn, Darken, Lighten, Difference, Exclusion, Hue, Saturation, Color, Luminosity)' },
      { label: 'Selection & Masks', value: 'Rect, Ellipse, Freehand/Polygonal Lasso, Bezier Path, Magic Wand, Subject-Aware, Layer Masks, Vector Masks' },
      { label: 'Export Formats', value: 'PNG, JPEG, WebP, Layered PSD (ag-psd), TIFF, PDF, .pigture.json' },
    ],
    faqs: [
      {
        question: 'Does PigTure Studio upload my photos to a server?',
        answer: 'Never. Every pixel operation, mask, blend mode, and PSD/TIFF export executes strictly inside your browser memory using local JavaScript and HTML5 Canvas.',
      },
      {
        question: 'Can PigTure Studio export a real layered PSD file?',
        answer: 'Yes. Using the client-side ag-psd encoder, PigTure Studio writes each layer, its name, opacity, visibility, and blend mode into a standards-compliant .psd file.',
      },
      {
        question: 'How does non-destructive editing work in PigTure Studio?',
        answer: 'Each image layer preserves its original full-resolution bitmap. Transforms, masks, blend modes, and adjustment layers are composited live on render so you can tweak or revert at any time.',
      },
    ],
    relatedSlugs: ['color-camera-raw', 'remove-background', 'perspective-transform', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'resize',
    name: 'Resize, Upscale & Downscale',
    shortName: 'Resize & Upscale',
    category: 'Transform & Export',
    badge: 'Lanczos-3',
    accentColor: '#38BDF8',
    pigVariant: 'resize',
    title: 'Resize, Upscale & Downscale Images Online — Lanczos-3 & Bicubic (100% Local)',
    description:
      'Resize images accurately in px, %, cm, or inches using Lanczos-3, Bicubic, Bilinear, Progressive Downscale, Nearest-Neighbor pixel art, or Edge-Preserving Upscaling — 100% in your browser.',
    tagline: 'Precision px, %, cm, and inch sizing with real Lanczos-3, Bicubic, Progressive Downscale, and live before/after loupe.',
    comicTip: 'Oink! Pick Progressive Downscale for razor-sharp thumbnails, or Nearest-Neighbor to keep pixel art chunky!',
    quickAnswer:
      'Use PigTure Perfect Resize to scale images in pixels, percentages, centimeters, or inches directly in your browser. Choose from six mathematical resampling engines — Lanczos-3, Catmull-Rom Bicubic, Bilinear, Multi-Step Progressive Downscale, Nearest-Neighbor (for pixel art), and Edge-Preserving Sharpened Upscale — and inspect sharpness with a live zoomable before/after loupe.',
    howToSteps: [
      { name: 'Upload your image', text: 'Drag and drop any image file or load a sample pixel-art or portrait image.' },
      { name: 'Pick dimensions or presets', text: 'Enter exact px, %, cm, or in dimensions with optional aspect ratio lock, or click a social/print preset.' },
      { name: 'Select resampling algorithm', text: 'Choose Lanczos-3, Bicubic, Progressive Downscale, Nearest-Neighbor, or Edge-Preserving Sharpened Upscale.' },
      { name: 'Inspect with loupe and download', text: 'Hover the zoomable before/after loupe to verify edge crispness, then download as PNG, JPEG, or WebP.' },
    ],
    specs: [
      { label: 'Units Supported', value: 'Pixels (px), Percent (%), Centimeters (cm), Inches (in) @ custom DPI' },
      { label: 'Resampling Kernels', value: 'Lanczos-3, Catmull-Rom Bicubic, Bilinear, Progressive Multi-Step, Nearest-Neighbor, Edge-Preserving Upscale' },
      { label: 'Presets', value: 'Instagram Square/Story, YouTube 1080p/4K, LinkedIn Banner, 4x6 & 8x10 Print @ 300 DPI' },
      { label: 'Privacy', value: '100% Client-Side Computation — Zero Uploads' },
    ],
    faqs: [
      {
        question: 'Which resizing algorithm gives the sharpest results?',
        answer: 'Lanczos-3 and Progressive Multi-Step Downscale produce the crispest photographic downscales, Edge-Preserving Upscale adds adaptive unsharp masking for enlargements, and Nearest-Neighbor preserves sharp edges on pixel art.',
      },
      {
        question: 'How do centimeters and inches work for print resizing?',
        answer: 'Enter your target cm or inches along with a DPI value (default 300 DPI for print). PigTure Perfect converts physical dimensions to exact output pixels automatically.',
      },
    ],
    relatedSlugs: ['crop-rotate', 'compress', 'convert', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'crop-rotate',
    name: 'Crop, Rotate & Straighten',
    shortName: 'Crop & Straighten',
    category: 'Transform & Export',
    badge: 'Auto-Bounds',
    accentColor: '#57CC99',
    pigVariant: 'crop',
    title: 'Crop, Rotate & Straighten Photos Online — Auto Inner-Bounds (100% Local)',
    description:
      'Interactive photo cropper with aspect ratio presets, rule-of-thirds and golden-spiral guides, 90° rotate, flip H/V, and precision -45° to +45° straightening with automatic no-blank-triangle crop.',
    tagline: 'Precision aspect ratios, rule-of-thirds & golden spiral overlays, and horizon straightening with automatic inner-bounds cropping.',
    comicTip: 'Oink! Drag the Straighten slider and watch PigTure auto-crop the corners so you never get ugly empty triangles!',
    quickAnswer:
      'PigTure Perfect Crop, Rotate & Straighten lets you frame photos with interactive handles, lock standard aspect ratios (1:1, 4:3, 16:9, 9:16, 3:2, Golden Ratio, print sizes), align compositions with Rule of Thirds or Golden Spiral guides, rotate 90° or flip horizontally/vertically, and straighten horizons from -45° to +45° with automatic inner-bounds cropping so zero blank corner triangles appear.',
    howToSteps: [
      { name: 'Open an image', text: 'Drop a photo or click Load Sample to display the interactive crop box.' },
      { name: 'Choose aspect ratio & guide', text: 'Pick Free, 1:1, 16:9, 9:16, 4:3, 3:2, Golden Ratio, or Print sizes, and toggle Rule of Thirds, Golden Spiral, or Diagonal overlays.' },
      { name: 'Straighten, rotate, or flip', text: 'Rotate in 90° increments, flip H/V, or fine-tune the angle slider (-45° to +45°) with Auto Inner-Bounds enabled.' },
      { name: 'Export cropped image', text: 'Apply and download your crisp cropped PNG, JPEG, or WebP immediately.' },
    ],
    specs: [
      { label: 'Aspect Presets', value: 'Free, 1:1, 4:3, 16:9, 9:16, 3:2, Golden Ratio (1.618:1), 4x6 & 5x7 Print' },
      { label: 'Composition Guides', value: 'Rule of Thirds, Golden Spiral, Diagonal, Center Crosshair' },
      { label: 'Straightening Range', value: '-45° to +45° with exact largest inscribed rectangle auto-crop' },
      { label: 'Privacy', value: '100% Local Browser Processing' },
    ],
    faqs: [
      {
        question: 'How does automatic inner-bounds crop prevent blank corners when straightening?',
        answer: 'When you tilt an image by angle θ, PigTure Perfect solves the exact largest axis-aligned rectangle inscribed inside the rotated image bounds and clamps your crop inside it so zero empty triangles remain.',
      },
      {
        question: 'Can I crop to exact print or social media aspect ratios?',
        answer: 'Yes. Select 1:1 for square posts, 9:16 for vertical stories/reels, 16:9 for widescreen thumbnails, 1.618:1 for Golden Ratio, or 4:6 / 5:7 for print framing.',
      },
    ],
    relatedSlugs: ['perspective-transform', 'resize', 'studio', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'perspective-transform',
    name: 'Perspective Warp & Free Transform',
    shortName: 'Perspective Warp',
    category: 'Transform & Export',
    badge: 'Homography 3×3',
    accentColor: '#FFD23F',
    pigVariant: 'perspective',
    title: 'Perspective Warp, 4-Corner Deskew & Free Transform Online (100% Local)',
    description:
      'Flatten skewed documents or apply 3D perspective distortion using interactive 4-point corner pins, real 3×3 projective homography math, bicubic inverse sampling, skew, scale, and rotation.',
    tagline: 'Interactive 4-corner pinning powered by real projective homography math for crisp document deskewing and 3D warps.',
    comicTip: 'Oink! Switch to Document Deskew mode and drag the 4 pink pins onto a receipt or poster corners to flatten it flat!',
    quickAnswer:
      'PigTure Perfect Perspective Warp uses a real 3×3 projective homography solver with inverse bilinear/bicubic pixel sampling entirely in your browser. Use Document Deskew mode to pin four corners of a photographed poster, whiteboard, or receipt and flatten it straight, or switch to Free 3D Warp mode to tilt, skew, rotate, and scale images with a live alignment grid.',
    howToSteps: [
      { name: 'Load a photo or tilted document', text: 'Upload a photo of a tilted sign, receipt, or artwork, or load the built-in Tilted Document sample.' },
      { name: 'Pick Deskew or Free 3D Warp', text: 'Choose Document Deskew to unwrap pinned corners into a clean rectangle, or Free 3D Warp to bend an image into perspective.' },
      { name: 'Drag the 4 corner pins', text: 'Position the four draggable corner handles and optionally tweak Skew X/Y, Rotation, Scale, and Bicubic sampling.' },
      { name: 'Render & export', text: 'Preview live with the alignment grid and download your corrected PNG or JPEG locally.' },
    ],
    specs: [
      { label: 'Math Engine', value: '8-DOF Direct Linear Transform (DLT) 3×3 Homography Matrix' },
      { label: 'Pixel Sampling', value: 'Inverse Mapping with Bilinear or Catmull-Rom Bicubic Interpolation' },
      { label: 'Modes', value: 'Document Deskew/Flatten + Free 3D Perspective Distortion' },
      { label: 'Extra Controls', value: 'Skew X/Y, Rotation, Scale, Toggleable Alignment Grid' },
    ],
    faqs: [
      {
        question: 'What is the difference between Document Deskew and Free 3D Warp?',
        answer: 'Document Deskew maps the quadrilateral you outline on the source photo onto a clean rectangular output (ideal for whiteboards, posters, and receipts). Free 3D Warp projects the whole rectangular source into the quadrilateral shape you drag.',
      },
      {
        question: 'Why does inverse homography look sharper than forward warping?',
        answer: 'Inverse mapping iterates over every pixel in the destination canvas and samples the exact subpixel coordinate in the source using bilinear or bicubic interpolation, eliminating holes and moiré artifacts.',
      },
    ],
    relatedSlugs: ['crop-rotate', 'studio', 'resize', 'convert'],
    samplePreset: 'tilted-document',
  },
  {
    slug: 'convert',
    name: 'Image Format Converter (Single & Batch)',
    shortName: 'Format Converter',
    category: 'Transform & Export',
    badge: '10 Formats + ZIP',
    accentColor: '#A78BFA',
    pigVariant: 'convert',
    title: 'Free Image Format Converter — PNG, JPEG, WebP, BMP, ICO, GIF, TIFF, PDF, PSD, SVG (100% Local)',
    description:
      'Convert single or batch images between PNG, JPEG, WebP, BMP, ICO, GIF, TIFF, PDF, PSD, and SVG completely inside your browser with instant ZIP download and zero server uploads.',
    tagline: 'Convert between 10 pro formats — including real TIFF, PDF, PSD, ICO, BMP, and posterized SVG — in single or batch ZIP mode.',
    comicTip: 'Oink! Drop 20 files at once and export them all together as a tidy ZIP archive without a single byte leaving your computer!',
    quickAnswer:
      'PigTure Perfect Format Converter transforms images locally in your browser across 10 formats: PNG, JPEG, WebP, 32-bit BMP, multi-size ICO, GIF (gifenc), TIFF (UTIF), PDF (jsPDF), PSD (ag-psd), and SVG (embedded or posterized vector trace). Convert one image or drop an entire batch and download everything in a single ZIP archive.',
    howToSteps: [
      { name: 'Drop one or many images', text: 'Select or drag any number of PNG, JPEG, WebP, GIF, BMP, TIFF, or PSD images into the converter queue.' },
      { name: 'Pick your target format', text: 'Choose PNG, JPEG, WebP, BMP, ICO, GIF, TIFF, PDF, PSD, or SVG, and tune quality or SVG trace options.' },
      { name: 'Convert locally in parallel', text: 'Click Convert All to run pure client-side encoders with live progress and output file sizes.' },
      { name: 'Download single files or ZIP', text: 'Save individual converted files or grab the entire batch in one ZIP download.' },
    ],
    specs: [
      { label: 'Output Formats', value: 'PNG, JPEG, WebP, BMP, ICO, GIF, TIFF, PDF, PSD, SVG' },
      { label: 'Pro Encoders', value: 'ag-psd (PSD), UTIF (TIFF), jsPDF (PDF), gifenc (GIF), Native BMP/ICO, Posterized SVG' },
      { label: 'Batch Support', value: 'Multi-file queue with 1-click JSZip archive export' },
      { label: 'Privacy', value: '100% Client-Side — No File Limits or Server Uploads' },
    ],
    faqs: [
      {
        question: 'Can this tool convert images to real PSD, TIFF, and PDF files without a backend?',
        answer: 'Yes. PigTure Perfect runs ag-psd, UTIF, and jsPDF directly in JavaScript inside your browser to generate valid binary .psd, .tif, and .pdf files offline.',
      },
      {
        question: 'How does SVG conversion work?',
        answer: 'You can choose between a Posterized Vector Trace (quantizes colors into crisp editable SVG vector shapes) or an Embedded SVG Container for sharp scalable wrapping.',
      },
    ],
    relatedSlugs: ['compress', 'slice-export', 'resize', 'studio'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'compress',
    name: 'Image Compressor & Target KB Optimizer',
    shortName: 'Image Compressor',
    category: 'Transform & Export',
    badge: 'Target KB Search',
    accentColor: '#FF85B3',
    pigVariant: 'compress',
    title: 'Compress Images Online to Exact KB Size — PNG Quantizer, JPEG, WebP (100% Local)',
    description:
      'Shrink PNG, JPEG, and WebP images with a quality slider or exact target file size (KB) binary-search optimizer, real PNG palette quantization, EXIF stripping, split visual preview, and batch ZIP export.',
    tagline: 'Hit exact KB file limits with binary-search compression, real UPNG palette quantization, EXIF scrubbing, and batch ZIP.',
    comicTip: 'Oink! Need a photo under 200 KB for a form? Type 200 in Target KB and let our binary search find the sharpest fit!',
    quickAnswer:
      'PigTure Perfect Image Compressor shrinks JPEG, WebP, and PNG images directly in your browser. Use either manual quality control or the automatic Target KB binary-search optimizer, enable real PNG color-palette quantization (via UPNG), strip EXIF metadata automatically, compare visual quality with a live split-screen slider, and batch-compress multiple files to a ZIP archive.',
    howToSteps: [
      { name: 'Upload one or more images', text: 'Drop single or batch images to inspect their original dimensions and exact byte size.' },
      { name: 'Choose Quality or Target KB mode', text: 'Dial a quality percentage or enter a target file size in KB (such as 100 KB or 250 KB) for automatic binary-search optimization.' },
      { name: 'Pick format & PNG quantization', text: 'Export as WebP, JPEG, or quantized PNG (16–256 palette colors) with automatic EXIF metadata removal.' },
      { name: 'Inspect split preview & save', text: 'Drag the live Before/After split slider to verify quality, check exact % savings, and download individual files or a batch ZIP.' },
    ],
    specs: [
      { label: 'Target Size Mode', value: 'Automatic Binary-Search Quality / Palette Optimizer to hit exact KB budget' },
      { label: 'PNG Quantization', value: 'True Indexed Palette Quantization via UPNG (16 to 256 colors or lossless)' },
      { label: 'Metadata Privacy', value: 'Automatic EXIF, GPS & Camera Tag Stripping via Clean Canvas Re-encode' },
      { label: 'Batch Export', value: 'Multi-file compression with savings telemetry + 1-click ZIP download' },
    ],
    faqs: [
      {
        question: 'How does the Target File Size (KB) optimizer work?',
        answer: 'PigTure Perfect runs a fast client-side binary search across encoder quality levels (or PNG palette sizes) to find the highest visual quality that stays under your specified KB limit.',
      },
      {
        question: 'Does compressing remove EXIF location data from my photos?',
        answer: 'Yes. Re-encoding through the local canvas strips GPS coordinates, camera serial numbers, and embedded EXIF headers by default.',
      },
    ],
    relatedSlugs: ['convert', 'resize', 'blur-faces', 'slice-export'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'remove-background',
    name: 'Remove Background (AI + Precision Tools)',
    shortName: 'Remove Background',
    category: 'Cleanup & Privacy',
    badge: 'Local AI + Wand',
    accentColor: '#38BDF8',
    pigVariant: 'remove-bg',
    title: 'Free Local AI Background Remover — Studio Matting, Hair Detail & Defringe',
    description:
      'Remove image backgrounds 100% locally in your browser with studio-grade neural segmentation (RMBG-1.4 FP16), full-resolution Color Guided Filter hair matting, Foreground Color Decontamination, Before/After split inspection, and Restore/Erase brushes.',
    tagline: 'Studio-precision local AI cutouts with full-resolution hair matting, halo-free color decontamination, Before/After split view, and touch-up brushes.',
    comicTip: 'Oink! Run Studio Precision AI for backlit hair, fur, or products — then flip between Dark and Light backdrops to inspect crisp, halo-free edges!',
    quickAnswer:
      'PigTure Perfect Remove Background runs studio-grade neural segmentation (RMBG-1.4 FP16 or Fast ORMBG) 100% locally in your browser via WebGPU/WASM with browser-cached weights, paired with a full-resolution Color Guided Filter for fine hair/fur edges, multi-scale Foreground Color Decontamination to eliminate edge halos, Before/After split inspection, zoomable Restore/Erase touch-up brushes, Magic Wand/Chroma Key, and instant backdrop swaps.',
    howToSteps: [
      { name: 'Drop a photo or pick a sample', text: 'Load any portrait, pet, or product photo — or try a 1-click realistic sample scene.' },
      { name: 'Run Studio Precision AI', text: 'Local RMBG-1.4 FP16 neural segmentation downloads once into browser cache and isolates the subject with full-resolution Color Guided Filter matting.' },
      { name: 'Inspect & refine edges', text: 'Check Before/After split on Checkerboard, Dark, and Light backdrops, tune Color Decontamination or Edge Shift, and polish details with zoomable Restore/Erase brushes.' },
      { name: 'Replace backdrop & export', text: 'Export a crisp transparent PNG or composite onto solid colors, gradients, polka patterns, or a custom photo.' },
    ],
    specs: [
      { label: 'Neural AI Engine', value: 'Studio Precision RMBG-1.4 FP16 (1024×1024) + Fast ORMBG via local WebGPU/WASM (cached in browser)' },
      { label: 'Edge Matting', value: 'Full-Resolution O(N) Color Guided Filter (He et al.) for fine hair, fur, and crisp borders' },
      { label: 'Halo Removal', value: 'Multi-Scale Foreground Color Decontamination (Color Unmixing) + Octagonal Edge Shift & Feather' },
      { label: 'Inspect & Touch-Up', value: 'Interactive Before/After Split, Dark/Light/Checker/Photo Backdrops, Zoomable Restore/Erase Brushes, Magic Wand & Chroma Key' },
    ],
    faqs: [
      {
        question: 'Does the AI background remover send my image to the cloud?',
        answer: 'No. The ONNX neural model weights download once into your browser cache and run 100% locally via WebGPU or single-threaded WebAssembly. Your photos never leave your device.',
      },
      {
        question: 'How do I remove colored halos around hair or fur on dark backgrounds?',
        answer: 'Guided Edge Refine and Color Decontamination (85% default) automatically unmix background color bleed from semi-transparent hair and fur strands. Switch the preview backdrop between Dark and Light to verify zero fringe.',
      },
    ],
    relatedSlugs: ['studio', 'blur-faces', 'add-watermark', 'remove-watermark'],
    samplePreset: 'pig-cutout',
  },
  {
    slug: 'add-watermark',
    name: 'Add Watermark (Text, Logo & Tiled)',
    shortName: 'Add Watermark',
    category: 'Cleanup & Privacy',
    badge: 'Single & Batch',
    accentColor: '#FFD23F',
    pigVariant: 'add-watermark',
    title: 'Add Text or Logo Watermark to Photos Online — Single, Tiled & Batch ZIP (100% Local)',
    description:
      'Stamp custom text or logo watermarks onto images locally in your browser with 9-point anchor placement, drag positioning, diagonal/grid tiling, opacity, rotation, blend modes, shadows, and batch ZIP export.',
    tagline: 'Stamp crisp text or custom logo watermarks with 9-point anchoring, diagonal tiling, blend modes, and batch ZIP export.',
    comicTip: 'Oink! Switch to Diagonal Tiled mode with 25% opacity and Overlay blend to protect proofs while keeping photos clear!',
    quickAnswer:
      'PigTure Perfect Add Watermark stamps custom text or uploaded PNG/SVG logo watermarks onto single images or entire photo batches locally in your browser. Choose 9-point anchor alignment or drag placement, switch to full-canvas diagonal or grid tiling, customize opacity, rotation, scale, blend mode, font outline, and comic drop shadow, and export as individual files or a batch ZIP.',
    howToSteps: [
      { name: 'Add photos to watermark', text: 'Drop one image or multiple photos for batch watermarking, or load a sample scene.' },
      { name: 'Configure text or logo stamp', text: 'Enter watermark text with custom font, outline, and drop shadow, or upload your transparent PNG/SVG logo.' },
      { name: 'Pick placement or tiling', text: 'Snap to any of 9 anchors, drag freely on the canvas, or enable Diagonal / Grid Tiled Pattern with spacing & rotation.' },
      { name: 'Export single or batch ZIP', text: 'Adjust opacity and blend mode, then download your watermarked image or a ZIP of the whole batch.' },
    ],
    specs: [
      { label: 'Watermark Types', value: 'Custom Text (outline, drop-shadow, fonts) + Uploaded Image/Logo' },
      { label: 'Placement Modes', value: '9-Point Anchor Grid, Direct Canvas Drag, Diagonal Tile, Grid Tile' },
      { label: 'Compositing', value: 'Opacity, Rotation (-180° to +180°), Scale, Blend Modes (Normal, Overlay, Multiply, Screen, Soft Light)' },
      { label: 'Batch Support', value: 'Apply identical watermark settings across multiple images + 1-click ZIP' },
    ],
    faqs: [
      {
        question: 'Can I watermark 50 photos at once with my logo?',
        answer: 'Yes. Drop all your photos into the batch queue, configure your logo or text once on the live preview, and click Export Batch ZIP to process every image locally.',
      },
      {
        question: 'Are my confidential client proofs uploaded anywhere?',
        answer: 'Never. All compositing happens inside your browser tab with zero network transfers.',
      },
    ],
    relatedSlugs: ['remove-watermark', 'compress', 'convert', 'text-fonts'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'remove-watermark',
    name: 'Remove Watermark & Content-Aware Eraser',
    shortName: 'Remove Watermark',
    category: 'Cleanup & Privacy',
    badge: 'Telea Inpaint',
    accentColor: '#FF5470',
    pigVariant: 'remove-watermark',
    title: 'Remove Watermarks & Unwanted Objects Online — Local Content-Aware Inpainting',
    description:
      'Erase watermarks, timestamps, text stamps, and unwanted objects completely locally in your browser using Fast Marching Method (Telea) & patch-based content-aware inpainting, Clone Stamp, and split before/after preview.',
    tagline: 'Brush or box over watermarks, dates, and blemishes to fill them seamlessly with local Telea & patch-based inpainting.',
    comicTip: 'Oink! Paint just slightly wider than the watermark text, then click Magic Fill — or use Clone Stamp (Alt+Click) for detailed textures!',
    quickAnswer:
      'PigTure Perfect Remove Watermark runs real Fast Marching Method (Telea) and Patch-Based Exemplar content-aware inpainting completely inside your browser. Paint over watermarks, date stamps, or distractions with a brush or rectangle tool, reconstruct the area seamlessly from surrounding pixels, refine textured regions with the Clone Stamp tool, and verify results with a split Before/After slider.',
    howToSteps: [
      { name: 'Open your image', text: 'Upload an image you own that needs a date stamp, logo, or overlay removed, or click Load Sample.' },
      { name: 'Mask the watermark area', text: 'Use the Mask Brush or Box Select tool to highlight the watermark or unwanted object in pink.' },
      { name: 'Run Content-Aware Inpainting', text: 'Choose Telea Fast Marching (smooth skies/gradients) or Patch Exemplar (textured backgrounds) and click Inpaint.' },
      { name: 'Polish & compare', text: 'Touch up with Spot Healing or Clone Stamp (Alt+Click to pick source), slide Before/After, and export locally.' },
    ],
    specs: [
      { label: 'Inpainting Engines', value: 'Fast Marching Method (Telea) + Patch-Based Exemplar Texture Synthesis' },
      { label: 'Selection Modes', value: 'Adjustable Brush Mask + Rectangle Box Mask' },
      { label: 'Companion Tools', value: 'Spot Healing Brush + Clone Stamp (Alt+Click source, aligned/non-aligned)' },
      { label: 'History & Preview', value: 'Multi-step Undo/Redo + Interactive Before/After Split Slider' },
    ],
    faqs: [
      {
        question: 'When should I use Telea Fast Marching vs Patch-Based Inpainting?',
        answer: 'Telea Fast Marching excels on smooth gradients, skies, walls, and thin text or power lines. Patch-Based Exemplar works better when filling larger regions over repeating textures like grass, foliage, or fabric.',
      },
      {
        question: 'Does watermark removal require an internet connection or cloud GPU?',
        answer: 'No. Both inpainting solvers and the Clone Stamp / Spot Healing engines are written in pure TypeScript and run locally in your browser.',
      },
    ],
    relatedSlugs: ['healing-retouch', 'remove-background', 'studio', 'blur-faces'],
    samplePreset: 'watermarked-landscape',
  },
  {
    slug: 'healing-retouch',
    name: 'Healing Brush, Clone Stamp & Retouch',
    shortName: 'Healing & Retouch',
    category: 'Cleanup & Privacy',
    badge: 'Clone + Heal',
    accentColor: '#57CC99',
    pigVariant: 'healing',
    title: 'Online Spot Healing Brush, Clone Stamp & Photo Retouching Tool (100% Local)',
    description:
      'Retouch portraits and landscapes locally with a seamless Spot Healing Brush, aligned Clone Stamp tool with Alt+Click source crosshair, Content-Aware Fill, before/after slider, and undo/redo history.',
    tagline: 'Spot Healing with seamless color-matched blending, Alt+Click Clone Stamp with live crosshair, and Content-Aware Fill.',
    comicTip: 'Oink! Hold Alt (or tap Pick Source) to lock your Clone Stamp crosshair, then paint smoothly to duplicate clean texture!',
    quickAnswer:
      'PigTure Perfect Healing & Retouch brings desktop-grade retouching tools into a 100% local browser workspace: a 1-click Spot Healing Brush that automatically samples surrounding clean texture and matches lighting seamlessly, a full Clone Stamp tool with Alt+Click source crosshair (aligned or non-aligned, adjustable size/hardness/opacity), plus Content-Aware Telea/Patch Inpainting and Before/After comparison.',
    howToSteps: [
      { name: 'Load a photo to retouch', text: 'Upload a portrait, scanned photo, or landscape, or click Load Sample.' },
      { name: 'Spot-heal blemishes in one tap', text: 'Pick the Spot Healing Brush, size it slightly larger than a dust spot or blemish, and click or paint to blend seamlessly.' },
      { name: 'Clone structured details', text: 'Switch to Clone Stamp, Alt+Click (or click Set Source) on clean texture, and paint with live source crosshair tracking.' },
      { name: 'Compare & download', text: 'Check your edits with the Before/After split slider, undo/redo anytime, and download your retouched photo.' },
    ],
    specs: [
      { label: 'Spot Healing', value: 'Auto-sampled surrounding patch + feathered luminance/color-matched seamless blend' },
      { label: 'Clone Stamp', value: 'Alt/Option+Click or button source picker, Aligned & Non-Aligned modes, live crosshair' },
      { label: 'Brush Controls', value: 'Adjustable Diameter, Edge Hardness, Opacity, and Content-Aware Inpaint mode' },
      { label: 'History', value: 'Full Canvas Snapshot Undo/Redo Stack + Before/After Split View' },
    ],
    faqs: [
      {
        question: 'How is Spot Healing different from Clone Stamp?',
        answer: 'Spot Healing automatically searches nearby clean pixels and adapts their brightness and color to match the destination boundary — great for dust, blemishes, and spots. Clone Stamp copies exact pixels from a manual source point you pick with Alt+Click.',
      },
      {
        question: 'Can I use Clone Stamp on touchscreens or tablets without an Alt key?',
        answer: 'Yes. Tap the Pick Source button in the toolbar, tap the clean area of your image to place the crosshair, and then paint normally.',
      },
    ],
    relatedSlugs: ['remove-watermark', 'color-camera-raw', 'studio', 'blur-faces'],
    samplePreset: 'watermarked-landscape',
  },
  {
    slug: 'blur-faces',
    name: 'Blur Faces & Privacy Redactor',
    shortName: 'Blur Faces',
    category: 'Cleanup & Privacy',
    badge: 'Auto-Detect + Pig Sticker',
    accentColor: '#FF85B3',
    pigVariant: 'blur-faces',
    title: 'Blur Faces & Redact Photos Online — Local Face Detection & EXIF Scrubbing',
    description:
      'Automatically detect and blur, pixelate, censor, or cover faces with a cartoon pig snout sticker — 100% locally in your browser with selective face toggles, manual regions, and automatic EXIF removal.',
    tagline: 'Automatic client-side face detection + manual redaction with Gaussian Blur, Pixelate, Censor Bar, and Cartoon Pig Snout stickers.',
    comicTip: 'Oink! Click any detected face box to toggle it on/off, or pick Pig Snout mode to turn serious group photos into adorable piggies!',
    quickAnswer:
      'PigTure Perfect Blur Faces & Privacy Redactor detects faces locally in your browser (using MediaPipe BlazeFace with an instant offline fallback) and lets you redact them using Gaussian Blur, Pixelate/Mosaic, Solid Censor Bars, or playful Cartoon Pig Snout stickers. Toggle individual faces on or off, draw manual rectangle/ellipse redactions for license plates or badges, and export with EXIF metadata completely scrubbed.',
    howToSteps: [
      { name: 'Upload your photo locally', text: 'Select a group photo or street shot — your image never leaves your device.' },
      { name: 'Auto-detect faces or draw boxes', text: 'Click Auto-Detect Faces to locate faces automatically, or drag manual Rectangle/Ellipse regions over license plates, screens, or extra faces.' },
      { name: 'Pick your privacy style', text: 'Choose Gaussian Blur (with intensity slider), Pixelate/Mosaic, Solid Black/Pink Censor Bar, or Cartoon Pig Snout Sticker.' },
      { name: 'Toggle per face & export clean', text: 'Click any region to enable/disable or delete it, then download your privacy-scrubbed image with zero EXIF metadata.' },
    ],
    specs: [
      { label: 'Face Detection', value: 'Client-side MediaPipe FaceDetector (on-demand) + Instant Offline Heuristic + Manual Regions' },
      { label: 'Redaction Styles', value: 'Gaussian Blur, Pixelate/Mosaic, Black/Pink Censor Bar, Cartoon Pig Snout Sticker' },
      { label: 'Region Control', value: 'Per-face click-to-toggle, draggable manual Rectangle & Ellipse regions' },
      { label: 'Metadata Scrub', value: '100% EXIF, GPS, and device metadata stripped on export' },
    ],
    faqs: [
      {
        question: 'Is it safe to upload sensitive or children’s photos to Blur Faces?',
        answer: 'Yes, because nothing is uploaded at all. Both face detection and blurring run completely inside your browser tab, and exported images have all EXIF/GPS metadata removed.',
      },
      {
        question: 'What if automatic detection misses a side profile or license plate?',
        answer: 'Simply drag directly on the photo with the Rectangle or Ellipse tool to add manual privacy regions anywhere, or click existing boxes to toggle or remove them.',
      },
    ],
    relatedSlugs: ['remove-background', 'compress', 'add-watermark', 'remove-watermark'],
    samplePreset: 'group-portrait',
  },
  {
    slug: 'color-camera-raw',
    name: 'Color, Adjustments, 3D LUTs & Camera Raw',
    shortName: 'Color & 3D LUTs',
    category: 'Color, Paint & Motion',
    badge: '.cube 3D LUTs',
    accentColor: '#FF5470',
    pigVariant: 'color-raw',
    title: 'Online Camera Raw Color Grading, Tone Curves & .cube 3D LUT Editor (100% Local)',
    description:
      'Grade photos non-destructively in your browser with parametric RAW sliders, interactive RGB Tone Curves, Levels with live histogram, 8-channel HSL, Channel Mixer, and real .cube 3D LUT trilinear/tetrahedral interpolation.',
    tagline: 'Non-destructive RAW sliders, draggable RGB Tone Curves, live Histogram, 8-range HSL, Channel Mixer, and real .cube 3D LUTs.',
    comicTip: 'Oink! Drop any professional .cube 3D LUT file or try our 12+ built-in cinematic looks with a live split Before/After slider!',
    quickAnswer:
      'PigTure Perfect Color & Camera Raw is a non-destructive client-side color grading suite. Every edit recomputes cleanly from your original full-resolution pixels across Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Temperature, Tint, Vibrance, Saturation, Clarity, Sharpen, Denoise, Vignette, Film Grain, interactive RGB/per-channel spline Tone Curves, Levels with live RGB Histogram, 8-band HSL, Channel Mixer, and a genuine .cube 3D LUT parser with 12+ built-in presets.',
    howToSteps: [
      { name: 'Load your photo', text: 'Drop a photo or click Load Sample to inspect the live RGB Histogram.' },
      { name: 'Balance light & color', text: 'Adjust parametric RAW sliders (Exposure, Highlights, Shadows, Temp/Tint, Vibrance, Clarity, Denoise, Vignette, Grain).' },
      { name: 'Sculpt curves, HSL & channels', text: 'Drag points on the interactive RGB/Red/Green/Blue Tone Curve, fine-tune 8 HSL color ranges, or mix channels.' },
      { name: 'Apply .cube 3D LUTs & export', text: 'Pick from 12+ curated LUT presets or upload your own .cube file, dial LUT intensity, compare Before/After, and export.' },
    ],
    specs: [
      { label: 'Parametric RAW', value: 'Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Temp, Tint, Vibrance, Saturation, Clarity, Sharpen, Denoise, Vignette, Grain' },
      { label: 'Curves & Levels', value: 'Interactive Monotone Cubic Spline RGB/R/G/B Curves + Input/Output Levels + Live RGB Histogram' },
      { label: 'Targeted Color', value: '8-Range HSL (Red, Orange, Yellow, Green, Aqua, Blue, Purple, Magenta) + RGB Channel Mixer' },
      { label: '3D LUT Engine', value: 'Standard .cube Parser (17³–65³) with Trilinear/Tetrahedral Interpolation + 12+ Built-In Presets' },
    ],
    faqs: [
      {
        question: 'Does PigTure Perfect support industry-standard .cube 3D LUT files?',
        answer: 'Yes. Upload any standard .cube 3D LUT (such as 17×17×17 or 33×33×33 LUTs from DaVinci Resolve, Premiere, or Lightroom) and PigTure applies it locally using smooth trilinear/tetrahedral interpolation with an intensity slider.',
      },
      {
        question: 'Do repeated slider tweaks degrade image quality?',
        answer: 'No. The grading pipeline is fully parametric and recomputes from the untouched original image buffer whenever a control changes.',
      },
    ],
    relatedSlugs: ['studio', 'healing-retouch', 'compress', 'video-gif-workflow'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'brushes-vectors',
    name: 'Paint, Brushes, Vector Shapes & Live Patterns',
    shortName: 'Brushes & Patterns',
    category: 'Color, Paint & Motion',
    badge: 'Live 3×3 Tile',
    accentColor: '#A78BFA',
    pigVariant: 'brushes',
    title: 'Online Drawing Brushes, Symmetry, Vector Shapes & Seamless Pattern Maker (100% Local)',
    description:
      'Paint with custom brushes (ink, airbrush, watercolor, chalk, pixel, piggy stamp), radial kaleidoscope symmetry, editable vector shapes, and real-time 3×3 seamless pattern tiling — 100% in your browser.',
    tagline: 'Custom brushes, radial kaleidoscope symmetry, editable vector shapes (including pig snouts!), and live 3×3 seamless pattern wrapping.',
    comicTip: 'Oink! Turn on Live Seamless Pattern mode and draw right across the canvas edges — it wraps around automatically for instant wallpaper tiles!',
    quickAnswer:
      'PigTure Perfect Brushes, Vectors & Live Patterns combines a customizable brush engine (Size, Hardness, Opacity, Flow, Spacing, Scatter, Jitter, Horizontal/Vertical/Radial Kaleidoscope Symmetry, and 7 artistic presets including Comic Ink, Watercolor, Chalk, Pixel, and Piggy Stamp), editable Vector Shapes (including Speech Bubbles and Cartoon Pig Heads), and a real-time 3×3 Seamless Pattern Preview that wraps brush strokes cleanly across tile edges.',
    howToSteps: [
      { name: 'Choose canvas or load a photo', text: 'Start on a fresh transparent/cream canvas or paint right over an uploaded photo.' },
      { name: 'Customize your brush & symmetry', text: 'Select Round, Airbrush, Comic Ink, Watercolor, Chalk, Pixel, or Piggy Stamp, and optionally enable Horizontal, Vertical, or Radial Kaleidoscope symmetry.' },
      { name: 'Drop editable vector shapes', text: 'Add Rectangles, Circles, Stars, Arrows, Hearts, Comic Speech Bubbles, or Cartoon Pig Heads with custom fill, stroke, and dash styles.' },
      { name: 'Toggle Live 3×3 Pattern & export', text: 'Preview seamless tiling in real time and export either the seamless single tile or a full repeating wallpaper PNG.' },
    ],
    specs: [
      { label: 'Brush Presets', value: 'Round, Soft Airbrush, Comic Ink Pen, Watercolor, Chalk/Crayon, Pixel, Sparkle/Piggy Stamp' },
      { label: 'Brush Dynamics', value: 'Size, Hardness, Opacity, Flow, Spacing, Scatter, Color/Size Jitter' },
      { label: 'Symmetry Modes', value: 'Off, Horizontal Mirror, Vertical Mirror, Quad, 6/8/12-Fold Radial Kaleidoscope' },
      { label: 'Vector & Pattern', value: '10 Editable Vector Shapes + Real-Time 3×3 Seamless Wrap Preview + Tile/Wallpaper Export' },
    ],
    faqs: [
      {
        question: 'How does Live Seamless Pattern Preview work?',
        answer: 'When Seamless Mode is active, strokes drawn near any edge are mirrored automatically to the opposite edge and rendered live in a 3×3 tiled preview so you can verify zero seams before exporting your tile or wallpaper.',
      },
      {
        question: 'Can I edit vector shapes after placing them?',
        answer: 'Yes. Vector shapes stay editable so you can move, resize, rotate, recolor fill/stroke, change corner radius, or toggle dashed outlines before exporting.',
      },
    ],
    relatedSlugs: ['studio', 'text-fonts', 'slice-export', 'video-gif-workflow'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'text-fonts',
    name: 'Typography, Text Effects & Font Inspector',
    shortName: 'Text & Fonts',
    category: 'Color, Paint & Motion',
    badge: 'opentype.js Inspector',
    accentColor: '#FFD23F',
    pigVariant: 'text-fonts',
    title: 'Graphic Text Overlay Editor & Local TTF/OTF/WOFF Font Inspector (100% Client-Side)',
    description:
      'Add curved comic text, multi-layer outlines, gradient fills, and speech bubbles to images — plus inspect any local .ttf/.otf/.woff font with opentype.js to view metrics, tables, glyph maps, and export SVG vector outlines.',
    tagline: 'Curved comic typography, multi-layer outlines, speech bubbles, plus a full opentype.js Font Inspector & SVG glyph extractor.',
    comicTip: 'Oink! Switch to the Font Inspector tab and drop any .ttf or .otf file to inspect every glyph and convert words into crisp SVG vector outlines!',
    quickAnswer:
      'PigTure Perfect Typography & Font Inspector offers two complete tools in one browser workspace: a Comic Text Effects Editor (curved/arched text, multi-layer strokes, hard comic drop shadows, gradient fills, speech bubbles, custom font upload) and an opentype.js Font Inspector that parses local .ttf/.otf/.woff files to display metadata, ascender/descender/unitsPerEm metrics, OpenType tables, a searchable glyph map, text-to-SVG vector paths, and 1-click SVG/PNG glyph extraction.',
    howToSteps: [
      { name: 'Pick Text Overlay or Font Inspector', text: 'Create stylized text graphics over an image/transparent canvas, or switch to the Font Inspector tab.' },
      { name: 'Style comic typography', text: 'Choose curated display fonts or upload your own font file, then dial curve/arch, multi-outlines, gradient fills, drop shadow, tracking, and speech bubble frames.' },
      { name: 'Inspect font tables & glyphs', text: 'Drop any .ttf/.otf/.woff font in the Inspector tab to explore metadata, metrics, OpenType tables, and every glyph in the character map.' },
      { name: 'Export graphic or SVG paths', text: 'Download your finished PNG graphic, export any text string as pure SVG vector outlines, or save individual glyphs as SVG/PNG.' },
    ],
    specs: [
      { label: 'Text Effects', value: 'Curved/Arched Text, Multi-Layer Outlines, Comic Drop Shadow, Gradient Fill, Speech Bubbles, Tracking & Leading' },
      { label: 'Font Support', value: 'Curated Display/Cartoon Fonts + Upload Local .ttf, .otf, .woff, .woff2' },
      { label: 'Font Inspector', value: 'Powered by opentype.js — Metadata, Metrics, OpenType Tables, Interactive Glyph Map' },
      { label: 'Vector Extraction', value: 'Convert Any Text to Pure SVG Vector Outlines + Extract Individual Glyphs as SVG or PNG' },
    ],
    faqs: [
      {
        question: 'Can I convert text from my custom .ttf or .otf font into SVG vector paths?',
        answer: 'Yes. Upload your font file into the Font Inspector tab, type any text, and PigTure uses opentype.js to trace exact Bezier glyph outlines into a clean, standalone .svg file with zero font dependencies.',
      },
      {
        question: 'Do uploaded font files get sent to any server?',
        answer: 'Never. Font binaries are parsed locally in JavaScript using ArrayBuffers inside your browser.',
      },
    ],
    relatedSlugs: ['brushes-vectors', 'studio', 'add-watermark', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'slice-export',
    name: 'Asset Slicer & Multi-Format Export',
    shortName: 'Slicer & Export',
    category: 'Transform & Export',
    badge: 'Grid + Icon Pack',
    accentColor: '#57CC99',
    pigVariant: 'slice-export',
    title: 'Visual Image Slicer, Sprite Grid Cutter & Multi-Format PSD/TIFF/PDF/Favicon Exporter',
    description:
      'Slice images with auto-grids (3×3 Instagram, sprite sheets), draggable guides, custom named rectangles, and @1x/@2x/@3x ZIP export — plus export PSD, TIFF, PDF print sheets, and complete Favicon/App Icon packs.',
    tagline: 'Auto-grid & custom named visual slicing with @1x/@2x/@3x ZIP export, plus PSD, TIFF, PDF print sheets, and Favicon packs.',
    comicTip: 'Oink! Click 3×3 Grid for instant Instagram carousel splits, or hit Favicon Pack to generate every icon size in one ZIP!',
    quickAnswer:
      'PigTure Perfect Asset Slicer & Multi-Format Export lets you visually split any image using automatic grids (3×3 Instagram, sprite sheets, custom rows/cols), draggable guide lines, or custom named slice rectangles with per-slice format and @1x/@2x/@3x scaling, exporting everything in a 1-click ZIP. It also includes a dedicated Multi-Format Exporter for layered PSD, TIFF, high-DPI PDF print sheets, and complete Favicon / App Icon packs.',
    howToSteps: [
      { name: 'Load your artwork or UI sheet', text: 'Upload an illustration, panorama, UI mockup, or logo icon.' },
      { name: 'Configure slices or guides', text: 'Generate an auto-grid (e.g. 3×3 or 4×2), drag guide dividers precisely, or draw custom named slice rectangles.' },
      { name: 'Choose scales & formats', text: 'Set each slice format (PNG/JPEG/WebP) and toggle @1x, @2x, and @3x export variants.' },
      { name: 'Download ZIP or pro packs', text: 'Export all slices as a ZIP archive, or use the Pro Exporter for PSD, TIFF, PDF print sheets, or a full Favicon/App Icon Pack.' },
    ],
    specs: [
      { label: 'Slicing Modes', value: 'Auto-Grid (Rows × Cols), Draggable Guide Dividers, Custom Named Slice Rectangles' },
      { label: 'Multi-Scale Export', value: 'Per-slice PNG/JPEG/WebP + @1x, @2x, @3x Retinas in 1-Click ZIP' },
      { label: 'Pro Export Formats', value: 'PSD (ag-psd), TIFF (UTIF), PDF Print Sheet (jsPDF), PNG, JPEG, WebP' },
      { label: 'Icon Pack Generator', value: '16, 32, 48, 64, 128, 180 (Apple Touch), 192, 512 PNGs + multi-size favicon.ico + manifest snippet' },
    ],
    faqs: [
      {
        question: 'What sizes are included in the Favicon / App Icon Pack?',
        answer: 'The 1-click ZIP pack includes favicon.ico plus PNGs at 16×16, 32×32, 48×48, 64×64, 128×128, 180×180 (Apple Touch), 192×192, and 512×512 (PWA), along with a ready-to-paste HTML snippet.',
      },
      {
        question: 'Can I slice an image into a 3×3 Instagram grid without losing quality?',
        answer: 'Yes. Select the 3×3 Grid preset, keep PNG format at @1x full resolution, and download the numbered tiles in one ZIP file.',
      },
    ],
    relatedSlugs: ['convert', 'resize', 'video-gif-workflow', 'studio'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'video-gif-workflow',
    name: 'GIF, Sprite Sheet & Video-Friendly Workflow',
    shortName: 'GIF, Sprite & Video',
    category: 'Color, Paint & Motion',
    badge: 'GIF + WebM + Atlas',
    accentColor: '#38BDF8',
    pigVariant: 'video-gif',
    title: 'Image to Animated GIF, WebM Video & Sprite Sheet Maker/Splitter (100% Local)',
    description:
      'Turn images into animated GIFs (gifenc), WebM videos with Ken Burns zoom, transitions, and captions (MediaRecorder), sprite sheets + JSON atlases, or split sprite sheets & GIFs into PNG frames locally.',
    tagline: 'Build crisp animated GIFs, Ken Burns WebM videos with captions, sprite sheets + JSON atlases, or split frames back to PNGs.',
    comicTip: 'Oink! Add 3+ images, turn on Ken Burns Pan & Zoom, pick 9:16 vertical, and export a ready-to-post WebM video right in your browser!',
    quickAnswer:
      'PigTure Perfect GIF, Sprite Sheet & Video Workflow converts uploaded images completely locally into four motion/game formats: palette-quantized Animated GIFs (via gifenc), WebM Videos (via Canvas MediaRecorder with configurable FPS, 16:9/9:16/1:1 resolution, fade/slide transitions, Ken Burns pan & zoom, and text captions), Grid Sprite Sheets with downloadable JSON atlases, and a Sprite/GIF Frame Splitter that extracts individual PNG frames into a ZIP.',
    howToSteps: [
      { name: 'Add frames or load sample animation', text: 'Upload multiple images to sequence, or load our built-in 4-frame cartoon pig animation.' },
      { name: 'Choose GIF, WebM Video, Sprite Sheet, or Splitter', text: 'Switch between the four dedicated tabs for your exact workflow.' },
      { name: 'Customize timing & motion', text: 'Set FPS, aspect ratio (16:9, 9:16, 1:1), fade/slide transitions, Ken Burns pan/zoom, and text captions.' },
      { name: 'Export locally', text: 'Download your animated .gif, recorded .webm video, sprite sheet .png + .json atlas, or split PNG frames ZIP.' },
    ],
    specs: [
      { label: 'Animated GIF', value: 'gifenc high-quality palette quantization, custom FPS/delay, loop count, live preview' },
      { label: 'WebM Video', value: 'Canvas MediaRecorder API, 16:9 / 9:16 / 1:1 presets, Fade/Slide transitions, Ken Burns motion, Captions' },
      { label: 'Sprite Sheets', value: 'Auto-packed grid PNG + game-engine-ready JSON frame coordinate atlas' },
      { label: 'Frame Splitter', value: 'Split any Sprite Sheet (rows × cols) or animated GIF into individual PNG frames + ZIP' },
    ],
    faqs: [
      {
        question: 'Does creating a WebM video or GIF require FFmpeg on a server?',
        answer: 'No. Animated GIFs are encoded in pure JavaScript with gifenc, and WebM videos are rendered frame-by-frame on an HTML5 Canvas and captured locally via the browser’s native MediaRecorder API.',
      },
      {
        question: 'Can I extract individual PNG frames from a sprite sheet?',
        answer: 'Yes. Open the Frame Splitter tab, upload your sprite sheet (or multi-frame image), set columns and rows, preview every extracted frame, and download them all as a ZIP.',
      },
    ],
    relatedSlugs: ['slice-export', 'brushes-vectors', 'studio', 'convert'],
    samplePreset: 'barn-portrait',
  },
];

export const TOOL_MAP: Record<string, ToolMeta> = Object.fromEntries(
  TOOLS.map((t) => [t.slug, t])
);

export function getToolBySlug(slug: string): ToolMeta {
  const found = TOOL_MAP[slug];
  if (!found) throw new Error(`Unknown tool slug: ${slug}`);
  return found;
}
