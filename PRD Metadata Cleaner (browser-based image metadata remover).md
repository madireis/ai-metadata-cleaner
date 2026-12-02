# PRD: Metadata Cleaner

**Version:** 1.0 · **Status:** Draft · **Type:** Web app (client-side)

## 1. Summary

Metadata Cleaner is a free web tool that removes hidden data from image files before people share them. It strips EXIF (camera, timestamps, GPS), XMP, IPTC, C2PA content credentials, and AI-generator data such as Stable Diffusion prompts. All processing happens in the browser, so images are never uploaded.

## 2. Problem

Photos and AI-generated images carry invisible data. A vacation photo can reveal a home address through GPS coordinates. Camera serial numbers can link photos to one person across services. AI images can embed prompts, seeds, model hashes and provenance credentials. Existing tools either upload files to a server (a privacy risk), require installation, or handle only traditional EXIF and ignore AI-specific data.

## 3. Goals and non-goals

**Goals**

- Remove all common metadata types from JPG, PNG, WebP and AVIF in one action.
- Process entirely on-device with no network upload of images.
- Show the user exactly what was found and verify that it is gone.
- Work on desktop and mobile with no account.

**Non-goals (v1)**

- Video, PDF, RAW or Office file cleaning.
- Accounts, billing, usage tiers, API or MCP access.
- Removing invisible pixel-level watermarks (for example SynthID) or guaranteeing any outcome on a third-party platform.
- Editing or adding metadata.

## 4. Users and use cases

| User | Need |
| --- | --- |
| Privacy-conscious sharer | Remove GPS and device info from photos before posting |
| AI artist / creator | Remove prompts, seeds and generator tags from outputs before publishing |
| Social media manager | Clean batches of images before scheduling posts |
| Print-on-demand seller | Strip metadata from artwork before uploading to marketplaces |
| Journalist / activist | Remove identifying data from images without trusting a server |

## 5. User stories

1. As a user, I can drop, pick or paste one or more images so that I can clean them quickly.
2. As a user, I can see what metadata was in my original so that I understand what I was exposing.
3. As a user, I can download the cleaned file so that I can share it safely.
4. As a user, I can choose to keep my original pixels untouched so that image quality is not affected.
5. As a user, I can optionally change the image fingerprint so that copies are harder to match by reverse image search.
6. As a user, I get a clear message when a file is unsupported or too large so that I know what to do next.

## 6. Functional requirements

### 6.1 Input

- **FR-1** Accept `image/jpeg`, `image/png`, `image/webp`, `image/avif` via drag and drop, file picker (multi-select) and clipboard paste.
- **FR-2** Reject other types and files over 10 MB with an inline error naming the file and the reason. Other files in the batch continue.
- **FR-3** The drop zone is keyboard accessible (Enter and Space open the picker).

### 6.2 Cleaning modes

- **FR-4 Redraw image (default).** Decode the image, draw it to a canvas, and re-encode. This discards all metadata.
  - Output format: JPEG stays JPEG, PNG stays PNG, WebP and AVIF output as WebP.
  - JPEG/WebP quality starts at 0.95 and steps down in 0.1 increments until the file is 5 MB or smaller (minimum 0.5). PNG is lossless.
- **FR-5 Fingerprint change (option, on by default in Redraw).** Apply a random scale of up to about 0.5%, a rotation under 0.25 degrees, and low-amplitude noise (plus or minus 1 per channel) before encoding. Changes must not be visible to the eye.
- **FR-6 Preserve original quality.** Remove metadata at the byte level with no re-encode, so pixel data is bit-identical.
  - JPEG: remove APP1 (EXIF, XMP), APP3 to APP15 (including APP11 C2PA/JUMBF and APP13 IPTC) and COM segments. Keep APP0 (JFIF) and APP2 (ICC profile).
  - PNG: remove `tEXt`, `iTXt`, `zTXt`, `eXIf`, `caBX`, `tIME` chunks.
  - WebP: remove `EXIF`, ` XMP  ` and `C2PA` chunks, fix the RIFF size and clear the EXIF and XMP flags in `VP8X`.
  - AVIF is not supported in this mode. The app falls back to Redraw and tells the user.
- **FR-7** The fingerprint option is hidden when Preserve mode is selected.

### 6.3 Metadata detection and verification

- **FR-8** Before cleaning, scan the original and list what was found: EXIF, XMP, IPTC/Photoshop, C2PA/JUMBF, JPEG comments, PNG text chunks (labelled by keyword), and unknown application segments.
- **FR-9** Recognise AI-generator data: PNG keyword `parameters` is reported as Stable Diffusion parameters, and `prompt` or `workflow` as ComfyUI.
- **FR-10** After cleaning, re-scan the output file using the same scanner and show the result. The state is either "Verified clean" or a list of what remains.
- **FR-11** Display the two lists side by side (found in original, and verified result). Stack them on screens narrower than 560 px.

### 6.4 Output

