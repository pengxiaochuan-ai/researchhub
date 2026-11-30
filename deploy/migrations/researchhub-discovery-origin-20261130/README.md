# O01/H07 + opportunity origin: exact production migration

Single-use reviewed change for the independent researchhub database. No startup DDL.

- `001-discovery-origin.sql`: strict first install, role-mapped only to researchhub_demo_app.
- `manifest.json`: source/rendered hashes, before/after catalog fingerprint and production baseline.
- `migration.mjs`: guarded transaction; default predict rolls back, apply requires mode and exact after fingerprint.
- `run-production.py`: root operator bound to the reviewed baseline, with dual locks, private pg_dump/config backup, immutable attempt receipt, and old-image schema/config compatibility restart.

Run only through the approved cloud command for this release. A prior attempt directory requires read-only reconciliation; do not replay DDL. Never restore the old fingerprint after a committed schema change. New business data and schema remain when rolling application images back. Preserve existing AI/mail/worker settings. Secrets and dump contents stay on the server, never in this repository or logs.

Prediction run46421574138 succeeded with rollback; before895dadbcc49134d4fde59ddaacedf242, after063c4645c92a84fc68b240a12d49c4a8. Production apply and business verification are still pending at this commit.
