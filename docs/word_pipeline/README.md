# Manuscript maintenance

Word manuscripts only, including the blank placeholder `manuscript.docx` created when a repo has no manuscript yet. If the manuscript is a PDF or another unsupported format, none of this pipeline applies or is installed: the manuscript lives in `manuscript/original_manuscript/` and its generating code owns rebuilds.

The author edits one working DOCX in Word. The repo has separate commands for updating results and proposing editorial changes.

| Location | Contents |
| --- | --- |
| manuscript/original_manuscript/ | The immutable author copy |
| manuscript/tracked_manuscript/ | The current Word manuscript and any separately named review copies |
| manuscript/figures_tables/ | One DOCX per figure or table in the current manuscript and all_figures_tables.docx |

## Initialize the working copy

Install the Word dependency with **python -m pip install -r docs/word_pipeline/requirements.txt**. Run the following commands from the repo root. Supply a human name with **--author** if Word has no human author metadata.

~~~bash
python 09_sync_manuscript_word.py init --source manuscript/original_manuscript/Original.docx --document manuscript/tracked_manuscript/Working.docx --bindings docs/word_pipeline/bindings/Working.json --layout layout.json
python 09_sync_manuscript_word.py verify --source manuscript/original_manuscript/Original.docx --document manuscript/tracked_manuscript/Working.docx --bindings docs/word_pipeline/bindings/Working.json
~~~

Initialization writes the bindings externally. Use `verify` at initialization to confirm that the original and working DOCX have the same SHA-256. Use `sync --check` to verify later numeric reruns. The pipeline can generate standalone asset copies at initialization without changing either manuscript. Figures and tables are zero-indexed in the layout, which connects existing objects to the analysis exporter.

~~~json
{
  "figures": {"scan_timing": 0},
  "tables": {"baseline": 0},
  "references_at_end": true
}
~~~

Use **references_at_end** only when the References heading starts the final section. An optional **source_sha256** lets a layout reject a different source document. New layouts should be checked against the actual manuscript.

## 1. Refresh numeric results

Publish a JSON artifact manifest from the analysis. Provide the final values and use descriptive metric names. Identify table rows by their leading key columns. Each external table source should be a DOCX with one table. Image replacement uses embedded PNGs.

~~~json
{
  "values": {"primary.scan_count": 1021, "primary.day1_pct": 92.3},
  "metric_descriptions": {
    "primary.scan_count": "Number of eligible scans in the primary cohort from Day 1 to the analysis cutoff."
  },
  "figures": {"scan_timing": "figures/scan_timing.png"},
  "tables": {"baseline": {"file": "tables/baseline.docx", "key_columns": 1}}
}
~~~

Save and close Word before refreshing. Each Stage 09 rerun applies saved bindings directly to the existing DOCX under `manuscript/tracked_manuscript/`. It preserves author edits, pending revisions, comments, paragraph and table formatting, and live Word citation controls. It leaves unbound numbers and changed or duplicated anchors for review. It updates generated cells or images where the configured asset matches the manuscript and exports the current figures and tables with their current captions. Values change directly, with human editor metadata and without generated Word revision history in the assets.

~~~bash
python 09_sync_manuscript_word.py sync --document manuscript/tracked_manuscript/Working.docx --bindings docs/word_pipeline/bindings/Working.json --artifacts results/word_artifacts.json
~~~

**--check** verifies existing numeric updates without writing files or calling a reviewer. **python -m docs.word_pipeline.watch docs/word_pipeline/watch.example.json** can run the configured numeric refresh after Word closes or the final analysis manifest changes. The watcher retries unsuccessful runs after a short delay and supports **--once** for verification.

## 2. Audit numbers and save Word comments

Run `audit` after sync to list unbound numbers and bound numbers that appear incorrect. Apply each verified numeric correction in the review DOCX first. Anchor a native Word comment to the corrected value with the original value and the analysis source for the replacement. When the audit cannot establish the replacement, retain the displayed value and comment on what needs verification. `--commented-output` can generate the initial review copy and flagged spans. Use the working DOCX for subsequent numeric reruns.

Invoke `review-bindings` or editorial `review` only when separately requested. Binding review queues approved bindings for the next sync. Editorial review writes native Accept/Reject suggestions to a separate Word copy. Both workflows preserve live citation controls.

~~~bash
python 09_sync_manuscript_word.py audit --document manuscript/tracked_manuscript/Working.docx --bindings docs/word_pipeline/bindings/Working.json --artifacts results/word_artifacts.json --commented-output manuscript/tracked_manuscript/Working_COMMENTED.docx --author "Human Editor"
python 09_sync_manuscript_word.py review-bindings --document manuscript/tracked_manuscript/Working.docx --bindings docs/word_pipeline/bindings/Working.json --artifacts results/word_artifacts.json --provider opencode
python 09_sync_manuscript_word.py review --document manuscript/tracked_manuscript/Working.docx --output manuscript/tracked_manuscript/Working_REVIEW.docx --author "Human Editor" --provider antigravity
~~~

Supported providers are **codex**, **opencode**, and **antigravity**. Install and authenticate the respective **codex**, **opencode**, or **agy** CLI beforehand. **--model** passes a configured model identifier to the selected CLI. **--reviewer** or **WORD_PIPELINE_REVIEWER** accepts a custom JSON argument array. The reviewer receives the review packet over stdin and returns structured JSON. The review-report handoff bypasses Shush. Dataset generation and code disclosure checks stay under the repo's separate privacy rules.

## Title page counts

If the study provides a separate `TITLE_PAGE.docx` or `Title Page_TRACKED.docx`, Stage 09 and Stage 09b refresh its editable copy in `manuscript/tracked_manuscript/`. They update existing word-count and asset-count fields after export. The body count covers Background or Introduction through Conclusion(s). The abstract count ends before Keywords or the start of the body. Main figures and tables are counted separately from supplemental items using the verified export manifest. Each changed word count receives a native Word comment with its previous value.

## Figure and table exports

The portable exporter reads the active Word manuscript and packages its embedded objects with their current captions and page geometry. If the manuscript references separately submitted figures or tables, configure the study adapter to map those references to current published analysis files and authored captions. Connect the same exporter to numeric sync and Stage 09b. Verify one Word file per selected asset and `all_figures_tables.docx`. A referenced asset or caption that cannot be found is an export failure. Stage 09b regenerates the bundle from saved results and the working manuscript.

~~~bash
python 09b_build_manuscript_included.py --manuscript manuscript/tracked_manuscript/Working.docx
~~~

