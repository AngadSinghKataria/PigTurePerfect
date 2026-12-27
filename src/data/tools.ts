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
  | 'video-gif'
  | 'svg-optimizer'
  | 'srcset-blurhash'
  | 'id-exam-photo'
  | 'marketplace-checker'
  | 'seamless-tile'
  | 'dataset-prep'
  | 'metadata-scrubber'
  | 'document-scanner';

export type ToolCategory =
  | 'Flagship'
  | 'Resize, Crop & Convert'
  | 'Cut Out, Erase & Privacy'
  | 'Filters, Draw, Text & GIFs';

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
  samplePreset:
    | 'barn-portrait'
    | 'pig-cutout'
    | 'watermarked-landscape'
    | 'tilted-document'
    | 'group-portrait'
    | 'sunset-raw'
    | 'pixel-pig';
}

export const TOOLS: ToolMeta[] = [
  {
    slug: 'studio',
    name: 'PigTure Studio — Edit in Layers (Never Ruin Your Original Pic!)',
    shortName: 'PigTure Studio',
    category: 'Flagship',
    badge: 'Edit in Layers',
    accentColor: '#FF5470',
    pigVariant: 'studio',
    title: 'PigTure Studio — Free Online Photo Editor with Layers (No Sign-Up, 100% Private)',
    description:
      'Edit photos in layers for free right in your browser! Stack pics, text, stickers, shapes, masks, and color effects without ruining your original photo — and save as PNG, JPG, WebP, PDF, TIFF, or layered PSD with zero uploads.',
    tagline:
      'Stack photos, text, shapes, cutouts, and cool color effects on separate layers without ever ruining your original pic — then save as PNG, JPG, or layered PSD.',
    comicTip:
      'Oink! Think of layers like clear plastic sheets stacked together — move, hide, or tweak anything without ever messing up your original photo!',
    quickAnswer:
      'PigTure Studio is a free, Photoshop-style photo editor that runs 100% privately inside your web browser — no account, no downloads, and zero server uploads. Create custom canvases up to 4K Ultra HD (3840×2160) or 300 DPI print presets, stack photos, paint layers, color glow-ups, vector shapes, warped text, and pattern fills on separate layers with hardware-accelerated WebGL2 rendering, save and reopen compact lossless .pig project files locally right on your device (Cmd/Ctrl+S & Cmd/Ctrl+O) with automatic crash recovery, import and export editable multi-layer Photoshop .psd files, and optimize exports to hit an exact Target File Size (KB/MB) with live preview before downloading as PNG, JPG, WebP, PDF, TIFF, PSD, or .pig.',
    howToSteps: [
      {
        name: 'Pick your canvas size or drop in a file',
        text: 'Start right away with the built-in sample, click New Canvas for Social, Print 300 DPI, 1080p, or 4K UHD (3840×2160), or drag-and-drop any photo, layered .psd Photoshop file, or saved .pig project onto the canvas.',
      },
      {
        name: 'Stack text, shapes, masks & glow-ups',
        text: 'Add Text, Shapes, Color Glow-Ups, or Pattern Fills, switch between cozy Simple mode and full Pro mode, or paint on a Hide/Reveal mask without touching your original photo.',
      },
      {
        name: 'Cut out, warp, save locally, or compare live',
        text: 'Press Cmd/Ctrl+K anytime to find tools fast, press Cmd/Ctrl+S to save your editable .pig project right to your device anytime, and drag the live Before/After curtain or A/B/C Look Snapshots.',
      },
      {
        name: 'Export with live size preview or layered PSD',
        text: 'Click Export… to preview exact KB/MB file size live, toggle Fit Under File Size (like 200 KB or 1 MB) for PNG/JPG/WebP, or download a real editable multi-layer Photoshop .psd, TIFF, PDF, or compact .pig project.',
      },
    ],
    specs: [
      { label: 'Privacy & Engine', value: '100% private on your device (WebGL2 GPU + Canvas2D fallback, sparse 256×256 tiled layers, zero uploads)' },
      { label: 'Canvas Sizes', value: 'Custom sizes up to 4K UHD (3840×2160+), Social (1:1, 4:5, 9:16), Print (300 DPI A4/Letter/4×6), Match Photo, plus Crop & Straighten' },
      { label: 'Layer Types', value: 'Photos (full-resolution + mipmap proxies), Paint Layers, Nested Folders (Pass Through & Normal), Clipping Masks, Color Glow-Ups, Shapes, Text, Patterns & Fills' },
      {
        label: 'Blend Modes & Live Effects (fx)',
        value:
          'All 27 Photoshop blend modes (WebGL2 GPU + Canvas2D parity), true Fill vs Opacity separation, Blend If split-feather sliders, and 9 live non-destructive Layer Styles (Drop/Inner Shadow, Outer/Inner Glow, Outside/Center/Inside Stroke, Bevel & Emboss, Color/Gradient/Pattern Overlays) with one-click presets',
      },
      {
        label: 'Pro UX & History',
        value:
          'Simple & Pro workspace modes, Cmd/Ctrl+K Command Palette, 10%–3200% cursor zoom + 800% pixel grid, Split Before/After curtain, A/B/C Look Snapshots, Visual History Scrubber & IndexedDB crash recovery',
      },
      {
        label: 'Cutout & Mask Tools',
        value:
          'Box, Oval, Freehand Lasso, Shape Cutout, Magnet Lasso (edge snapping), Quick Select Brush, Curve Pen, Magic Wand (AA + All Layers), Color Range, Refine Hair & Edges (Guided Filter + Halo Cleanup), Modify Cutout (Expand/Contract/Border/Smooth/Feather/Transform), Saved Channels & AI Magic Cutout',
      },
      {
        label: 'Beyond-Photoshop Superpowers',
        value:
          '1-Click Dominant Color Palette Extractor (Copy Hex & CSS Variables), Live Non-Destructive Color Replacement, Viewport Colorblindness Simulator (Protanopia/Deuteranopia/Tritanopia/Achromatopsia), Live Text WCAG AA/AAA Contrast Checker with 1-Click Auto-Fix, Macro Recipe Recorder (.pigrecipe.json + Batch Photo ZIP Replay), and Multi-Ratio Social & Print Safe-Zones + 1-Click Multi-Crop Export Pack ZIP',
      },
      {
        label: 'Local Projects, PSD & Export',
        value:
          'Compact lossless .pig local project Save/Open (Cmd/Ctrl+S, Cmd/Ctrl+O + File System Access API & legacy .pigture.json), Editable Layered PSD Import & Export (folders, masks, clipping, text, 27 blend modes), Multi-Crop Social/Print ZIP Pack, .pigrecipe.json macros, and Pro Export Dialog with Live Target File Size (KB/MB) Optimizer for PNG, JPG, WebP, TIFF & PDF',
      },
    ],
    faqs: [
      {
        question: 'Is PigTure Studio really free and private with no sign-up?',
        answer:
          'Yes! There is no account, no paywall, and no watermark. Every edit runs right inside your browser tab on your own device, so your photos are never uploaded to any server.',
      },
      {
        question: 'Can I save my layered project locally and keep editing it later?',
        answer:
          'Yes! Click Save .pig (or press Cmd/Ctrl+S) to save a compact, 100% lossless .pig project file directly to your device — keeping all layers, folders, paint strokes, masks, styles, adjustments, custom fonts, warps, and guides intact. Reopen it anytime via Open (Cmd/Ctrl+O) or by dropping it onto the canvas!',
      },
      {
        question: 'Can I open and save real Photoshop (PSD) files with layers intact?',
        answer:
          'Yes! You can both open existing .psd files as editable PigTure Studio layers AND export multi-layer .psd files (powered locally by ag-psd) preserving nested folders, layer masks, clipping masks, editable text layers, opacity, visibility, and all 27 blend modes.',
      },
    ],
    relatedSlugs: ['color-camera-raw', 'remove-background', 'perspective-transform', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'resize',
    name: 'Resize & Enlarge Photos',
    shortName: 'Resize Photos',
    category: 'Resize, Crop & Convert',
    badge: 'Super Sharp',
    accentColor: '#38BDF8',
    pigVariant: 'resize',
    title: 'Free Online Image Resizer — Resize, Enlarge & Shrink Photos (100% Private)',
    description:
      'Resize any picture to exact pixels, percent, cm, or inches for Instagram, YouTube, Discord, or printing. Keep photos super sharp or keep pixel art chunky — 100% private on your device with zero uploads.',
    tagline:
      'Make photos bigger or smaller for Instagram, YouTube, Discord, or printing — with super sharp photo resizing and a chunky pixel-art mode.',
    comicTip:
      'Oink! Pick "Sharp Thumbnail" when shrinking big photos, or "Chunky Pixel Art" to blow up retro game sprites with zero blur!',
    quickAnswer:
      'PigTure Perfect Resize lets you make any photo bigger or smaller in pixels (px), percent (%), centimeters (cm), or inches (in) right in your browser with zero uploads. Pick one-click sizes for Instagram, YouTube, 4K, or 300 DPI prints, choose from 6 quality modes (Super Sharp Lanczos-3, Smooth Photo Bicubic, Sharp Thumbnail Progressive Downscale, Crisp Enlarge, Fast Smooth, or Chunky Pixel Art), and zoom in with the live magnifying glass before saving as PNG, JPG, or WebP.',
    howToSteps: [
      { name: 'Drop a pic or load a sample', text: 'Drag any photo into the box, or try the built-in Portrait or 64×64 Pixel Art Pig sample.' },
      {
        name: 'Pick a size or preset',
        text: 'Click a quick preset (like Instagram Square, Story, YouTube Thumbnail, or 4×6 Print) or type your own width & height in px, %, cm, or inches.',
      },
      {
        name: 'Choose how sharp you want it',
        text: 'Keep Super Sharp (Lanczos-3) for everyday photos, pick Sharp Thumbnail for shrinking, Crisp Enlarge for making pics bigger, or Chunky Pixel Art for retro sprites.',
      },
      {
        name: 'Zoom in to check & save',
        text: 'Hover your mouse over the picture to inspect fine details side-by-side, then download as PNG, JPG, or WebP.',
      },
    ],
    specs: [
      { label: 'Units Supported', value: 'Pixels (px), Percent (%), Centimeters (cm), Inches (in) with custom Print DPI' },
      {
        label: 'Resize Quality Modes',
        value:
          'Super Sharp (Lanczos-3), Smooth Photo (Catmull-Rom Bicubic), Sharp Thumbnail (Progressive Multi-Step), Crisp Enlarge (Edge-Preserving Sharpen), Fast Smooth (Bilinear), Chunky Pixel Art (Nearest-Neighbor)',
      },
      { label: 'Quick Presets', value: 'Instagram Square & Story, YouTube Thumbnail, Full HD 1080p, 4K, 4×6 Print @ 300 DPI, 256px Icon' },
      { label: 'Privacy', value: '100% private on your device — your pics never leave your browser' },
    ],
    faqs: [
      {
        question: 'Which resize mode makes my photo look sharpest?',
        answer:
          'Use "Super Sharp (Lanczos-3)" or "Sharp Thumbnail" when shrinking photos so text and faces stay crisp. Use "Crisp Enlarge" when making a small photo bigger, and "Chunky Pixel Art" for Minecraft, Roblox, or retro pixel graphics.',
      },
      {
        question: 'How do I resize a picture in inches or centimeters for printing?',
        answer:
          'Click the IN or CM button, type the print size you want (like 4×6 inches), and keep Print Quality at 300 DPI. PigTure calculates the exact pixel size for sharp printing automatically.',
      },
    ],
    relatedSlugs: ['crop-rotate', 'compress', 'convert', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'crop-rotate',
    name: 'Crop, Rotate & Straighten Photos',
    shortName: 'Crop & Straighten',
    category: 'Resize, Crop & Convert',
    badge: 'No Blank Corners',
    accentColor: '#57CC99',
    pigVariant: 'crop',
    title: 'Free Online Photo Cropper & Straightener — Fix Crooked Horizons (100% Private)',
    description:
      'Crop photos to Instagram square, TikTok/Story 9:16, YouTube 16:9, or print shapes. Rotate, flip, and straighten crooked pictures automatically with zero empty corner gaps — 100% private in your browser.',
    tagline:
      'Trim your pic to any shape (square, story, widescreen, print), flip it, or straighten crooked horizons with zero blank corners.',
    comicTip:
      'Oink! Slide the Straighten bar to fix a tilted beach or selfie — I’ll auto-trim the edges so no ugly empty corners appear!',
    quickAnswer:
      'PigTure Perfect Crop & Straighten lets you trim, rotate, flip, and level any photo right in your browser with zero uploads. Drag the pink corner handles freely or lock popular shapes (1:1 Instagram Square, 9:16 TikTok/Reels, 16:9 YouTube, 4:3, 3:2, Golden Ratio, or 4×6 / 5×7 print), turn on framing grid lines, and straighten tilted horizons from -45° to +45° with automatic corner trimming so zero blank triangles show up.',
    howToSteps: [
      { name: 'Drop in your photo', text: 'Pick any image from your device or tap Load Sample to try the crop box right away.' },
      {
        name: 'Pick a shape (or crop freely)',
        text: 'Choose Free Crop, 1:1 Square, 9:16 Vertical Story, 16:9 Widescreen, or Print sizes, and drag the pink handles to frame the best part.',
      },
      {
        name: 'Flip, turn, or straighten',
        text: 'Tap Rotate 90° or Flip, or drag the Straighten slider to level a crooked horizon while Auto-Trim keeps every corner filled.',
      },
      { name: 'Save your cropped pic', text: 'Hit Download Crop to save your clean, full-quality PNG right to your device.' },
    ],
    specs: [
      { label: 'Shape Presets', value: 'Free, 1:1 Square, 4:3, 16:9 Widescreen, 9:16 Vertical Story, 3:2, Golden Ratio (1.618:1), 4×6 & 5×7 Print' },
      { label: 'Framing Grids', value: 'Rule of Thirds, Golden Spiral, Diagonals, or Off' },
      { label: 'Horizon Leveler', value: '-45° to +45° tilt with automatic largest inner-bounds crop (zero blank corner triangles)' },
      { label: 'Privacy', value: '100% private in your browser — zero server uploads' },
    ],
    faqs: [
      {
        question: 'How do I straighten a tilted photo without getting blank white corners?',
        answer:
          'Leave "Auto-Trim Blank Corners" checked! As you drag the Straighten slider, PigTure automatically zooms and trims to the biggest clean rectangle inside the tilted photo so zero empty corner triangles remain.',
      },
      {
        question: 'Which crop shape should I pick for Instagram, TikTok, or YouTube?',
        answer:
          'Pick 1:1 for classic Instagram square posts, 9:16 for TikTok, Reels, and Stories, 16:9 for YouTube thumbnails and desktop wallpapers, or 4×6 / 5×7 for framed prints.',
      },
    ],
    relatedSlugs: ['perspective-transform', 'resize', 'studio', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'perspective-transform',
    name: 'Fix Tilted Photos & 3D Angles',
    shortName: 'Fix Tilted Photos',
    category: 'Resize, Crop & Convert',
    badge: 'Flatten & 3D Tilt',
    accentColor: '#FFD23F',
    pigVariant: 'perspective',
    title: 'Fix Tilted Photos, Flatten Receipts & 3D Perspective Warp Free Online',
    description:
      'Straighten sideways photos of whiteboards, homework, posters, and receipts like a scanner — or bend any picture into a cool 3D angle by dragging 4 corners. 100% private on your device.',
    tagline:
      'Drag 4 corner pins to flatten crooked whiteboard notes, homework, posters, or receipts — or bend any pic into a fun 3D angle.',
    comicTip:
      'Oink! Took an angled pic of class notes, a poster, or a receipt? Drag the 4 yellow pins onto its corners to flatten it flat like a scanner!',
    quickAnswer:
      'PigTure Perfect Fix Tilted Photos lets you flatten crooked photos of documents, homework, whiteboards, posters, and receipts — or tilt any image into a 3D perspective — right in your browser with zero uploads. Drag the 4 yellow corner pins onto the edges of your tilted object in Flatten Document mode to straighten it cleanly, or switch to 3D Tilt mode to bend pictures into custom angles with optional slant, spin, and zoom sliders.',
    howToSteps: [
      {
        name: 'Drop a tilted photo (or load the sample)',
        text: 'Upload a sideways photo of a page, poster, whiteboard, or receipt, or click Load Tilted Receipt Sample.',
      },
      {
        name: 'Pick Flatten Document or 3D Tilt',
        text: 'Use Flatten Document to turn a crooked page into a straight scan, or pick 3D Tilt to angle your photo for mockups and edits.',
      },
      {
        name: 'Drag the 4 yellow corner pins',
        text: 'Place TL, TR, BR, and BL onto the four corners of your subject, and tweak Slant, Spin, or Zoom if you like.',
      },
      { name: 'Save your fixed pic', text: 'Check the live result on the right and click Save Full-Size PNG.' },
    ],
    specs: [
      { label: 'Two Modes', value: 'Flatten Crooked Document/Photo + Free 3D Tilt & Warp' },
      { label: 'Under the Hood', value: 'Real 3×3 projective homography math (8-DOF DLT) with inverse pixel mapping' },
      { label: 'Smoothness', value: 'Smooth (Bicubic) or Fast (Bilinear) pixel sampling' },
      { label: 'Extra Tweaks', value: 'Slant Left/Right, Slant Up/Down, Spin (Rotation), Zoom (Scale), and Grid Overlay' },
    ],
    faqs: [
      {
        question: 'How do I flatten a crooked photo of a receipt, homework page, or whiteboard?',
        answer:
          'Stay on "Flatten Document" mode, drag the 4 yellow pins (TL, TR, BR, BL) right onto the 4 corners of the paper or whiteboard, and watch the live preview snap into a clean, straight rectangle.',
      },
      {
        question: 'What is the difference between Flatten Document and 3D Tilt?',
        answer:
          'Flatten Document straightens something that was photographed at an angle so it looks flat and head-on. 3D Tilt does the opposite — it takes a flat photo and bends it into whatever 3D shape you drag the corners into.',
      },
    ],
    relatedSlugs: ['document-scanner', 'crop-rotate', 'studio', 'resize'],
    samplePreset: 'tilted-document',
  },
  {
    slug: 'convert',
    name: 'Convert Image Formats (PNG, JPG, WebP, PDF & More)',
    shortName: 'Convert Formats',
    category: 'Resize, Crop & Convert',
    badge: '10 Formats + ZIP',
    accentColor: '#A78BFA',
    pigVariant: 'convert',
    title: 'Free Online Image Converter — PNG to JPG, WebP, GIF, PDF, PSD, TIFF, SVG & ICO',
    description:
      'Convert one photo or a whole folder between PNG, JPG, WebP, GIF, PDF, PSD, TIFF, BMP, ICO, and SVG right in your browser. Download everything in one ZIP — free, fast, and 100% private.',
    tagline:
      'Switch between PNG, JPG, WebP, GIF, PDF, Photoshop PSD, TIFF, SVG, BMP, and ICO — for 1 pic or a whole folder at once with 1-click ZIP download.',
    comicTip:
      'Oink! Drop 20 pics at once, pick your new file type (like JPG, PNG, WebP, or PDF), and grab them all in one tidy ZIP!',
    quickAnswer:
      'PigTure Perfect Format Converter turns one image or a whole batch into 10 formats completely inside your browser with zero uploads: PNG, JPG (JPEG), WebP, GIF, PDF, Photoshop PSD, print TIFF, 32-bit BMP, website ICO, and SVG (traced shapes or wrapped image). Drop as many files as you want, pick your target format, convert them locally in seconds, and save each file or one neat ZIP folder.',
    howToSteps: [
      {
        name: 'Drop one pic or a whole batch',
        text: 'Pick any PNG, JPG, WebP, GIF, BMP, TIFF, or PSD files from your phone or computer.',
      },
      {
        name: 'Pick your new format',
        text: 'Tap PNG, JPG, WebP, GIF, PDF, PSD, TIFF, BMP, ICO, or SVG — and adjust quality or SVG color count if you want.',
      },
      { name: 'Click Convert', text: 'PigTure converts every file right on your device and shows the exact new file size.' },
      { name: 'Save one by one or as a ZIP', text: 'Download individual files or click Download All as ZIP to grab the whole batch.' },
    ],
    specs: [
      { label: '10 Output Formats', value: 'PNG, JPG (JPEG), WebP, BMP, ICO, GIF, TIFF, PDF, PSD, SVG' },
      {
        label: 'Under the Hood',
        value: 'Runs real local encoders in browser: ag-psd (PSD), UTIF (TIFF), jsPDF (PDF), gifenc (GIF), Native BMP/ICO, Color-Traced SVG',
      },
      { label: 'Batch Mode', value: 'Convert multiple pics at once + 1-click JSZip download' },
      { label: 'Privacy', value: '100% private on your device — no file caps, no server uploads' },
    ],
    faqs: [
      {
        question: 'How do I convert PNG to JPG or WebP to PNG for free without uploading?',
        answer:
          'Drop your PNG or WebP files into the converter, click JPG or PNG, hit Convert, and save! Everything runs right in your browser tab, so nothing is ever sent to a server.',
      },
      {
        question: 'Can this really save real PDF, Photoshop PSD, and SVG files offline?',
        answer:
          'Yes! PigTure runs real local file writers right inside your browser to create valid .pdf, .psd, .tif, .ico, and .svg files — even if your Wi-Fi turns off.',
      },
    ],
    relatedSlugs: ['compress', 'slice-export', 'resize', 'studio'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'compress',
    name: 'Shrink File Size (Pick Your Exact Size)',
    shortName: 'Shrink File Size',
    category: 'Resize, Crop & Convert',
    badge: 'Pick Exact Size',
    accentColor: '#FF85B3',
    pigVariant: 'compress',
    title: 'Free Image Compressor — Shrink Photo File Size to Exact KB (Discord, Email & Forms)',
    description:
      'Make PNG, JPG, and WebP pictures smaller without looking fuzzy. Use the quality slider or type an exact size limit (like 100 KB or 200 KB) for Discord, email, or upload forms — 100% private on your device.',
    tagline:
      'Shrink big photos for Discord, email, or strict upload limits — pick a quality slider or type an exact KB limit, and strip hidden photo info.',
    comicTip:
      'Oink! Need a pic under 200 KB for an upload form or Discord? Tap "Pick Exact Size", type 200, and I’ll find the sharpest fit automatically!',
    quickAnswer:
      'PigTure Perfect Shrink File Size compresses JPG, WebP, and PNG images right in your browser with zero uploads. Slide the quality bar yourself or switch to Pick Exact Size (Target KB) to hit strict limits like 50 KB, 100 KB, or 200 KB for Discord, email, job portals, or school forms. It also removes hidden photo details (like GPS location and camera info), shows a live Before/After slider, and supports batch ZIP downloads.',
    howToSteps: [
      { name: 'Drop one or more photos', text: 'Add any big PNG, JPG, or WebP picture to see its starting file size right away.' },
      {
        name: 'Choose Quality Slider or Pick Exact Size',
        text: 'Drag the quality slider, or click Pick Exact Size and type a limit like 100 KB or 200 KB so PigTure auto-finds the sharpest version that fits.',
      },
      {
        name: 'Pick WebP, JPG, or Smart PNG',
        text: 'WebP and JPG give the tiniest photo sizes, while Smart PNG shrinks graphics & screenshots cleanly — and hidden GPS/camera info is wiped automatically.',
      },
      {
        name: 'Compare Before/After & save',
        text: 'Slide the middle handle to verify it still looks awesome, check how much space you saved, and download your pic (or a batch ZIP).',
      },
    ],
    specs: [
      { label: 'Exact Size Finder', value: 'Automatic Target-KB binary search picks the highest quality that stays under your KB budget' },
      { label: 'Smart PNG Shrinking', value: 'True indexed color palette compression (UPNG, 16–256 colors) for tiny crisp PNGs' },
      { label: 'Hidden Info Cleanup', value: 'Removes EXIF metadata (GPS location, phone/camera model, timestamps) on export' },
      { label: 'Batch Support', value: 'Shrink multiple photos at once with exact % savings + 1-click ZIP download' },
    ],
    faqs: [
      {
        question: 'How do I make a picture smaller for Discord, email, or an upload form?',
        answer:
          'Drop your image in, pick WebP or JPG, tap "Pick Exact Size (KB)", and type your max limit (like 100 KB or 200 KB). PigTure automatically tests quality levels in milliseconds to give you the sharpest pic that fits under the limit.',
      },
      {
        question: 'Does shrinking my photo remove hidden location and camera info?',
        answer:
          'Yes! Keeping "Remove hidden photo info" checked automatically strips EXIF tags like GPS location, phone model, and camera serial numbers before saving.',
      },
    ],
    relatedSlugs: ['convert', 'resize', 'blur-faces', 'slice-export'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'remove-background',
    name: 'Remove Background from Photos',
    shortName: 'Remove Background',
    category: 'Cut Out, Erase & Privacy',
    badge: '1-Click AI Hair Cutout',
    accentColor: '#38BDF8',
    pigVariant: 'remove-bg',
    title: 'Free Background Remover — Cut Out Hair, Pets & Products Online Without Uploading (100% Private)',
    description:
      'Remove backgrounds from portraits, fluffy pets, memes, and product photos free in your browser! Studio-grade on-device AI keeps fine hair & fur crisp, removes color halos, includes Before/After split view, and swaps in fun new backdrops with zero uploads.',
    tagline:
      'Cut out people, fluffy pets, stickers, or products in 1 click with crisp hair & fur detail — then check Before/After or drop in a fun new background.',
    comicTip:
      'Oink! Try Studio AI on tricky hair, pet fur, or products — then flip between Dark and Light backdrops to check your crisp, halo-free edges!',
    quickAnswer:
      'PigTure Perfect Remove Background runs studio-grade AI cutout models (RMBG-1.4 FP16 and Fast ORMBG, cached locally in your browser) 100% privately on your own device with zero server uploads. It automatically keeps tricky hair and pet fur crisp with full-resolution Guided Edge Refine, removes leftover background color halos (Color Decontamination), lets you inspect results with a Before/After split slider on Checkerboard, Dark, or Light backdrops, touch up with Bring Back/Erase brushes or Magic Wand, and save a clear PNG sticker or swap in a new backdrop.',
    howToSteps: [
      { name: 'Drop a photo or try a realistic sample', text: 'Pick any portrait, pet, or product photo — or tap one of our 1-click sample scenes (Portrait + Hair, Fluffy Pet, Studio Product, or Cartoon Pig).' },
      {
        name: 'Cut out the background automatically',
        text: 'Our on-device AI downloads once into browser cache and cuts out your subject automatically — keeping fine hair, fur, and sharp edges intact.',
      },
      {
        name: 'Inspect edges & touch up',
        text: 'Slide Before/After Split, test your cutout on Dark or Light backgrounds, tune Clean Fuzzy Color Edges or Soft Edges, and polish spots with Bring Back & Erase brushes.',
      },
      {
        name: 'Keep it clear or swap the backdrop',
        text: 'Save a transparent PNG sticker, or drop your cutout onto a solid color, color blend, or your own custom background photo.',
      },
    ],
    specs: [
      { label: 'On-Device AI Engine', value: 'Studio Precision RMBG-1.4 FP16 (1024×1024) + Fast ORMBG via local WebGPU/WASM (cached in browser after first run)' },
      { label: 'Fine Hair & Fur Polish', value: 'Full-Resolution O(N) Color Guided Filter (He et al.) locks onto fine hair strands, pet fur, and crisp borders' },
      { label: 'Halo Cleanup', value: 'Multi-Scale Foreground Color Decontamination (Clean Fuzzy Color Edges) + Shrink/Grow Edge Shift & Feather' },
      { label: 'Inspect & Touch-Up', value: 'Before/After Split View, Dark/Light/Checker/Color/Gradient/Photo Backdrops, Zoomable Bring Back & Erase Brushes, Magic Wand & Remove Color' },
    ],
    faqs: [
      {
        question: 'How do I remove a background from a photo free without uploading it?',
        answer:
          'Drop your picture into PigTure Perfect and let the on-device AI cut it out automatically! The AI weights download once into your browser cache and run 100% locally via WebGPU or WebAssembly — your photo never leaves your device.',
      },
      {
        question: 'How do I fix leftover color halos around hair or pet fur?',
        answer:
          'Keep "Fine Hair & Fur Polish (Guided Refine)" checked and leave "Clean Fuzzy Color Edges (Decontamination)" turned up (85% default). Switch the preview between Dark and Light backdrops to verify clean, halo-free edges.',
      },
    ],
    relatedSlugs: ['studio', 'blur-faces', 'add-watermark', 'remove-watermark'],
    samplePreset: 'pig-cutout',
  },
  {
    slug: 'add-watermark',
    name: 'Add Watermark (Text or Logo)',
    shortName: 'Add Watermark',
    category: 'Cut Out, Erase & Privacy',
    badge: '1 Pic or Batch',
    accentColor: '#FFD23F',
    pigVariant: 'add-watermark',
    title: 'Add Text or Logo Watermark to Photos Free Online — Single, Tiled & Batch ZIP',
    description:
      'Protect your art, memes, and photos with custom text or logo watermarks right in your browser. Drag it anywhere, repeat it across the whole image, or watermark a whole folder at once — 100% private.',
    tagline:
      'Stamp your name, @handle, or logo onto one photo or a whole batch — drag it anywhere or repeat it diagonally across the picture.',
    comicTip:
      'Oink! Try "Repeat Diagonal" at 25% see-through with Overlay style to protect your art or previews while keeping photos crystal clear!',
    quickAnswer:
      'PigTure Perfect Add Watermark stamps your custom text, @handle, or PNG/SVG logo onto one picture or a whole batch right in your browser with zero uploads. Drag your watermark anywhere on the photo, snap it to any of 9 spots (corners, edges, center), or repeat it in a diagonal or grid pattern, customize size, angle, see-through strength, outline, and shadow, and download single PNGs or a batch ZIP.',
    howToSteps: [
      { name: 'Drop one photo or a whole folder', text: 'Pick one pic or multiple photos to watermark them all with the exact same style.' },
      {
        name: 'Type your text or upload a logo',
        text: 'Add your name or @handle with custom colors, outlines, and drop shadow — or switch to Logo Image to upload a transparent PNG/SVG.',
      },
      {
        name: 'Place it once or repeat across the photo',
        text: 'Drag directly on the picture, tap a corner button, or switch on Repeat Diagonally / Repeat Grid.',
      },
      { name: 'Save your watermarked pics', text: 'Dial See-Through (Opacity) and Angle, then download your PNG or a 1-click Batch ZIP.' },
    ],
    specs: [
      { label: 'Stamp Types', value: 'Custom Text (fonts, color fill, outline, shadow) + Transparent PNG/SVG Logo' },
      { label: 'Placement', value: 'Drag anywhere, 9-spot snap grid, Diagonal Repeat pattern, or Grid Repeat pattern' },
      { label: 'Style Controls', value: 'See-Through (Opacity), Tilt Angle (-180° to +180°), Size, and 5 Blend Styles' },
      { label: 'Batch Export', value: 'Apply the same watermark to many photos at once + 1-click ZIP download' },
    ],
    faqs: [
      {
        question: 'Can I add my @handle or logo to 50 photos at once?',
        answer:
          'Yes! Drop all your photos in at once (or click Add More Photos), style your watermark on the live preview, and click Save All as ZIP to watermark the whole batch locally.',
      },
      {
        question: 'Do my artwork or private client proofs get uploaded anywhere?',
        answer:
          'Never! Your images stay 100% inside your browser tab on your own device with zero uploads.',
      },
    ],
    relatedSlugs: ['remove-watermark', 'compress', 'convert', 'text-fonts'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'remove-watermark',
    name: 'Magic Eraser & Smart Fill',
    shortName: 'Magic Eraser',
    category: 'Cut Out, Erase & Privacy',
    badge: 'Erase & Smart Fill',
    accentColor: '#FF5470',
    pigVariant: 'remove-watermark',
    title: 'Free Magic Eraser Online — Remove Watermarks, Text, Dates & Photobombers',
    description:
      'Erase logos, date stamps, unwanted text, or photobombers like magic! Brush or draw a box over anything you want gone and fill the background cleanly — 100% private in your browser.',
    tagline:
      'Erase logos, date stamps, text, or photobombers like magic — just brush or draw a box over it and watch the background fill right back in.',
    comicTip:
      'Oink! Paint just a tiny bit wider than the text or object you want gone, then hit "Magic Fill" — poof, it vanishes!',
    quickAnswer:
      'PigTure Perfect Magic Eraser removes unwanted text, date stamps, logos, wires, and photobombers completely inside your browser with zero uploads. Paint over the spot with Erase Brush or draw a quick Box Select, click Magic Fill to rebuild the background seamlessly (using Smooth Fill / Telea or Texture Match / Patch Exemplar), touch up details with Spot Fixer or Clone Stamp, and slide Before/After to check your result.',
    howToSteps: [
      { name: 'Drop your pic (or load the sample)', text: 'Upload a photo with a date stamp, logo, or photobomber you want to clean up.' },
      { name: 'Highlight what you want gone', text: 'Paint over it in pink with Erase Brush, or drag a quick rectangle using Box Select.' },
      {
        name: 'Click Magic Fill',
        text: 'Pick Smooth Fill for skies, walls, and text, or Texture Match for grass and patterns, then click Magic Fill.',
      },
      {
        name: 'Touch up, compare & save',
        text: 'Use Spot Fixer or Clone Stamp for extra polish, toggle the Before/After slider, and download your clean PNG.',
      },
    ],
    specs: [
      { label: 'Smart Fill Engines', value: 'Smooth Fill (Telea Fast Marching Inpainting) + Texture Match (Patch Exemplar Synthesis)' },
      { label: 'Highlight Tools', value: 'Adjustable Erase Brush + Rectangle Box Select' },
      { label: 'Extra Touch-Up', value: '1-Click Spot Fixer (Spot Healing) + Clone Stamp (copy clean texture)' },
      { label: 'Undo & Compare', value: '20-step Undo/Redo + Live Before/After Split Slider — 100% local in browser' },
    ],
    faqs: [
      {
        question: 'When should I pick Smooth Fill vs. Texture Match?',
        answer:
          'Pick "Smooth Fill (Telea)" for skies, walls, skin, date stamps, and thin text or wires. Pick "Texture Match (Patch)" when erasing bigger objects over repeating textures like grass, sand, or fabric.',
      },
      {
        question: 'Does Magic Eraser need an internet connection or send my photo to the cloud?',
        answer:
          'No! Everything runs locally right inside your browser on your device — zero uploads, zero wait queues, and it even works offline.',
      },
    ],
    relatedSlugs: ['healing-retouch', 'remove-background', 'studio', 'blur-faces'],
    samplePreset: 'watermarked-landscape',
  },
  {
    slug: 'healing-retouch',
    name: 'Fix Blemishes, Dust & Clone Stamp',
    shortName: 'Fix Blemishes & Clone',
    category: 'Cut Out, Erase & Privacy',
    badge: 'Tap to Fix',
    accentColor: '#57CC99',
    pigVariant: 'healing',
    title: 'Free Online Photo Retouching — Spot Fixer, Blemish Remover & Clone Stamp',
    description:
      'Tap away dust, scratches, pimples, and small spots in one click, or copy clean areas onto messy spots with Clone Stamp — 100% private right in your browser with Before/After compare.',
    tagline:
      'Tap away dust, scratches, and blemishes in one click with Spot Fixer, or copy clean texture anywhere with Clone Stamp.',
    comicTip:
      'Oink! Tap any spot with "Spot Fixer" to blend it away automatically, or click "Pick Clean Spot" with Clone Stamp to copy clean texture!',
    quickAnswer:
      'PigTure Perfect Fix Blemishes & Clone gives you easy, private photo touch-up tools right in your browser with zero uploads. Tap blemishes, dust specks, or scratches with the 1-click Spot Fixer (Spot Healing) to blend them seamlessly with surrounding colors, use Clone Stamp to copy clean texture from one spot to another, or brush and Magic Fill larger distractions — with Undo/Redo and a live Before/After slider.',
    howToSteps: [
      { name: 'Drop a photo to touch up', text: 'Load a selfie, old scanned photo, or travel shot — or test it on the built-in sample.' },
      {
        name: 'Tap away spots with Spot Fixer',
        text: 'Make the brush slightly bigger than a blemish, dust speck, or scratch, and tap or brush right over it to blend it away.',
      },
      {
        name: 'Copy clean areas with Clone Stamp',
        text: 'Switch to Clone Stamp, click "Pick Clean Spot" (or hold Alt and click) on a clean area, then paint over the messy spot.',
      },
      { name: 'Compare Before/After & save', text: 'Toggle the Split view to admire the difference and download your cleaned PNG.' },
    ],
    specs: [
      { label: 'Spot Fixer', value: 'Auto-samples nearby clean texture and matches brightness/color seamlessly (Spot Healing)' },
      { label: 'Clone Stamp', value: 'Tap button or Alt+Click source target, Follow Cursor (Aligned) or Repeat Spot modes, live crosshair' },
      { label: 'Brush Tweaks', value: 'Brush Size, Soft/Hard Edge (Hardness), Strength (Opacity), plus Magic Eraser Fill mode' },
      { label: 'Privacy & Undo', value: '20-step Undo/Redo + Before/After Split Slider — 100% private on your device' },
    ],
    faqs: [
      {
        question: 'What is the difference between Spot Fixer and Clone Stamp?',
        answer:
          'Spot Fixer is automatic — just tap a blemish, dust spot, or pimple and it blends nearby clean colors for you. Clone Stamp lets you pick the exact clean spot to copy from, which is awesome for patterns, edges, or bigger areas.',
      },
      {
        question: 'Can I use Clone Stamp on my phone or tablet without an Alt key?',
        answer:
          'Yes! Just tap the "Pick Clean Spot" button, tap the clean part of your picture to drop the target crosshair, and then paint right over the area you want to cover.',
      },
    ],
    relatedSlugs: ['remove-watermark', 'color-camera-raw', 'studio', 'blur-faces'],
    samplePreset: 'watermarked-landscape',
  },
  {
    slug: 'blur-faces',
    name: 'Blur Faces & Hide Privacy (or Add a Pig Snout!)',
    shortName: 'Blur Faces',
    category: 'Cut Out, Erase & Privacy',
    badge: 'Auto-Find + Pig Sticker',
    accentColor: '#FF85B3',
    pigVariant: 'blur-faces',
    title: 'Blur Faces in a Photo Free Online — Auto Face Blur, Pixelate & Pig Snout Stickers',
    description:
      'Automatically find and blur, pixelate, censor, or cover faces with a cute cartoon pig sticker! Perfect for group pics, kids’ photos, or hiding license plates — 100% private on your device.',
    tagline:
      'Auto-find faces and hide them with smooth blur, pixel blocks, censor bars, or a funny cartoon pig sticker — plus wipes hidden location info.',
    comicTip:
      'Oink! Hit "Auto-Find Faces" to hide every face in one click, tap any box to turn it on/off, or pick Pig Face Sticker to turn everyone into cute piggies!',
    quickAnswer:
      'PigTure Perfect Blur Faces finds faces automatically right inside your browser (using on-device face detection with an instant offline fallback) so your sensitive photos never touch a server. Hide faces with Smooth Blur, Pixel Blocks, Black or Pink Censor Bars, or playful Cartoon Pig Stickers. Tap any face box to toggle it on or off, drag manual boxes over license plates or badges, and export with hidden location/camera info (EXIF) completely removed.',
    howToSteps: [
      { name: 'Drop a photo safely on your device', text: 'Pick a group pic, school photo, or street shot — nothing ever leaves your browser.' },
      {
        name: 'Auto-find faces or draw your own boxes',
        text: 'Click Auto-Find Faces to spot faces automatically, or drag directly over license plates, name tags, screens, or extra faces.',
      },
      {
        name: 'Pick a blur or sticker look',
        text: 'Choose Smooth Blur, Pixel Blocks, Black Censor Bar, Pink Oink Bar, or Cartoon Pig Sticker — and adjust strength if needed.',
      },
      {
        name: 'Toggle any face & save safely',
        text: 'Tap any numbered box to turn it on/off, then save your privacy-safe PNG with all hidden location & camera details wiped.',
      },
    ],
    specs: [
      { label: 'Auto Face Finder', value: 'On-device AI face detection (MediaPipe BlazeFace) + instant offline fallback + manual drag boxes' },
      { label: '5 Cover Styles', value: 'Smooth Blur (Gaussian), Pixel Blocks (Mosaic), Black Bar, Pink Oink Bar, Cartoon Pig Sticker' },
      { label: 'Easy Controls', value: 'Click any box to toggle on/off, draw manual Oval or Box covers for license plates & badges' },
      { label: 'Hidden Info Wiped', value: 'Automatically removes hidden photo info (EXIF, GPS location, phone/camera details)' },
    ],
    faqs: [
      {
        question: 'Is it safe to blur kids’ photos or sensitive pictures here?',
        answer:
          'Yes! Your photo is never uploaded to any server — face detection and blurring happen 100% inside your own browser, and the saved picture automatically strips hidden GPS location and camera details.',
      },
      {
        question: 'How do I hide a license plate, school logo, or missed face?',
        answer:
          'Just drag your mouse or finger directly on the photo to draw an oval or box cover anywhere you want! Tap any box to turn it on or off anytime.',
      },
    ],
    relatedSlugs: ['remove-background', 'compress', 'add-watermark', 'remove-watermark'],
    samplePreset: 'group-portrait',
  },
  {
    slug: 'color-camera-raw',
    name: 'Photo Glow-Ups, Filters & Movie Looks',
    shortName: 'Filters & Glow-Ups',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'Filters & .cube LUTs',
    accentColor: '#FF5470',
    pigVariant: 'color-raw',
    title: 'Free Online Photo Filters, Color Editor & .cube Movie Looks (100% Private)',
    description:
      'Give any photo an instant glow-up with easy sliders for brightness, color pop, warmth, clarity, and vintage grain — plus 12+ movie looks, tone curves, color tweaks, and custom .cube filter support.',
    tagline:
      'Brighten dark pics, make colors pop, fix lighting, or slap on 12+ cinema & vintage looks (plus your own .cube filters) without losing quality.',
    comicTip:
      'Oink! Tap the "Looks" tab for instant 1-click cinema & retro vibes — or upload your own .cube filter file and slide Before/After!',
    quickAnswer:
      'PigTure Perfect Photo Glow-Ups & Movie Looks is a free, private photo color editor that runs right in your browser without ever degrading your original photo. Use plain-English sliders for Brightness (Exposure), Contrast, Color Pop (Vibrance), Warmth, Clarity, Smooth Grain (Denoise), and Film Grain, fine-tune individual colors (Reds, Blues, Greens, etc.) or Light Curves, or apply 12+ built-in movie looks and custom .cube 3D LUT filter files.',
    howToSteps: [
      { name: 'Drop a photo or try the sunset sample', text: 'Load any photo — PigTure keeps the untouched full-quality original safe while you experiment.' },
      {
        name: 'Dial in an easy glow-up',
        text: 'Slide Brightness, Contrast, Warmth, Color Pop, Clarity, or Film Grain under the Glow-Up tab.',
      },
      {
        name: 'Pick a 1-click Movie Look (or .cube filter)',
        text: 'Open the Looks tab to try 12+ built-in cinema, retro, and cozy presets — or upload any custom .cube filter file and set its strength.',
      },
      { name: 'Compare Before/After & save', text: 'Click Before/After Split to see your glow-up, then download your full-resolution PNG.' },
    ],
    specs: [
      {
        label: 'Easy Glow-Up Sliders',
        value:
          'Brightness (Exposure), Contrast, Bright Spots (Highlights), Dark Areas (Shadows), Whites, Blacks, Warmth (Temperature), Tint, Color Pop (Vibrance), Saturation, Clarity, Sharpen, Smooth Noise (Denoise), Edge Darken (Vignette), Film Grain',
      },
      { label: 'Pro Color Controls', value: 'Draggable Light Curves (RGB/R/G/B) + Shadow/Midtone/Highlight Levels + Live Color Graph (Histogram)' },
      { label: 'Color-by-Color Tweaks', value: '8-Color HSL tuner (Reds, Oranges, Yellows, Greens, Aquas, Blues, Purples, Magentas) + RGB Color Mixer' },
      { label: 'Movie Filters (.cube)', value: '12+ built-in cinema/retro looks + real .cube 3D LUT parser (17³–65³ trilinear/tetrahedral interpolation)' },
    ],
    faqs: [
      {
        question: 'How do I brighten a dark photo or make colors pop without ruining it?',
        answer:
          'Slide "Brightness (Exposure)" and "Dark Areas (Shadows)" up a little, then nudge "Color Pop (Vibrance)" to boost dull colors without making skin tones look overly orange. Every slider works from your untouched original pic, so you can tweak forever without losing quality.',
      },
      {
        question: 'Can creators upload custom .cube movie filter files (3D LUTs)?',
        answer:
          'Yes! Open the "Looks" tab and click "Upload Custom .cube Filter" to load standard .cube 3D LUTs from DaVinci Resolve, Premiere, or Lightroom and dial the Filter Strength slider locally in your browser.',
      },
    ],
    relatedSlugs: ['studio', 'healing-retouch', 'compress', 'video-gif-workflow'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'brushes-vectors',
    name: 'Draw, Stickers & Wallpaper Pattern Maker',
    shortName: 'Draw & Patterns',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'Fun Brushes & Tiles',
    accentColor: '#A78BFA',
    pigVariant: 'brushes',
    title: 'Free Online Drawing Pad, Kaleidoscope Brushes, Stickers & Seamless Pattern Maker',
    description:
      'Doodle with comic ink, airbrush, watercolor, chalk, pixel, and piggy stamp brushes! Turn on mirror kaleidoscope drawing, drop in editable shapes & speech bubbles, or make seamless repeating wallpapers.',
    tagline:
      'Paint with fun brushes, draw cool mirror kaleidoscopes, drop in editable shapes & speech bubbles, or make seamless repeating wallpapers.',
    comicTip:
      'Oink! Turn on "Repeating Wallpaper Mode" and draw right off the edge of the canvas — your lines wrap around seamlessly for instant wallpaper tiles!',
    quickAnswer:
      'PigTure Perfect Draw & Patterns is a playful browser art pad with 7 creative brushes (Comic Ink, Smooth Round, Soft Airbrush, Watercolor, Chalk, Pixel, and Piggy Stamp), mirror & 6/8-fold Kaleidoscope drawing, 9 movable shapes (including Stars, Hearts, Speech Bubbles, and Cartoon Pig Heads), and a live 3×3 Repeating Wallpaper Mode that wraps your strokes cleanly across edges so you can save a seamless tile or full desktop wallpaper PNG.',
    howToSteps: [
      { name: 'Start on a fresh pad or paint over a photo', text: 'Doodle right away on the cream canvas, or click Paint Over Photo to draw on your own picture.' },
      {
        name: 'Pick a brush & try Mirror / Kaleidoscope',
        text: 'Choose Comic Ink, Watercolor, Chalk, Pixel, or Pig Stamp, pick a bright color, and try Mirror or Kaleidoscope mode for instant symmetry art.',
      },
      {
        name: 'Drop in movable shapes & speech bubbles',
        text: 'Switch to Shapes & Stickers to add Stars, Hearts, Comic Speech Bubbles, or Pig Heads, then drag them anywhere.',
      },
      {
        name: 'Preview 3×3 Wallpaper & save',
        text: 'Turn on Repeating Wallpaper Mode to watch your art tile seamlessly in real time, then save the Single Tile or Full Wallpaper PNG.',
      },
    ],
    specs: [
      { label: '7 Fun Brushes', value: 'Comic Ink, Round, Soft Airbrush, Watercolor, Chalk, Pixel, Pig Stamp' },
      { label: 'Brush Tweaks', value: 'Size, Soft/Hard Edge, See-Through (Opacity), Paint Flow, Dot Spacing, Spray Scatter, Random Size' },
      { label: 'Mirror & Kaleidoscope', value: 'Off, Left/Right Mirror, Top/Bottom Mirror, 4-Way Mirror, 6-Fold & 8-Fold Kaleidoscope' },
      { label: 'Shapes & Wallpaper', value: '9 Movable Vector Shapes + Live 3×3 Seamless Tile Wrap + Single Tile / Full Wallpaper PNG Export' },
    ],
    faqs: [
      {
        question: 'How does Repeating Wallpaper Mode (seamless patterns) work?',
        answer:
          'When Repeating Wallpaper Mode is on, anything you draw off one edge automatically continues onto the opposite edge — and you can see a live 3×3 tiled preview below so your wallpaper has zero visible seams!',
      },
      {
        question: 'Can I move or delete shapes after adding them?',
        answer:
          'Yes! Switch to the Shapes & Stickers tab, drag any shape on the canvas to reposition it, or click it and hit Delete Selected Shape.',
      },
    ],
    relatedSlugs: ['studio', 'text-fonts', 'slice-export', 'video-gif-workflow'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'text-fonts',
    name: 'Comic Text, Meme Captions & Font Explorer',
    shortName: 'Text & Fonts',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'Bubbles & Fonts',
    accentColor: '#FFD23F',
    pigVariant: 'text-fonts',
    title: 'Add Curved Text, Resizable Speech Bubbles & Custom Dialog Boxes to Photos + Free Font Viewer',
    description:
      'Make bold YouTube thumbnails, memes, comic speech bubbles, and custom styled or uploaded dialog boxes with separate box sizing and movable inner text — plus peek inside any .ttf, .otf, or .woff font file and save letters as crisp SVG art.',
    tagline:
      'Resize speech bubbles separately from font size, style or upload custom dialog boxes, slide words right inside the box, and save crisp SVG letters from any font.',
    comicTip:
      'Oink! Drag the corner dots on your speech bubble to resize it without changing your text size, or grab your words to slide them right inside the box!',
    quickAnswer:
      'PigTure Perfect Text & Fonts packs two creative tools into one private browser page: a Comic & Meme Text Maker (curved/arched text, double outlines, hard shadows, color gradients, independently resizable speech bubbles, custom styled or uploaded PNG/SVG/WebP dialog boxes, draggable text inside boxes, and custom font upload) and a Local Font Explorer (powered by opentype.js) where you can drop any .ttf, .otf, or .woff font file to browse every letter and symbol, view font details, and download words or individual characters as crisp SVG vector art.',
    howToSteps: [
      { name: 'Pick Text & Meme Maker or Font Explorer', text: 'Create bold headlines over a photo or clear sticker background, or switch tabs to inspect font files.' },
      {
        name: 'Style your words & pick a bubble or dialog box',
        text: 'Type your caption, pick a fun font (or upload your own), and choose Speech Bubble or Custom Dialog Box (Comic Box, RPG Game Box with speaker tag, Thought Cloud, Shout Burst, or upload your own PNG/SVG/WebP box image).',
      },
      {
        name: 'Resize the box & slide your words inside',
        text: 'Drag the corner handles or use Box Width & Box Height sliders to resize your box separately from your text size — then drag your words right inside the box or fine-tune them with Left/Right and Up/Down sliders.',
      },
      { name: 'Download clean art or SVG letters', text: 'Save your finished picture as PNG, WebP, or JPEG with zero guide lines, or switch to Font Explorer to turn any word into crisp SVG outlines.' },
    ],
    specs: [
      { label: 'Speech Bubbles & Sizing', value: 'Independent Box Width & Height (sliders + 8 on-canvas resize handles), Fit Box to Text, 5 Tail Positions' },
      { label: 'Custom Dialog Boxes', value: '5 Styled Presets (Comic Box, Rounded Dialog, RPG Game Box with Speaker Tag, Thought Cloud, Shout Burst) + Upload Custom PNG/SVG/WebP Box Image' },
      { label: 'Text Inside Box & Effects', value: 'Drag Text Inside Box (Auto / Move Text / Move Box modes), Left/Right & Up/Down Sliders, Keep Text Inside Box Toggle, Curved Text & Double Outlines' },
      { label: 'Font Explorer & SVG Outlines', value: 'Built-in fun fonts + upload .ttf/.otf/.woff/.woff2 + opentype.js letter/symbol map & pure SVG vector path export' },
    ],
    faqs: [
      {
        question: 'Can I resize the speech bubble without changing my font size?',
        answer:
          'Yes! Speech bubble and dialog box width and height are completely separate from your text size. Drag the corner or edge handles right on the canvas or use the Box Width and Box Height sliders — your text size stays exactly where you set it.',
      },
      {
        question: 'Can I upload my own custom dialog box image and move the text inside it?',
        answer:
          'Yes! Pick "Custom Dialog Box", click "Upload Box Image", and choose any transparent PNG, SVG, or WebP frame. Then drag your words right inside the box (or use the Left/Right and Up/Down sliders) and download a clean PNG, WebP, or JPEG with zero guide handles.',
      },
      {
        question: 'Can I turn words from my own .ttf or .otf font into SVG shapes for Cricut or design apps?',
        answer:
          'Yes! Open the "Font Explorer" tab, upload your .ttf or .otf font file, type your phrase, and click "Save Text as SVG" to get clean vector paths that work in Cricut, Illustrator, Figma, and Inkscape without needing the font installed.',
      },
    ],
    relatedSlugs: ['brushes-vectors', 'studio', 'add-watermark', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'slice-export',
    name: 'Photo Grid Splitter & Icon Pack Maker',
    shortName: 'Grid Splitter & Icons',
    category: 'Resize, Crop & Convert',
    badge: '3×3 Grid + Icons',
    accentColor: '#57CC99',
    pigVariant: 'slice-export',
    title: 'Split Photo into 3×3 Instagram Grid, Custom Slices & Website Favicon Pack Free',
    description:
      'Cut one photo into an Instagram 3×3 grid, swipeable carousel, or custom pieces and download them all in one ZIP. Also export PSD, TIFF, PDF, or a complete website Favicon & App Icon pack!',
    tagline:
      'Cut one photo into an Instagram 3×3 grid, swipeable carousel, or custom pieces — or generate every website Favicon & App Icon size in one ZIP.',
    comicTip:
      'Oink! Tap "3×3 Instagram" to split one pic into 9 matching profile squares, or click "Website Icon Pack" to build every favicon size at once!',
    quickAnswer:
      'PigTure Perfect Grid Splitter & Icon Pack Maker cuts any picture into neat pieces right in your browser with zero uploads. Pick 1-click presets like 3×3 Instagram Grid, 1×3 Swipe Carousel, 2×2 Quad, or 4×4 Sprite Grid, drag pink divider lines wherever you want, or draw your own named boxes — then download every piece (at @1x, @2x, or @3x sharpness) in one ZIP. You can also export a complete Website Favicon / App Icon Pack, PSD, TIFF, or printable PDF.',
    howToSteps: [
      { name: 'Drop a photo or logo', text: 'Upload a panorama, artwork, UI mockup, or square logo you want to split or turn into icons.' },
      {
        name: 'Choose a grid or draw custom boxes',
        text: 'Tap 3×3 Instagram, 1×3 Carousel, or custom rows & columns (and drag the pink lines!), or switch to Custom Boxes to draw named pieces.',
      },
      { name: 'Pick format & sharpness', text: 'Choose PNG, JPG, or WebP and toggle @1x, @2x, or @3x retina sizes if you need them for apps or websites.' },
      {
        name: 'Download your ZIP or Icon Pack',
        text: 'Click Save All Pieces as ZIP, or tap Website Icon Pack to get every favicon & Apple/Android app icon size plus copy-paste HTML.',
      },
    ],
    specs: [
      { label: 'Split Modes', value: 'Auto-Grid (3×3 Instagram, 1×3 Carousel, custom Rows × Cols), draggable dividers, Custom Named Boxes' },
      { label: 'Multi-Size ZIP', value: 'Save every slice as PNG, JPG, or WebP at @1x, @2x, and @3x scales in 1 ZIP' },
      { label: 'Pro Exports', value: 'Photoshop PSD (ag-psd), Print TIFF (UTIF), High-DPI PDF (jsPDF)' },
      { label: 'Website Icon Pack', value: '16, 32, 48, 64, 128, 180 (Apple Touch), 192 & 512 PNGs + favicon.ico + ready-to-paste HTML' },
    ],
    faqs: [
      {
        question: 'How do I cut one photo into an Instagram 3×3 grid without losing quality?',
        answer:
          'Drop your photo in, tap the "3×3 Instagram" button, keep format on PNG at @1x, and click "Download All Pieces (ZIP)". You’ll get 9 numbered, full-quality tiles ready to post.',
      },
      {
        question: 'What comes inside the Website Icon / Favicon Pack?',
        answer:
          'One click builds a ZIP with favicon.ico, Apple Touch Icon (180×180), PWA icons (192×192 and 512×512), standard 16–128px PNGs, and a ready-to-paste HTML snippet for your website.',
      },
    ],
    relatedSlugs: ['convert', 'resize', 'video-gif-workflow', 'studio'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'video-gif-workflow',
    name: 'GIF Maker, Photo Video & Sprite Sheets',
    shortName: 'GIF, Video & Sprites',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'GIF + Video + Sprites',
    accentColor: '#38BDF8',
    pigVariant: 'video-gif',
    title: 'Free Online GIF Maker, Photo-to-Video Slideshow & Game Sprite Sheet Tool',
    description:
      'Turn your photos into looping animated GIFs, vertical or widescreen WebM videos with smooth zoom & captions, or game sprite sheets — plus split any sprite sheet back into single PNG frames! 100% private.',
    tagline:
      'Turn photos into looping GIFs, zoomy slideshow videos with captions (9:16, 16:9, 1:1), or game sprite sheets — and split sheets back into PNG frames.',
    comicTip:
      'Oink! Add 3+ pics, turn on Smooth Zoom & Pan, pick Vertical 9:16, and save a ready-to-share video right from your browser!',
    quickAnswer:
      'PigTure Perfect GIF, Video & Sprites turns your photos into four fun motion and game formats 100% privately inside your browser with zero uploads: looping Animated GIFs (via gifenc), WebM Slideshow Videos (16:9 widescreen, 9:16 vertical, or 1:1 square with Fade/Slide transitions, Smooth Ken Burns Pan & Zoom, and captions), Game Sprite Sheets with JSON coordinates, and a Sheet Splitter that slices sprite sheets back into individual PNG frames in a ZIP.',
    howToSteps: [
      {
        name: 'Add your photos (or load the 4-pic sample)',
        text: 'Drop 2 or more images to animate in order, or tap Load 4-Pic Sample to test instantly.',
      },
      {
        name: 'Pick GIF, Video, Sprite Sheet, or Split Sheet',
        text: 'Tap the tab for what you want to make: Animated GIF, Slideshow Video, Game Sprite Sheet, or Frame Splitter.',
      },
      {
        name: 'Pick speed, shape & effects',
        text: 'Set how fast your GIF plays, or pick Vertical 9:16 / Widescreen 16:9, Fade or Slide transitions, Smooth Zoom & Pan, and a caption.',
      },
      { name: 'Save right to your device', text: 'Download your looping .gif, .webm video, sprite sheet .png + .json map, or a ZIP of split frames.' },
    ],
    specs: [
      { label: 'Animated GIF Maker', value: 'Pure client-side gifenc encoder with custom speed (FPS), width, and instant preview' },
      { label: 'Slideshow Video (WebM)', value: 'Browser Canvas MediaRecorder — 16:9, 9:16, 1:1 sizes, Fade/Slide transitions, Ken Burns Pan & Zoom, Captions' },
      { label: 'Game Sprite Sheets', value: 'Auto-packed grid PNG + game-engine-ready JSON frame coordinate atlas' },
      { label: 'Sheet Frame Splitter', value: 'Slice any sprite sheet (columns × rows) into individual numbered PNG frames + 1-click ZIP' },
    ],
    faqs: [
      {
        question: 'How do I turn my pictures into an animated GIF or slideshow video for free?',
        answer:
          'Add 2 or more photos at the top, pick either the "Animated GIF" or "Photo Video (WebM)" tab, adjust the speed or transitions, and click Create! Everything renders right in your browser with zero uploads or watermarks.',
      },
      {
        question: 'Can I split a game sprite sheet into separate PNG images?',
        answer:
          'Yes! Open the "Split Sprite Sheet" tab, upload your sprite sheet, enter how many columns and rows it has, preview all extracted frames, and download them all in one ZIP.',
      },
    ],
    relatedSlugs: ['slice-export', 'brushes-vectors', 'studio', 'convert'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'svg-optimizer',
    name: 'Clean & Shrink SVG Files (Visual SVG Optimizer)',
    shortName: 'Clean & Shrink SVGs',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'SVG Cleaner + JSX',
    accentColor: '#A78BFA',
    pigVariant: 'svg-optimizer',
    title: 'Free Online SVG Optimizer & Cleaner — Shrink SVGs, Inspect Paths & Convert to React JSX',
    description:
      'Clean up messy Figma, Illustrator, and Inkscape SVG icons free right in your browser! Shrink file sizes, inspect vector paths in wireframe mode, block unsafe scripts, and copy clean SVG, React JSX, or CSS data URIs with zero uploads.',
    tagline:
      'Tidy up bloated SVG icons & logos, see your live byte savings, peek at vector paths in wireframe mode, and copy clean SVG, React JSX, or CSS.',
    comicTip:
      'Oink! Flip on "Wireframe Paths" to x-ray every hidden curve inside your SVG — and I’ll scrub unsafe scripts automatically!',
    quickAnswer:
      'PigTure Perfect Clean & Shrink SVGs is a free, 100% private visual SVG optimizer (powered locally by SVGO in your browser) with zero server uploads. Drop or paste any SVG from Figma, Illustrator, or Inkscape to strip editor metadata, comments, unused gradients, and hidden layers, dial decimal precision from 0 to 4 while keeping responsive viewBox scaling intact, automatically remove unsafe <script>, on* event handlers, and javascript: links, inspect paths in Wireframe mode, and export clean .svg files, batch ZIPs, React JSX components, or CSS data URIs.',
    howToSteps: [
      {
        name: 'Drop an SVG, paste code, or try the messy sample',
        text: 'Upload one or more .svg files, paste raw <svg> code, or tap Try Messy Sample SVG to watch a bloated vector shrink right away.',
      },
      {
        name: 'Compare visually & inspect paths',
        text: 'Switch between Cleaned (After) and Original (Before), test on Checker, Light, or Dark backdrops, and toggle Wireframe Paths to check vector curves.',
      },
      {
        name: 'Tune cleanup switches & precision',
        text: 'Pick how many decimal digits to keep (2 is great for sharp icons) and toggle metadata removal, unused defs, group merging, color shortening, or viewBox.',
      },
      {
        name: 'Copy SVG / React JSX / CSS or download',
        text: 'Grab clean SVG, ready-to-paste React JSX (strokeWidth, className), or a compact CSS data URI — or download your .min.svg or batch ZIP.',
      },
    ],
    specs: [
      { label: 'Local Optimizer Engine', value: 'Browser-safe SVGO (svgo/browser) multipass optimizer — 100% client-side, zero uploads' },
      { label: 'Security Scrub (XSS Shield)', value: 'Pre-pass sanitizer strips <script> tags, inline on* event handlers & javascript: URIs with threat counter' },
      { label: 'Visual Inspection', value: 'Before/After view, Checker/Light/Dark backdrops, Wireframe Path Inspector & exact UTF-8 + Gzip byte savings' },
      { label: 'Developer Exports', value: 'Minified .svg, Batch ZIP, React TSX/JSX component converter & compact CSS data:image/svg+xml URI' },
    ],
    faqs: [
      {
        question: 'Will shrinking my SVG make my logo or icon look blurry?',
        answer:
          'Nope! SVGs are math-based vector shapes. Leaving Number Precision at 2 keeps curves razor-sharp while stripping invisible editor bloat, comments, hidden guides, and unused gradients — and you can flip between Original and Cleaned anytime to check.',
      },
      {
        question: 'Why should I keep viewBox turned on?',
        answer:
          'Keeping viewBox lets your SVG scale smoothly to any size in websites, React apps, and responsive layouts. We leave Keep Responsive Scaling (viewBox) turned ON by default so your icons never break.',
      },
      {
        question: 'Does it really clean unsafe scripts out of downloaded SVG files?',
        answer:
          'Yes! Downloaded SVGs can sometimes hide <script> blocks, onclick/onload handlers, or javascript: links. Our XSS Shield automatically strips them before optimization and tells you exactly how many threats were removed.',
      },
    ],
    relatedSlugs: ['convert', 'compress', 'responsive-srcset-blurhash', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'responsive-srcset-blurhash',
    name: 'Responsive Web Images & BlurHash Generator',
    shortName: 'srcset & BlurHash',
    category: 'Resize, Crop & Convert',
    badge: 'srcset + BlurHash',
    accentColor: '#38BDF8',
    pigVariant: 'srcset-blurhash',
    title: 'Free Responsive srcset Image & BlurHash Generator — WebP Ladder, LQIP & <picture> HTML',
    description:
      'Build crisp multi-width WebP & JPEG responsive image sets, spec-compliant BlurHash placeholders, tiny base64 LQIPs, dominant colors, and copy-paste <picture> HTML — 100% private in your browser.',
    tagline:
      'Make fast-loading website image sizes (320w to 1920w), instant BlurHash glow placeholders, and copy-paste <picture> HTML in one ZIP.',
    comicTip:
      'Oink! Hit "Simulate Slow-Network Blur-Up" to watch your BlurHash glow appear instantly before the sharp photo fades in!',
    quickAnswer:
      'PigTure Perfect Responsive Web Images & BlurHash Generator creates complete responsive image packs 100% privately in your browser with zero uploads. Drop any photo to resize sharp Lanczos-3 width ladders (like 320, 640, 960, 1280, and 1920px — automatically skipping widths larger than your source so nothing gets stretched blurry) in modern WebP plus JPEG or PNG fallback, compute a spec-compliant Wolt BlurHash string, tiny 24px base64 LQIP, and dominant Hex color, test a live slow-network blur-up preview, copy <picture>/<img srcset>/CSS snippets, and download every image plus manifest.json in one ZIP.',
    howToSteps: [
      {
        name: 'Drop your photo (or try the sample)',
        text: 'Pick any JPG, PNG, or WebP picture — or tap Try Sample Photo to see a full 4-size responsive ladder right away.',
      },
      {
        name: 'Choose screen widths & formats',
        text: 'Toggle popular widths (320w–1920w) or type your own list, pick WebP + JPEG/PNG backup, and adjust quality.',
      },
      {
        name: 'Test your instant BlurHash preview',
        text: 'Pick BlurHash detail (3×3 to 6×6) and click Simulate Slow-Network Blur-Up to preview the smooth color → blur → crisp photo load.',
      },
      {
        name: 'Copy HTML/CSS & download the ZIP pack',
        text: 'Copy ready-to-paste <picture>, <img srcset>, CSS blur-up, or manifest.json code, and grab all resized images in one ZIP.',
      },
    ],
    specs: [
      { label: 'Sharp Resizing', value: 'Pure TypeScript Lanczos-3 resampling (never upscales above original source width)' },
      { label: 'Instant Placeholders', value: 'Spec-compliant Wolt BlurHash encoder & decoder (3×3 to 6×6), 24px Base64 LQIP & Dominant Hex/RGB' },
      { label: 'Output Formats', value: 'Modern WebP + optional JPEG or PNG fallback with live variant weight table' },
      { label: 'Ready-to-Paste Exports', value: '<picture> HTML, <img srcset>, CSS Blur-Up, manifest.json & 1-click JSZip bundle' },
    ],
    faqs: [
      {
        question: 'What is a BlurHash and why do websites use it?',
        answer:
          'A BlurHash is a tiny ~28-character text code (like "L6PZfSi_.AyE...") that describes a soft, colorful blurry version of your photo. Websites store that tiny string in HTML or JSON so visitors see a cozy matching glow instantly while the full image downloads!',
      },
      {
        question: 'Why did it skip 1920px on my smaller photo?',
        answer:
          'Stretching a smaller picture up to 1920px only makes a bigger, fuzzier file. PigTure automatically skips breakpoints wider than your original photo so every variant stays super sharp and lightweight.',
      },
      {
        question: 'What comes inside the downloaded ZIP bundle?',
        answer:
          'Your ZIP includes every resized WebP and JPEG/PNG variant named neatly with its width (like photo-640w.webp), plus manifest.json (with your BlurHash, dominant Hex color, and LQIP), picture-snippet.html, and blur-up.css.',
      },
    ],
    relatedSlugs: ['resize', 'compress', 'svg-optimizer', 'slice-export'],
    samplePreset: 'sunset-raw',
  },
  {
    slug: 'id-exam-photo',
    name: 'Passport, Visa & Exam Form Photo Maker',
    shortName: 'Passport & Exam Photo',
    category: 'Resize, Crop & Convert',
    badge: 'Exact KB + DPI + Sheets',
    accentColor: '#38BDF8',
    pigVariant: 'id-exam-photo',
    title: 'Free Passport, Visa & Exam Form Photo Maker (UPSC, SSC, NEET, JEE, US 2×2, UK/EU) — 100% Private',
    description:
      'Make portal-ready passport, visa, and exam form photos & signatures (UPSC, SSC, NEET UG, JEE Main, GATE, IBPS, PAN, US 2×2 in, UK/EU/Schengen, Canada, Japan, China) with exact 200/300 DPI headers, strict min–max KB sizing, Name + Date strip, and printable 4×6 or A4 sheets — 100% private in your browser.',
    tagline:
      'Size passport, visa, and exam form photos & signatures to exact mm/in/px, real 200/300 DPI headers, and strict KB ranges — plus printable 4×6 & A4 sheets.',
    comicTip:
      'Oink! Drag your face right into the pink head oval & green eye band — I’ll stamp the exact 200/300 DPI header and hit your 20–50 KB limit automatically!',
    quickAnswer:
      'PigTure Perfect Passport & Exam Photo Maker formats government ID, visa, and competitive exam photos and signatures completely inside your browser with zero server uploads. Choose verified presets for India exams & IDs (UPSC, SSC Photo & Signature, NEET UG / JEE Main Photo, Postcard & Signature, GATE, IBPS/SBI, PAN Card, Passport Seva) and global passports (US 2×2 in / DS-160, UK/EU/Schengen/Australia 35×45 mm, Canada 50×70 mm, Japan, China) or custom mm/in/px dimensions. Frame with live biometric Head Crown, Eye-Line & Chin guides, clean up scanned signatures to crisp white paper, optionally add a Name & Date of Photo (DOP) strip, verify exact JFIF APP0 DPI headers & [minKB, maxKB] bounds, and export single JPG/PNG files or print-scaled 4×6 in / A4 multi-copy sheets (PNG & PDF).',
    howToSteps: [
      {
        name: 'Drop your photo or signature (or try a sample)',
        text: 'Pick a selfie, portrait, or handwritten signature from your device — or tap Try Sample Portrait / Try Sample Signature to test immediately.',
      },
      {
        name: 'Pick your exam, passport, or custom size',
        text: 'Choose India Exams (UPSC, SSC, NEET, JEE, GATE, IBPS), India IDs (PAN, Passport Seva), Global Passports (US 2×2, UK/EU, Canada, Japan, China), or type your own mm/in/px, DPI, and min–max KB limits.',
      },
      {
        name: 'Line up inside the head & eye guides (or clean your signature)',
        text: 'Drag, zoom, and fine-straighten your photo inside the biometric guide overlay, optionally toggle a Name + Date of Photo (DOP) strip, or switch on Signature Cleanup for pure-white paper & dark ink.',
      },
      {
        name: 'Download your verified JPG or printable 4×6 / A4 sheet',
        text: 'Check the live Portal-Ready KB & DPI badge, save your verified single JPG/PNG, or download a multi-copy 4×6 in or A4 printable PNG / PDF sheet with trim lines.',
      },
    ],
    specs: [
      {
        label: 'Verified Exam & Passport Presets',
        value:
          'UPSC, SSC Photo & Signature, NEET UG / JEE Main (Photo, 4×6 Postcard & Signature), GATE, IBPS/SBI, PAN Card, Passport Seva, US 2×2 in (DS-160), UK/EU/Schengen/Australia, Canada 50×70 mm, Japan, China & Custom (mm/in/px)',
      },
      {
        label: 'Exact KB & DPI Verification',
        value:
          'Range-aware [minKB, maxKB] binary search with clean JPEG COM floor padding + real JFIF APP0 Xdensity/Ydensity DPI byte-patcher (200/300 DPI read-back verified)',
      },
      {
        label: 'Photo & Signature Helpers',
        value:
          'Interactive Pan/Zoom/Fine-Rotate with Biometric Head Crown, Eye-Line & Chin overlay, optional Name + Date of Photo (DOP) strip, and adaptive Signature White-Lift & Ink Contrast cleanup',
      },
      {
        label: 'Printable Multi-Copy Sheets',
        value: 'Auto-fit 4×6 in and A4 layouts with faint trim guides exported as 300 DPI PNG or exact-mm Print-Scaled PDF (jsPDF)',
      },
    ],
    faqs: [
      {
        question: 'Is it safe to make my passport or exam photo here? Are my IDs uploaded?',
        answer:
          '100% safe! Everything — cropping, DPI header patching, KB sizing, signature cleanup, and printable PDF generation — runs strictly inside your own browser tab with zero server uploads.',
      },
      {
        question: 'How does this hit strict exam limits like SSC 20–50 KB or 10–20 KB signatures?',
        answer:
          'Our range-aware optimizer automatically binary-searches JPEG quality to stay below Max KB while keeping maximum sharpness. If a super-clean photo is still smaller than a portal’s strict Min KB floor (like 20 KB), it adds harmless standards-compliant JPEG comment padding so portals accept it immediately.',
      },
      {
        question: 'Will my saved photo actually have 200 DPI or 300 DPI inside the file header?',
        answer:
          'Yes! Regular browser canvas exports always write 72 or 96 DPI. PigTure patches the real JFIF APP0 DPI bytes inside your JPEG file and reads them back live to confirm exact 200 or 300 DPI before you download.',
      },
    ],
    relatedSlugs: ['compress', 'crop-rotate', 'resize', 'marketplace-checker'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'marketplace-checker',
    name: 'Product Photo Checker (Amazon, Etsy & Shopify Ready)',
    shortName: 'Product Photo Checker',
    category: 'Resize, Crop & Convert',
    badge: 'Pure White + 85% Fix',
    accentColor: '#57CC99',
    pigVariant: 'marketplace-checker',
    title: 'Free Amazon, Etsy & Shopify Product Photo Checker — Pure White #FFFFFF & 85% Fill Auto-Fixer',
    description:
      'Check if your product photos pass Amazon Main, Etsy, Shopify, eBay, Walmart, Google Merchant Center, and Poshmark rules! Spot off-white #FFFFFF background shadows with our Defect Heatmap, check 85% product fill & edge clipping, and 1-click Auto-Fix single shots or batch ZIPs — 100% private.',
    tagline:
      'Catch off-white backdrop shadows, tiny framing (<85% fill), and edge clipping for Amazon, Etsy, Shopify, eBay & Walmart — then fix every check in 1 click.',
    comicTip:
      'Oink! Flip on the Off-White Defect Heatmap to spot sneaky gray corners before Amazon’s bots do — then hit 1-Click Fix All to turn every check green!',
    quickAnswer:
      'PigTure Perfect Product Photo Checker audits e-commerce listing images deterministically right inside your browser with zero uploads for Amazon Main, Amazon Secondary, Etsy, Shopify, eBay, Walmart, Google Merchant Center, and Poshmark/Mercari. It checks resolution & zoom eligibility (1000–2048 px), aspect ratio, file size, transparency, pure-white #FFFFFF background coverage (via border-seeded BFS with an interactive Off-White Defect Heatmap), tight subject fill ratio (Amazon’s >=85% rule), and edge-clipping alerts — then repairs failing photos in 1 click by snapping near-white exteriors to pure #FFFFFF and centering the product at your target fill % using Lanczos-3 resampling (single download or batch ZIP).',
    howToSteps: [
      {
        name: 'Drop one product photo or a whole catalog batch',
        text: 'Pick your product shots from your device, or tap Try Sample Off-White Product Photo to see failing checks and the Defect Heatmap right away.',
      },
      {
        name: 'Pick your target marketplace',
        text: 'Select Amazon Main, Amazon Gallery, Etsy, Shopify, eBay, Walmart, Google Shopping, or Poshmark / Mercari to run that platform’s exact checklist.',
      },
      {
        name: 'Inspect Fill Guides & the Off-White Defect Heatmap',
        text: 'See exact pure-white %, worst backdrop hex color, subject fill %, and glowing coral highlights anywhere gray shadows or off-white edges could trigger a listing rejection.',
      },
      {
        name: 'Click 1-Click Fix All & download ready files',
        text: 'Snap near-white backgrounds to crisp #FFFFFF, auto-center and zoom your product to 85%+ fill on a compliant high-res canvas, compare Before/After, and download JPG/WebP or a batch ZIP.',
      },
    ],
    specs: [
      {
        label: '8 Marketplace Rulesets',
        value: 'Amazon Main, Amazon Secondary/Gallery, Etsy, Shopify, eBay, Walmart Marketplace, Google Merchant Center, Poshmark / Mercari',
      },
      {
        label: 'Pure-White & Defect Heatmap',
        value: 'Border-seeded BFS exterior scan checks R,G,B >= 250 (#FFFFFF), reports worst background hex, and renders a pixel-accurate Off-White Defect Heatmap',
      },
      {
        label: 'Framing & Pixel Checks',
        value: 'Tight non-background subject bounding box, longest-axis fill % (Amazon >=85% rule), 4-side edge clipping alert, zoom resolution, aspect ratio, alpha transparency & file size',
      },
      {
        label: '1-Click Auto-Fixer & Batch ZIP',
        value: 'Feathered near-white exterior snap to #FFFFFF, alpha flatten, auto-center & Lanczos-3 reframe to target fill %, JPG/WebP/PNG export + batch JSZip',
      },
    ],
    faqs: [
      {
        question: 'Why does Amazon reject product photos that look white to my eyes?',
        answer:
          'Slightly gray or warm-cream studio backdrops like #EAEAEA or #F2EFE9 look white to human eyes, but Amazon’s automated checker requires pure #FFFFFF (RGB 250–255). Our Off-White Defect Heatmap lights up every non-white corner in coral so you can snap it cleanly to #FFFFFF in 1 click.',
      },
      {
        question: 'How does the 85% product fill rule work?',
        answer:
          'Amazon Main requires your product’s longest side (width or height) to fill at least 85% of the image frame without touching or getting clipped by the edges. PigTure measures the tight bounding box around your item and auto-centers it cleanly at 88% fill on a zoom-ready 1600×1600 px canvas.',
      },
      {
        question: 'Can I fix a whole folder of product shots at once without uploading unreleased products?',
        answer:
          'Yes! Drop multiple product photos (or click Add More), pick your marketplace ruleset, and hit Fix & ZIP All. Everything processes 100% locally in your browser so unreleased catalog photos stay completely private.',
      },
    ],
    relatedSlugs: ['remove-background', 'resize', 'compress', 'id-exam-photo'],
    samplePreset: 'pig-cutout',
  },
  {
    slug: 'seamless-tile-checker',
    name: 'Seamless Pattern & Texture Checker (Test & Fix Tile Seams)',
    shortName: 'Tile & Texture Checker',
    category: 'Filters, Draw, Text & GIFs',
    badge: 'Fix Tile Seams',
    accentColor: '#57CC99',
    pigVariant: 'seamless-tile',
    title: 'Free Seamless Texture & Tile Checker Online — Test Repeating Patterns & Fix Seams (100% Private)',
    description:
      'Test any pattern or game texture in Grid, Half-Drop, Half-Brick, or Mirror repeat view, inspect edges with 50% toroidal offset and a 0–100 Seamless Score + heatmap, and fix visible seams in 1 click right in your browser!',
    tagline:
      'Preview textures repeating infinitely (Grid, Half-Drop, Half-Brick, Mirror), spot hidden seams with 50% offset & heatmap, and fix seams in 1 click.',
    comicTip:
      'Oink! Flip on "50% Offset" and "Edge Heatmap" to spot hidden seams right away — then tap 1-Click Fix Seams and watch your Seamless Score jump to 95–100!',
    quickAnswer:
      'PigTure Perfect Seamless Tile & Texture Checker lets you test and repair repeating patterns, wallpapers, fabric prints, and 3D game textures 100% privately inside your browser with zero uploads. Pan and zoom across 2×2 to 4×4 previews in Standard Grid, Half-Drop, Half-Brick, or 2×2 Mirror mode, inspect borders with an exact 50% toroidal wrap, check your quantitative 0–100 Seamless Continuity Score and edge mismatch heatmap, and fix seams deterministically with Hermite Cross-Fade Overlap, Lighting Equalizer, Center-Seam Texture Heal (Telea / Patch), or 2×2 Mirror Tile before downloading a PNG/WebP tile or full wallpaper.',
    howToSteps: [
      {
        name: 'Try the sample tile or drop your texture',
        text: 'Start right away with the built-in non-seamless textured tile (with uneven lighting and visible edges) or click Upload Texture to test your own photo, fabric scan, or game material.',
      },
      {
        name: 'Inspect seams in repeating & 50% offset view',
        text: 'Switch between Grid, Half-Drop, Half-Brick, and Mirror layouts, drag to pan and zoom, and toggle 50% Offset, Seam Lines, and Edge Heatmap to pinpoint exactly where borders jump.',
      },
      {
        name: 'Fix seams in 1 click (or tune each repair)',
        text: 'Click 1-Click Fix Seams to flatten uneven shadows and smoothly cross-fade opposite edges, or use Smooth Edge Blend (Hermite), Lighting Equalizer, Center-Seam Texture Heal, or 2×2 Mirror Tile.',
      },
      {
        name: 'Export your clean tile or full wallpaper',
        text: 'Watch your Seamless Score jump toward 95–100, then download the Single Tile or a repeating Full Wallpaper (2×2, 3×3, 4×4, or HD 1920×1080) as lossless PNG or compact WebP.',
      },
    ],
    specs: [
      {
        label: 'Live Repeat & Inspection',
        value: 'Interactive Pan/Zoom Canvas • Standard Grid, Half-Drop, Half-Brick & Mirror • 2×2 / 3×3 / 4×4 • Exact 50% Toroidal Offset • Seam Lines & Border Mismatch Heatmap',
      },
      {
        label: 'Quantitative Seam Score',
        value: '0–100 Seamless Continuity Score measuring RGB L2 jumps + 1st-derivative gradient discontinuities across Left↔Right and Top↔Bottom edges',
      },
      {
        label: '4 Deterministic Seam Repairs',
        value: 'Hermite Cross-Fade Overlap (5–30%), Lighting Equalizer (2-pass separable box filter), Center-Seam Texture Heal (Telea / Patch Exemplar), and 2×2 Mirror Tile',
      },
      { label: 'Export & Privacy', value: 'Single Tile or Full Wallpaper (PNG / WebP) — 100% private in your browser with zero uploads' },
    ],
    faqs: [
      {
        question: 'How does the 50% Offset check help find hidden texture seams?',
        answer:
          'Wrapping your tile by 50% horizontally and vertically moves all four outer edges right into the center cross of the image. Any brightness mismatch or broken pattern that used to hide on the borders jumps straight into view so you can see and fix it immediately.',
      },
      {
        question: 'What is the best fix for a photo of wood, stone, or fabric with uneven lighting?',
        answer:
          'Click "1-Click Fix Seams (Lighting + Blend)"! It first runs the Lighting Equalizer to flatten bright-to-dark shadow ramps while keeping crisp surface grain, then blends opposite strips with a smooth Hermite Cross-Fade so your tile loops cleanly.',
      },
      {
        question: 'Are my game textures or fabric designs uploaded to any server?',
        answer:
          'Never! Every preview, seam score calculation, repair algorithm, and PNG/WebP export runs 100% locally inside your browser tab.',
      },
    ],
    relatedSlugs: ['brushes-vectors', 'slice-export', 'resize', 'studio'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'dataset-prep',
    name: 'AI Dataset & LoRA Prep Studio (Crop, Bucket & Captions)',
    shortName: 'Dataset & LoRA Prep',
    category: 'Resize, Crop & Convert',
    badge: 'Buckets + Captions',
    accentColor: '#A78BFA',
    pigVariant: 'dataset-prep',
    title: 'Free AI Dataset & LoRA Prep Studio Online — Aspect Buckets, Focal Crop & .txt Captions (100% Private)',
    description:
      'Prepare clean, training-ready image datasets for SDXL, Flux, SD 1.5, and Kohya LoRA 100% locally in your browser! Auto-assign divisible-by-64 aspect buckets, drag focal-point crops, edit paired .txt captions & trigger words, catch low-res or near-duplicate pics, and download a tidy ZIP with metadata.jsonl.',
    tagline:
      'Auto-bucket photos for SDXL, Flux & SD 1.5 (÷64 or ÷32), drag focal-point crops, edit paired .txt captions & tag chips, check QA warnings, and export a ready-to-train ZIP.',
    comicTip:
      'Oink! Drag the pink bullseye on any photo to keep faces or subjects centered inside its aspect bucket, add your trigger word to all captions in 1 click, and grab a clean ZIP!',
    quickAnswer:
      'PigTure Perfect Dataset & LoRA Prep Studio is a 100% local crop, bucketing, caption-editing, and dataset packaging studio that runs right inside your browser with zero uploads. Drop a folder of images and matching .txt caption files, auto-sort every picture into Kohya/SDXL/Flux/SD 1.5 aspect-ratio buckets (divisible by 64 or 32, or Uniform Square), interactively drag each image’s focal point and zoom, edit comma tags with chips, bulk prepend/append trigger words or find-and-replace across all captions, spot low-resolution upscales (>1.25×) and 64-bit dHash near-duplicates, and download sequential PNG/JPG/WebP + .txt pairs with HuggingFace metadata.jsonl in one ZIP.',
    howToSteps: [
      {
        name: 'Explore the 3-image sample or drop your batch',
        text: 'Try the built-in 3-image sample mini-dataset immediately, or click Add Images + .txt Captions to drop photos alongside matching .txt sidecar files (automatically paired by filename).',
      },
      {
        name: 'Pick your training bucket preset',
        text: 'Choose SDXL / Flux (1024px), Mid-Res (768px), SD 1.5 (512px), or Uniform Square with ÷64 or ÷32 divisibility to minimize aspect distortion automatically.',
      },
      {
        name: 'Frame focal points & polish captions',
        text: 'Click any image to drag its pink focal-point bullseye and adjust zoom, edit comma tags as clickable chips, and use the bulk Trigger Word and Find & Replace bar to update every caption at once.',
      },
      {
        name: 'Check QA notices & download your dataset ZIP',
        text: 'Review automatic Low-Res (>1.25× upscale) and near-duplicate (64-bit dHash) alerts, then click Download Dataset ZIP for clean Lanczos-3 images (0001.png + 0001.txt) plus HuggingFace metadata.jsonl.',
      },
    ],
    specs: [
      {
        label: 'Aspect-Ratio Buckets',
        value: 'Kohya / SDXL / Flux (1024px), 768px, SD 1.5 (512px) & Uniform Square • Strict ÷64 or ÷32 sides minimizing aspect distortion',
      },
      {
        label: 'Focal Crop & Resampling',
        value: 'Interactive drag focal point (cx, cy) & zoom with strict edge clamping + crisp Lanczos-3 resampling',
      },
      {
        label: 'Caption & QA Suite',
        value: 'Paired .txt import/export, clickable tag chips, bulk trigger-word prepend/append, find & replace, tag dedupe, >1.25× low-res warning & 64-bit dHash near-duplicate detector',
      },
      {
        label: 'Dataset Packaging',
        value: 'Sequential 0001.png/jpg/webp + 0001.txt pairs + HuggingFace metadata.jsonl + bucket_summary.json in 1 local ZIP',
      },
    ],
    faqs: [
      {
        question: 'Does this tool use cloud AI to auto-caption my dataset?',
        answer:
          'No — and we’re upfront about that! Dataset & LoRA Prep Studio is a fast, 100% private local framing, aspect-bucketing, caption-editing, QA-checking, and ZIP packaging studio. Your private reference photos and captions never leave your device.',
      },
      {
        question: 'How do matching .txt caption files pair with my images?',
        answer:
          'Select or drag your images and .txt files together (or drop .txt files afterward). Any file with the same base name — like portrait_01.jpg and portrait_01.txt — pairs up automatically so you can edit tags as chips and export clean numbered pairs.',
      },
      {
        question: 'What is the difference between paired .txt files and metadata.jsonl?',
        answer:
          'Trainers like Kohya_ss and OneTrainer read matching 0001.png + 0001.txt sidecar files, while HuggingFace Diffusers / ImageFolder scripts read metadata.jsonl. By default, PigTure includes both inside your ZIP so you are ready for either workflow.',
      },
    ],
    relatedSlugs: ['crop-rotate', 'resize', 'convert', 'slice-export'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'metadata-scrubber',
    name: 'Peek & Wipe Hidden Photo Info (EXIF & GPS Scrubber)',
    shortName: 'Wipe Hidden Info',
    category: 'Cut Out, Erase & Privacy',
    badge: 'Lossless EXIF Wipe',
    accentColor: '#57CC99',
    pigVariant: 'metadata-scrubber',
    title: 'Free EXIF & GPS Metadata Remover Online — Wipe Hidden Photo Location & Camera Info (100% Private)',
    description:
      'Peek inside your photos to see hidden GPS coordinates, phone/camera models, timestamps, and secret comments — then wipe them 100% losslessly in 1 click for JPEG, PNG, and WebP right in your browser with zero uploads.',
    tagline:
      'See if your photo is secretly sharing your GPS location, phone model, or hidden notes — and wipe every trace 100% losslessly without re-encoding pixels.',
    comicTip:
      'Oink! Before posting pics online or selling stuff, drop them here — I’ll sniff out hidden GPS pins and scrub them away without losing a single pixel of quality!',
    quickAnswer:
      'PigTure Perfect Wipe Hidden Info (Local EXIF & Metadata Scrubber) inspects and losslessly strips hidden metadata from JPEG, PNG, and WebP photos 100% privately inside your browser with zero uploads. It reads exact GPS latitude/longitude (converting EXIF DMS rationals to decimal), camera/phone make & model, lens details, timestamps, XMP XML packets, Photoshop/IPTC fields, JPEG COM comments, PNG tEXt/iTXt/zTXt/eXIf/tIME chunks, WebP EXIF/XMP chunks, and hidden trailing bytes — then strips them byte-for-byte without re-compressing your image (with an automatic upright-bake option if a rotated EXIF Orientation tag is detected) and runs a post-scrub re-parse check confirming 0 hidden privacy tags remain.',
    howToSteps: [
      {
        name: 'Drop one photo or a whole batch (or try the GPS sample)',
        text: 'Pick JPEG, PNG, or WebP images from your device, or click "Try Sample Photo with Hidden GPS" to see real hidden metadata right away.',
      },
      {
        name: 'Check the privacy alert cards',
        text: 'See at a glance if your photo contains exact GPS coordinates, camera/phone details, date & time taken, hidden comments, or extra trailing bytes.',
      },
      {
        name: 'Pick optional color & rotation settings',
        text: 'Keep Color Profile (ICC) checked so colors stay true on every screen, and leave Fix Rotated Phone Photo checked if a sideways EXIF rotation tag is spotted.',
      },
      {
        name: 'Wipe in 1 click & download verified clean pics',
        text: 'Hit Wipe All Hidden Info — PigTure re-checks every byte to verify 0 privacy tags remain, then lets you download one clean photo or a batch ZIP.',
      },
    ],
    specs: [
      {
        label: 'JPEG Lossless Scrubber',
        value: 'Parses & strips APP1 EXIF/GPS/XMP, APP13 IPTC/Photoshop, COM comments, extra APP segments & post-EOI trailing bytes while keeping compressed image scan bytes untouched',
      },
      {
        label: 'PNG & WebP Lossless Scrubbing',
        value: 'PNG strips tEXt/iTXt/zTXt/eXIf/tIME with IEEE CRC-32 validation; WebP strips EXIF/XMP chunks and updates RIFF byte size & VP8X feature flags cleanly',
      },
      {
        label: 'Smart Safeguards',
        value: 'Detects EXIF Orientation ≠ 1 (optional upright-bake), optional keep ICC color profile (APP2/iCCP/ICCP), plus automatic post-scrub re-parse verification',
      },
      {
        label: 'Privacy & Batch Export',
        value: '100% private binary parser on your device (<5 ms/photo, zero uploads) + 1-click JSZip batch download',
      },
    ],
    faqs: [
      {
        question: 'Does wiping EXIF and GPS info lower my photo quality?',
        answer:
          'No! Unless a phone photo needs its sideways EXIF rotation tag baked upright, PigTure removes only the hidden metadata blocks and copies your original JPEG, PNG, or WebP picture bytes untouched — 100% lossless with zero quality loss.',
      },
      {
        question: 'What hidden information can hide inside a normal photo?',
        answer:
          'Phones and cameras often tuck exact GPS coordinates (latitude, longitude, altitude), device brand & model, lens info, camera serial numbers, exact date/time taken, editing software history (XMP/IPTC), hidden text notes, and even trailing bytes appended after the image end.',
      },
      {
        question: 'How do I know the hidden info is really gone?',
        answer:
          'Right after scrubbing, PigTure automatically re-parses the brand-new cleaned file from scratch and displays a green "Verified 0 Hidden Privacy Tags Left" confirmation along with the exact number of bytes removed.',
      },
    ],
    relatedSlugs: ['blur-faces', 'compress', 'document-scanner', 'convert'],
    samplePreset: 'barn-portrait',
  },
  {
    slug: 'document-scanner',
    name: 'Whiteboard & Receipt Scanner (Flatten & Clean Shadows)',
    shortName: 'Whiteboard & Receipt Scan',
    category: 'Resize, Crop & Convert',
    badge: '3× Loupe + Multi-PDF',
    accentColor: '#FFD23F',
    pigVariant: 'document-scanner',
    title: 'Free Online Whiteboard & Receipt Scanner — Flatten Skewed Photos, Remove Shadows & Export Multi-Page PDF',
    description:
      'Turn crooked phone photos of whiteboards, receipts, class notes, and handouts into crisp, flat scans right in your browser! Includes a 3× zoom corner loupe, 1-click auto-find corners, glare/shadow removal, B&W receipt mode, and multi-page PDF export.',
    tagline:
      'Flatten crooked whiteboards, receipts, and homework with a 3× corner zoom loupe, wipe away ugly shadows while keeping colorful markers vivid, and save a multi-page PDF.',
    comicTip:
      'Oink! Drag any yellow corner pin to pop open the 3× Zoom Magnifier Loupe — then switch to Whiteboard Clean or Crisp Receipt B&W and stack pages into one tidy PDF!',
    quickAnswer:
      'PigTure Perfect Whiteboard & Receipt Scanner transforms angled phone photos of whiteboards, receipts, worksheets, and book pages into flat, shadow-free scans 100% privately inside your browser with zero uploads. Click Auto-Find Corners or fine-tune the 4 pins with a floating 3× Zoom Magnifier Loupe, pick Auto true-aspect sizing or paper presets (A4, US Letter, Long Receipt, Whiteboard 16:9, Business Card), clean lighting with 4 modes (Whiteboard Clean illumination division that keeps colored markers vivid, Crisp Receipt B&W via integral-image Bradley adaptive thresholding, Magic Color, or Original), and stack multiple scans into one combined multi-page PDF.',
    howToSteps: [
      {
        name: 'Drop a crooked whiteboard or receipt photo (or try a sample)',
        text: 'Upload any angled photo from your phone or click Try Whiteboard Sample or Try Receipt Sample to test instantly.',
      },
      {
        name: 'Line up the 4 corners with the 3× Zoom Loupe',
        text: 'Tap Auto-Find Corners for a quick head start, then drag the TL, TR, BR, and BL pins — a floating 3× Zoom Magnifier Loupe appears so you can place corners with pinpoint accuracy.',
      },
      {
        name: 'Pick a scan look & page shape',
        text: 'Choose Whiteboard Clean (erases glare & shadows while keeping dry-erase markers colorful), Crisp Receipt B&W (razor-sharp black text on white), Magic Color, or Original, plus Auto or A4/Letter/Receipt shape.',
      },
      {
        name: 'Save PNG or build a multi-page PDF',
        text: 'Click Save PNG or Save PDF for a single page, or tap Add Page to PDF to scan several pages, reorder them, and export one combined PDF.',
      },
    ],
    specs: [
      {
        label: 'Precision Flattening',
        value: 'Projective homography deskewing with true quadrilateral aspect estimation + Auto, A4, US Letter, Long Receipt, Whiteboard 16:9 & Business Card presets',
      },
      {
        label: 'Smart Corner Tools',
        value: 'Floating 3× Zoom Magnifier Loupe while dragging pins + optional 1-click Auto-Find Corners (downscaled border-contrast Otsu & Sobel quad finder)',
      },
      {
        label: '4 Scan Cleanup Engines',
        value: 'Whiteboard Clean (large-radius box-filter illumination division keeping marker hues vivid), Crisp Receipt B&W (integral-image Bradley local adaptive thresholding), Magic Color & Original Color',
      },
      {
        label: 'Multi-Page Export',
        value: 'Stack, reorder, and delete scanned pages locally + export PNG, batch ZIP, or combined multi-page PDF (jsPDF) with zero uploads',
      },
    ],
    faqs: [
      {
        question: 'How does Whiteboard Clean remove shadows without erasing colored markers?',
        answer:
          'Whiteboard Clean estimates the smooth background lighting and glare across the board using a large-radius illumination filter and divides each color channel against it. Gray shadows and yellow room lighting become spotless white while blue, red, green, and black dry-erase markers stay vibrant and legible.',
      },
      {
        question: 'Why does Crisp Receipt B&W work so well on crumpled or shadowed receipts?',
        answer:
          'Instead of using one global brightness cutoff that turns shadowed corners completely black, Crisp Receipt B&W uses integral-image Bradley local adaptive thresholding — comparing every pixel against its nearby neighborhood so faint thermal print stays sharp on pure white paper.',
      },
      {
        question: 'Can I scan 5 receipts or whiteboard boards into a single PDF file?',
        answer:
          'Yes! After cleaning your first page, click "Add Page to PDF", then click "Load Another Photo" to scan the next page and add it too. Reorder pages anytime with the arrow buttons and hit "Export Combined PDF" to download one multi-page PDF.',
      },
    ],
    relatedSlugs: ['perspective-transform', 'crop-rotate', 'compress', 'metadata-scrubber'],
    samplePreset: 'tilted-document',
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
