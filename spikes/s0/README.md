# RFE-CAP-S0 spike

Principle: we do not build capability-discovery infrastructure on assumed upstream functionality.
Establish ground truth, measure existing repository intelligence, identify real discovery failures,
then implement only what is missing.

Status: manifests are DRAFT. The runner refuses them until they are frozen.
- ground-truth/expected-results.yml: expected results (drafted before any search)
- ground-truth/thresholds.yml: pre-registered thresholds
- Fixture app: expense_pro, branch spike/rfe-cap-s0-ground-truth (throwaway, not for merge)
- Base app: expense_pro, main (REAL-* queries run here only)
