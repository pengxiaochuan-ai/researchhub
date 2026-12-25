-- Apply once as the owner in a transaction, after the analysis basis schema.
-- Frozen inputs and receipts only. No original bytes or storage keys.
CREATE TABLE rh_analysis.feature_event (
  tenant_id text NOT NULL,
  study_group_id text NOT NULL,
  research_project_id text NOT NULL,
  study_id text NOT NULL,
  plan_id text NOT NULL,
  owner_id text NOT NULL,
  actor_id text NOT NULL,
  version integer NOT NULL CHECK (version BETWEEN 1 AND 6),
  action text NOT NULL CHECK (action IN ('submit','approve','reject','extract','release','pair','revoke')),
  audit_id text NOT NULL UNIQUE,
  previous_hash text,
  record_hash text NOT NULL CHECK(record_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,study_group_id,research_project_id,study_id,plan_id,version),
  CHECK ((version=1 AND action='submit' AND previous_hash IS NULL) OR
    (version>1 AND action<>'submit' AND previous_hash IS NOT NULL AND previous_hash ~ '^[0-9a-f]{64}$')),
  CHECK ((owner_id=actor_id) = (action IN ('submit','extract','pair')))
);
-- statement-break
ALTER TABLE rh_analysis.feature_event ENABLE ROW LEVEL SECURITY;
-- statement-break
ALTER TABLE rh_analysis.feature_event FORCE ROW LEVEL SECURITY;
-- statement-break
CREATE POLICY feature_scope ON rh_analysis.feature_event TO aisci_app
 USING (tenant_id=current_setting('app.tenant_id',true)
  AND study_group_id=current_setting('app.study_group_id',true)
  AND research_project_id=current_setting('app.research_project_id',true)
  AND (owner_id=current_setting('app.account_id',true) OR EXISTS (
    SELECT 1 FROM public.account a WHERE a."tenantId"=tenant_id AND a.id=current_setting('app.account_id',true)
      AND a.status='active' AND a."isTenantAdmin"=true AND a.role='tenant_admin')))
 WITH CHECK (tenant_id=current_setting('app.tenant_id',true)
  AND study_group_id=current_setting('app.study_group_id',true)
  AND research_project_id=current_setting('app.research_project_id',true)
  AND actor_id=current_setting('app.account_id',true)
  AND (owner_id=actor_id OR EXISTS (
    SELECT 1 FROM public.account a WHERE a."tenantId"=tenant_id AND a.id=actor_id
      AND a.status='active' AND a."isTenantAdmin"=true AND a.role='tenant_admin')));
-- statement-break
REVOKE ALL ON rh_analysis.feature_event FROM PUBLIC, aisci_app;
-- statement-break
GRANT SELECT, INSERT ON rh_analysis.feature_event TO aisci_app;
