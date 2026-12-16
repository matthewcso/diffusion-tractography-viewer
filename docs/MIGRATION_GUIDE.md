# Move an existing research repo to the current layout

## 1. Freeze the originals and check data boundaries

Inventory the repository, its data dependencies, and its canonical manuscript. Keep raw clinical material in the restricted environment. Confirm that governed study inputs have passed the existing identifier and disclosure checks. Record the original manuscript SHA-256 before creating a working copy.

Then establish the manuscript mode, because it decides whether any Word scripting is installed:

- **Word (`.docx`) manuscript found or supplied.** Use **--original /path/to/Original.docx** to initialize both manuscript copies (or let the scaffold discover the `.docx` already in the repo). If the project knows the figure and table layout, supply **--layout layout.json**. Verify that the initial tracked working copy and original have the same SHA-256.
- **No manuscript yet.** Run the scaffold with no manuscript argument. It creates a blank placeholder **manuscript.docx** in **manuscript/original_manuscript/** and initializes the identical tracked working copy and bindings, so the author can start writing in Word immediately.
- **PDF or other unsupported manuscript (TeX, Markdown, ODT, ...).** None of the Word updating scripting applies. Pass it with **--original /path/to/manuscript.pdf** (or let the scaffold discover it in the repo): the scaffold places it in **manuscript/original_manuscript/**, moves an in-repo copy there and rewires exact path references in the generating code to the new location, and installs no Word pipeline, Stage 09/09b entry points, bindings, or Word-only requirements. Keep the generating code in numbered stages at the root, with its manuscript output at the canonical path, and let it own rebuilds.

## 2. Install the scaffold alongside the existing code

Run **python init_compliant_repo.py /path/to/repo** from the built package, with the manuscript argument from step 1 if any. This adds the missing guide, scripts, privacy utilities, tests, and manuscript folders. Existing files are preserved unless **--force** is explicitly passed (a manuscript is never overwritten). Bring prior root commands forward only after comparing their behavior. The scaffold's Stage 00 is a study-specific starter.

## 3. Connect the analysis

Keep existing, tested estimators and assumptions. Move outputs into the repo's intermediate and final areas and add an artifact manifest with stable names for manuscript statistics and assets. Verify denominator and follow-up definitions before binding numbers. Complete disclosure tests and the applicable observational or trial reporting checklist.

## 4. Establish the two Word workflows (Word manuscripts only)

Skip this step entirely for a PDF or other unsupported manuscript: there is no Word pipeline to configure, and the reorganized generating code rebuilds the manuscript directly.

Run Stage 09 `sync` on the existing DOCX in `manuscript/tracked_manuscript/`. Run the deterministic `audit` after the refresh. In the review DOCX, apply verified numeric corrections first and anchor Word comments to the corrected values. Record each original value and the source for its replacement. Use comments to identify unresolved values. Subsequent reruns use the working manuscript. Run binding or editorial review only when separately requested. Configure an explicit mapping to current published files and authored captions for any separately submitted figures and tables. Run the same asset exporter in Stage 09 and Stage 09b. If a separate Word title page is supplied, place the author copy under `manuscript/original_manuscript/`. Verify that Stage 09 refreshes the editable title page’s present body and abstract word counts and its figures, tables, and supplemental counts. Check that changed word counts carry Word comments with their previous values. Verify the individual DOCX files and `all_figures_tables.docx` against the working manuscript and analysis results. The numeric watcher runs without a model.

## 5. Verify the migration

Run the test suite, verify the original manuscript hash, and review disclosure controls for the study's data producers. For a Word manuscript, also open representative DOCX exports in Word, check an edited working copy with newly added prose and a citation, and confirm that a second numeric refresh against the same artifacts leaves the Word bytes unchanged. For a non-Word manuscript, rebuild it once through its reorganized generating code and confirm the output lands at the canonical path.

