# Manuscript maintenance instructions

These instructions apply only to Word (`.docx`) manuscripts, including the blank placeholder. A PDF or other unsupported manuscript has no Word workflow: keep it in `manuscript/original_manuscript/` and leave rebuilds to its generating code.

Authors edit the working Word copy. Keep the original file byte-for-byte intact.

Run every Stage 09 numeric sync on the existing working DOCX in `manuscript/tracked_manuscript/`. Apply saved bindings and refresh figure and table exports while preserving live citations, existing comments, and pending revisions. Run the deterministic `audit` after sync. Apply verified numeric corrections in the review DOCX before adding the corresponding Word comments.

The separate review commands can use Codex, OpenCode, Antigravity, or a custom reviewer. Review packets may be sent directly to the configured reviewer. Keep the established study-data and code disclosure checks in their own workflow. Use the analysis to confirm the intended cohort, window, modality, units, denominator, and model. Add a result to the producer if the study reports a quantity without a matching key.

Queue approved numeric bindings for the next sync. Create editorial prose suggestions only in a new Word review copy. Attribute these suggestions to the human editor, preserve active citation controls, and keep asset history disabled. Refresh `manuscript/figures_tables/` from the working manuscript on every successful numeric sync. Use the same exporter in Stage 09b. For separate submission assets, use the study’s explicit reference-to-file mapping and available authored captions. Verify the individual files and combined Word document. Report missing referenced sources or captions as a failure.

Use the current study outputs to check the statistic, cohort, denominator, units, and precision. Anchor each comment to the corrected value and record the original value and the analysis source. If the source or comparison is uncertain, retain the existing value and use the comment to state what needs verification. Attribute comments to the human editor. Record any missing anchors in the audit report. Invoke `review-bindings` or editorial `review` only when separately requested.

After successful asset export in Stage 09 or Stage 09b, refresh present word and asset count fields on the editable Word title page. Count the main text from Background or Introduction through Conclusion(s), and the abstract separately before Keywords or the body heading. Use the verified exports to count main and supplemental items. Anchor a Word comment to each changed word count with its prior value. Keep the author title page as a separate reference file.

Verify matching DOCX hashes at initialization. After later reruns, use `sync --check` on the working DOCX and confirm it retained citations, author prose, comments, and revisions.

