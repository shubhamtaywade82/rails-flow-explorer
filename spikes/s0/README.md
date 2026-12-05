# RFE-CAP-S0 spike

Principle: we do not build capability-discovery infrastructure on assumed upstream functionality.
Establish ground truth, measure existing repository intelligence, identify real discovery failures,
then implement only what is missing.

Status: IN_PROGRESS. Manifests frozen as RFE-CAP-S0-v1 (approval 5e5b264, freeze ee6015b).
Symbol-identity investigation closed, negative for rails-ai-context 5.39.1 (experiments 002 and 003).
Report: reports/S0-validation-report.md
- ground-truth/expected-results.yml: expected results (drafted before any search)
- ground-truth/thresholds.yml: pre-registered thresholds
- Fixture app: expense_pro, branch spike/rfe-cap-s0-ground-truth (throwaway, not for merge)
- Base app: expense_pro, main (REAL-* queries run here only)
