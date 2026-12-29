-- Execute in one reviewed transaction before enabling safety event entry.
CREATE TABLE rh_research.subject_safety (
 id text PRIMARY KEY,
 tenant_id text NOT NULL,
 study_id text NOT NULL,
 subject_id text NOT NULL REFERENCES public.subject(id),
 enrollment_id text NOT NULL REFERENCES public.study_enrollment(id),
 parent_id text UNIQUE REFERENCES rh_research.subject_safety(id),
 happened date NOT NULL,
 event_name text NOT NULL CHECK(length(event_name) BETWEEN 1 AND 100),
 severity text NOT NULL CHECK(severity IN ('mild','moderate','severe')),
 serious boolean NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('tracking','recovered','residual','other')),
 measures text NOT NULL CHECK(length(measures) BETWEEN 1 AND 500),
 audit_id text NOT NULL UNIQUE REFERENCES public.audit_log(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,study_id) REFERENCES rh_research.study_binding(tenant_id,id)
);
-- @statement
CREATE INDEX subject_safety_list ON rh_research.subject_safety(tenant_id,study_id,created_at DESC,id DESC);
-- @statement
ALTER TABLE rh_research.subject_safety ENABLE ROW LEVEL SECURITY;
-- @statement
ALTER TABLE rh_research.subject_safety FORCE ROW LEVEL SECURITY;
-- @statement
CREATE POLICY safety_scope ON rh_research.subject_safety
 USING(tenant_id=current_setting('app.tenant_id',true) AND study_id=current_setting('app.rh_safety_study',true))
 WITH CHECK(tenant_id=current_setting('app.tenant_id',true) AND study_id=current_setting('app.rh_safety_study',true));
-- @statement
GRANT SELECT,INSERT ON rh_research.subject_safety TO aisci_app;
