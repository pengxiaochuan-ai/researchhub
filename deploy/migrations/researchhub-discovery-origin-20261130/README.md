# O01/H07 + opportunity origin: exact production migration

Single-use reviewed change for the independent researchhub database. No startup DDL.

- `001-discovery-origin.sql`: strict first install, role-mapped only to researchhub_demo_app.
- `manifest.json`: source/rendered hashes, before/after catalog fingerprint and production baseline.
- `migration.mjs`: guarded transaction; default predict rolls back, apply requires mode and exact after fingerprint.
- `run-production.py`: root operator bound to the reviewed baseline, with dual locks, private pg_dump/config backup, immutable attempt receipt, and old-image schema/config compatibility restart.

Run only through the approved cloud command for this release. A prior attempt directory requires read-only reconciliation; do not replay DDL. Never restore the old fingerprint after a committed schema change. New business data and schema remain when rolling application images back. Preserve existing AI/mail/worker settings. Secrets and dump contents stay on the server, never in this repository or logs.

Prediction run46421574138 succeeded with rollback; before895dadbcc49134d4fde59ddaacedf242, after063c4645c92a84fc68b240a12d49c4a8. Production apply and business verification are still pending at this commit.

First apply46430968587 stopped in backup before frontend pause or DDL: host pg_dump13.23 versus server18.3. Read-only reconciliation46431827865 confirmed no schema/column, old fingerprint, zero-byte backup and no database-attempt. Preserve original directory. The reviewed second operator uses fixed -v2 directory only after exact old-attempt and live catalog checks, with an immutable official PG18 amd64 client plus offline full archive readability checks. This is explicit recovery of a proven pre-DDL failure, never an automatic replay of uncertain DDL.

Client source: https://www.postgresql.org/docs/18/app-pgdump.html and Docker official library/postgres 18.3-alpine, linux/amd64 manifest sha256:1b13c640ae11f2f165d1e89667e5862b0017baf4c80fec2fb7377d86319859ba, resolved by CI46433107691.

Final backup client: reuse verified resident image configId sha256:4ea77c7055dec6a632156aa2cd9f1abaaedeba5f812f104f4e9e1ac37363469b (pg_dump18.7), byte-identity matched to official postgres:18.7-alpine3.24 linux/amd64 manifest postgres@sha256:68e33adb18d9962952f00d5e3b8644305e10e375f98dd652bf6ee6a1836314ba by CI46435133881. No pull, tag, database service or host-client replacement; absent/changed image stops before backup or DDL. The earlier18.3 prefetch failed without database changes and is superseded by this verified resident client.
