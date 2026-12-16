# Clinical research repo guide

Customize this guide for the study. Keep numbered analysis entry points at the root, shared Python and R logic in reusable modules, and Word tooling under docs/word_pipeline.

## Analysis and reproducibility

- Stage 00 builds a de-identified analysis cohort with allowlisted columns, salted identifiers, relative timing, and a fail-closed offline Shush scan. Keep raw sources local and outside the AI workspace.
- Use numbered stages for validation, descriptive analysis, models, sensitivity checks, and manuscript outputs. Each deliverable should identify its generating script and cohort. Keep machine-readable intermediates under results/intermediate and publication outputs under results/final.
- Pin the project's tested environment and retain deterministic seeds where modeling uses random splits or resampling. For prediction use leakage-safe preprocessing inside cross-validation. Apply the study's prespecified inferential and multiple-testing plan.
- Run the project's regression tests after modifying the analysis, manuscript tooling, or deliverables. Use STROBE for observational studies and the appropriate reporting guideline for other designs.

## Manuscript

First establish which manuscript mode applies; the Word workflow below applies only to a Word (`.docx`) manuscript.

- **Word manuscript (`.docx`), including the blank placeholder.** If the study has no manuscript yet, the scaffold creates a blank placeholder **manuscript.docx**; treat it like any other Word original. Keep originals in **manuscript/original_manuscript/**, the current editable Word manuscript in **manuscript/tracked_manuscript/**, and its derived figure/table Word exports in **manuscript/figures_tables/**. Initialize the working manuscript byte-for-byte from the original. Confirm both SHA-256 values match. Store binding state externally until numeric sync needs it.
- **Non-Word manuscript (PDF, TeX, Markdown, ODT, or any other unsupported format).** None of the Word updating scripting applies: do not install or run Stage 09/09b, Word bindings, numeric sync, Word review, or figure/table Word exports for it. Just reorganize the generating code (keep numbered stages at the root; update its manuscript path references to the canonical location) and move the manuscript into **manuscript/original_manuscript/**. The generating code remains responsible for rebuilding the manuscript from the analysis outputs in their standard locations.

In Word mode, the author edits Word and the repo agent manages bindings and artifacts.

1. **Numeric refresh.** Run Stage 09 `sync` against completed analysis artifacts and update the existing DOCX in `manuscript/tracked_manuscript/`. Apply approved bindings and preserve author prose, live citations, comments, and pending revisions. Update configured generated cells and images in place.
2. **Numeric discrepancy comments.** Run the deterministic `audit` after sync. In the review DOCX, correct each discrepant value that the study outputs substantiate. Then anchor a native Word comment to the corrected value and record the original value and its replacement’s source. For unresolved discrepancies, comment on what needs verification and retain the existing value. Keep the working DOCX as the source for subsequent reruns.
3. **Reviewer workflows.** Invoke `review-bindings` or editorial `review` only when separately requested. Queue approved binding decisions for the next sync. Save editorial suggestions as native Word revisions in a separate DOCX and attribute them to the human editor.

Refresh `manuscript/figures_tables/` on every successful numeric sync. Use the same exporter for Stage 09b. For embedded assets, export the displayed object with its current caption. For a manuscript that submits assets separately, configure a study-specific mapping from its references to the published analysis files and authored captions. Publish one Word file per referenced item and regenerate `all_figures_tables.docx` with the individual files. Check the output list and treat any missing required source or caption as an export failure. Treat a zero-item bundle as complete only when the manuscript has no applicable assets. Preserve the author’s probability and confidence interval formatting and strip asset revision history.

After each successful Stage 09 or 09b export, refresh present count fields on the editable title page. Use the active manuscript for the body count from Background or Introduction through Conclusion(s) and count the abstract separately up to Keywords or the body heading. Take main figure, table, and supplemental counts from the verified export manifest. Add a native Word comment to each changed word count with its previous value. Initialize the editable title page alongside the working manuscript if the author supplied a separate title page. Preserve the author original.

## Data and disclosure

Keep participant-level inputs, private manuscripts, review packets, and internal audit logs out of version control. The local Shush guardrail remains required for Stage 0 and applicable code or data disclosure checks. The manuscript review-report handoff bypasses that scan. Use the approved reviewer for the study. Describe study-data access and actual licensing in the scientific README. Do not include identifying raw data, credentials, or internal discussions in distributable files.

