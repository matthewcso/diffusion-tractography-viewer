# Word editorial review

Word manuscripts only (including the blank placeholder). For a PDF or other unsupported manuscript, no Word updating scripting applies and this toolkit is not installed; the generating code owns the manuscript.

The editorial workflow is separate from numeric refresh. Use it for proposed prose or caption revisions after updated numerical results are in the working manuscript. It writes a new review DOCX and leaves the working copy unchanged.

1. Read the current manuscript from **manuscript/tracked_manuscript/**. A reviewer can work from the editorial packet or a local JSON proposal file.
2. Pass the human editor’s name with **--author** or use the name recorded by Word. The editor writes native **w:ins** and **w:del** revisions. Keep the original run styling, text around each suggestion, and live citation controls.
3. Reject stale or ambiguous anchors. Keep existing revision and citation markup. Use exact short spans in the author's prose so review can be performed directly in Word.
4. Keep tables, figures, and numeric bindings under the numeric and export workflows. They do not get editorial revision markup. A caption text proposal may be tracked in the review copy.
5. Verify that edits have human attribution, the original is unchanged, and assets and captions shown to collaborators come from the active manuscript.

Run **python 09_sync_manuscript_word.py review --help** in a scaffolded repo. The imaging repo also exposes **python -m docs.word_pipeline review**. See [the Word workflow](../word_pipeline/README.md).