- **FR-12** Each processed file shows a thumbnail, original name, size before and after, whether it was redrawn or kept original pixels, and a download button.
- **FR-13** Download filename is `<original-name>-clean.<ext>`.
- **FR-14** Results are listed newest first.
- **FR-15 (v1.1)** Download all as a zip for batches.

### 6.5 Messaging

- **FR-16** A persistent note states what the tool cannot do: it cannot remove invisible pixel watermarks, cannot control platform or detector classification, and gives no guarantee of outcome.
- **FR-17** All user-facing text is rendered with `textContent` (no HTML injection from filenames or metadata values).

## 7. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Privacy | No network requests carrying image data. No third-party analytics scripts in v1. |
| Performance | A 10 MB image is processed in under 3 seconds on a mid-range phone. UI stays responsive (move heavy work to a Web Worker in v1.1). |
| Compatibility | Latest two versions of Chrome, Safari, Firefox and Edge, on desktop and mobile. |
| Accessibility | WCAG 2.1 AA: visible focus, keyboard operation, sufficient contrast in light and dark themes, respects reduced motion. |
| Responsiveness | Usable from 320 px width. Respects safe-area insets on notched phones. |
| Theming | Light and dark colors from design tokens, following the system setting. |
| Hosting | Static single-page site, deployable to any static host or CDN. |

## 8. Design requirements

- Tool first: the drop zone is the first interactive element and sits above the fold on mobile.
- The before and after metadata ledger is the signature element. Left column is red-tinted with struck-through entries, right column is green-tinted and ends in a clear "Verified clean" state.
- Two-family type system: a readable sans for UI, a monospace for metadata entries.
- One accent color (deep teal in light mode, brighter teal in dark mode). No decorative gradients.
- Copy is plain and specific. Errors state what went wrong and how to fix it, with no apology.

## 9. Technical approach

- **Stack:** Vanilla HTML, CSS and JavaScript in one file for v1. Move to Vite and TypeScript when adding a worker, zip export and tests.
- **Decode and encode:** `createImageBitmap`, `OffscreenCanvas` or canvas, and `canvas.toBlob`.
- **Byte parsers:** Small, dependency-free parsers for JPEG segments, PNG chunks and WebP RIFF chunks (see FR-6).
- **Scanner:** One shared function used for both the original and the output, so verification tests the real result.
- **Known limits:** Browsers cannot encode AVIF from canvas, which is why AVIF is saved as WebP. EXIF contents are not parsed, so GPS presence is reported as "possibly GPS". An optional EXIF reader library can add field-level detail in v1.1.
- **Security:** Never use `innerHTML` with file-derived strings. Revoke object URLs when results are cleared.

## 10. Success metrics

| Metric | Target |
| --- | --- |
| Cleaned output with zero detected metadata (scanner pass rate) | 100% on test suite |
| Visible quality regression in Redraw mode (blind review of test set) | None noticed |
| Median time from drop to download button | Under 3 seconds |
| Completion rate (users who drop a file and download) | Above 70% |
| Support reports of leaked metadata | 0 |

## 11. Test plan

- **Fixtures:** Phone JPEG with GPS, DSLR JPEG with XMP and IPTC, Photoshop export with edit history, Firefly or Adobe image with C2PA, Automatic1111 PNG, ComfyUI PNG, WebP with EXIF, AVIF, a clean file, and a corrupt file.
- **Per fixture:** Run both modes and compare the scanner output and an independent tool (such as exiftool) before and after.
- **Preserve mode:** Verify the decoded pixels are identical to the original.
- **Edge cases:** Files at exactly 10 MB, very large dimensions, EXIF orientation, transparency in PNG, animated WebP, progressive JPEG, multi-select of 20 files.
- **Manual:** Test on iOS Safari, Android Chrome, and in-app browsers (Instagram, TikTok), where downloads may be blocked.

## 12. Risks and open questions

| Risk | Mitigation |
| --- | --- |
| Users expect the tool to defeat AI detectors or platform labels | Clear "what it cannot do" note. Position as a privacy tool, not a detection-evasion guarantee. |
| Redraw changes color profile or orientation | Preserve ICC where possible, apply EXIF orientation before redraw, and test wide-gamut images. |
| In-app browsers block file downloads | Detect webviews and show an "Open in your browser" banner. |
| Platform policies on AI disclosure | Review terms and avoid marketing language that encourages concealing AI origin where disclosure is required. |

**Open questions**

1. Should fingerprint change default to on or off?
2. Do we want a "cleaning report" the user can copy or save?
3. Do we add paid features later (batch size, server-side video and PDF), and how does that change the privacy promise?

## 13. Milestones

| Phase | Scope |
| --- | --- |
| **v1.0** | Core tool: JPG, PNG and WebP, both modes, scanner and verification, light and dark themes, disclaimer |
| **v1.1** | Zip download, Web Worker, EXIF field-level report with GPS detection, EXIF orientation handling |
| **v1.2** | Landing page content: FAQ, how it works, what it removes, SEO and structured data |
| **v2.0** | Optional accounts, higher batch limits, and server-side video and PDF cleaning as a clearly separate flow |
