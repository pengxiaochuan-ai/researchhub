-- Candidate only: never run at service startup. Same schema for both runtimes.
-- Existing installations must be fingerprint-verified by the approved migration runner.
-- statement
CREATE SCHEMA rh_hub_discovery;
-- statement
CREATE FUNCTION rh_hub_discovery.current_actor(t text,h text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER AS $$
 SELECT t=current_setting('app.tenant_id',true) AND h=current_setting('app.hub_key',true) AND EXISTS(SELECT 1 FROM public.account a JOIN public.tenant n ON n.id=a."tenantId" JOIN rh_hub.hub b ON b.tenant_id=n.id AND b.hub_key=h WHERE a.id=current_setting('app.account_id',true) AND a."tenantId"=t AND a."authVersion"::text=current_setting('app.auth_version',true) AND a.status='active' AND n.status='active' AND b.status='active')
$$;
-- statement
CREATE FUNCTION rh_hub_discovery.current_admin(t text,h text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER AS $$
 SELECT rh_hub_discovery.current_actor(t,h) AND EXISTS(SELECT 1 FROM public.account a JOIN rh_admission.application d ON d.account_id=a.id AND d.tenant_id=a."tenantId" AND d.hub_key=h WHERE a.id=current_setting('app.account_id',true) AND a."isTenantAdmin"=true AND d.status='approved')
$$;
-- statement
CREATE TABLE rh_hub_discovery.entry(
 tenant_id text NOT NULL,hub_key text NOT NULL,kind text NOT NULL CHECK(kind IN('opportunities','related-studies')),id text NOT NULL,
 version integer NOT NULL CHECK(version>0),publication_status text NOT NULL CHECK(publication_status IN('draft','published','withdrawn')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),study_id text,authorization_ref jsonb,updated_at timestamptz NOT NULL,
 PRIMARY KEY(tenant_id,hub_key,kind,id),FOREIGN KEY(tenant_id,hub_key) REFERENCES rh_hub.hub(tenant_id,hub_key),
 FOREIGN KEY(tenant_id,study_id) REFERENCES rh_research.study_binding(tenant_id,id),
 CHECK(kind='related-studies' OR study_id IS NULL),
 CHECK(publication_status<>'published' OR (COALESCE(authorization_ref @> '{"confirmed":true}'::jsonb,false) AND COALESCE(jsonb_array_length(payload->'evidence'),0)>0 AND(kind='opportunities' OR study_id IS NOT NULL)))
);
-- statement
CREATE FUNCTION rh_hub_discovery.study_visible(t text,h text,s text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
 SELECT t=current_setting('app.tenant_id',true) AND h=current_setting('app.hub_key',true) AND (rh_hub_discovery.current_admin(t,h) OR EXISTS(SELECT 1 FROM rh_hub_discovery.entry e WHERE e.tenant_id=t AND e.hub_key=h AND e.kind='related-studies' AND e.study_id=s AND e.publication_status='published' AND COALESCE(e.authorization_ref @> '{"confirmed":true}'::jsonb,false))) AND EXISTS(
 SELECT 1 FROM rh_research.study_binding b JOIN public.research_project p ON p.id=b.execution_project_id AND p."tenantId"=b.tenant_id JOIN public.study_group g ON g.id=b.study_group_id AND g."tenantId"=b.tenant_id WHERE b.tenant_id=t AND b.hub_key=h AND b.id=s AND p.status='active' AND g.status='active')
$$;
-- statement
REVOKE ALL ON FUNCTION rh_hub_discovery.study_visible(text,text,text) FROM PUBLIC;
-- statement
GRANT EXECUTE ON FUNCTION rh_hub_discovery.study_visible(text,text,text) TO researchhub_demo_app;
-- statement
CREATE TABLE rh_hub_discovery.follow(
 tenant_id text NOT NULL,hub_key text NOT NULL,kind text NOT NULL DEFAULT 'opportunities' CHECK(kind='opportunities'),entry_id text NOT NULL,
 account_id text NOT NULL REFERENCES public.account(id),followed boolean NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,hub_key,entry_id,account_id),FOREIGN KEY(tenant_id,hub_key,kind,entry_id) REFERENCES rh_hub_discovery.entry(tenant_id,hub_key,kind,id)
);
-- statement
CREATE TABLE rh_hub_discovery.audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id text NOT NULL,hub_key text NOT NULL,kind text NOT NULL,entry_id text NOT NULL,
 actor_id text NOT NULL REFERENCES public.account(id),actor_auth_version integer NOT NULL,action text NOT NULL CHECK(action IN('save','publish','withdraw','follow')),
 reason text NOT NULL,version integer NOT NULL,snapshot jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,hub_key,kind,entry_id) REFERENCES rh_hub_discovery.entry(tenant_id,hub_key,kind,id)
);
-- statement
CREATE INDEX discovery_listing ON rh_hub_discovery.entry(tenant_id,hub_key,kind,publication_status,updated_at DESC,id);
-- statement
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['entry','follow','audit'] LOOP EXECUTE format('ALTER TABLE rh_hub_discovery.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE rh_hub_discovery.%I FORCE ROW LEVEL SECURITY',t);END LOOP;END $$;
-- statement
CREATE POLICY entry_read ON rh_hub_discovery.entry FOR SELECT USING(tenant_id=current_setting('app.tenant_id',true) AND hub_key=current_setting('app.hub_key',true) AND(publication_status='published' OR rh_hub_discovery.current_admin(tenant_id,hub_key)));
-- statement
CREATE POLICY entry_write ON rh_hub_discovery.entry FOR ALL USING(rh_hub_discovery.current_admin(tenant_id,hub_key)) WITH CHECK(rh_hub_discovery.current_admin(tenant_id,hub_key));
-- statement
CREATE POLICY follow_actor ON rh_hub_discovery.follow USING(account_id=current_setting('app.account_id',true) AND rh_hub_discovery.current_actor(tenant_id,hub_key)) WITH CHECK(account_id=current_setting('app.account_id',true) AND rh_hub_discovery.current_actor(tenant_id,hub_key));
-- statement
CREATE POLICY audit_read ON rh_hub_discovery.audit FOR SELECT USING(rh_hub_discovery.current_admin(tenant_id,hub_key));
-- statement
CREATE POLICY audit_append ON rh_hub_discovery.audit FOR INSERT WITH CHECK(actor_id=current_setting('app.account_id',true) AND actor_auth_version::text=current_setting('app.auth_version',true) AND rh_hub_discovery.current_actor(tenant_id,hub_key));
-- statement
GRANT USAGE ON SCHEMA rh_hub_discovery TO researchhub_demo_app;
-- statement
GRANT SELECT,INSERT,UPDATE ON rh_hub_discovery.entry,rh_hub_discovery.follow TO researchhub_demo_app;
-- statement
GRANT SELECT,INSERT ON rh_hub_discovery.audit TO researchhub_demo_app;

-- statement
-- Incremental candidate only. Do not modify historical baseline or run at startup.
-- Run and verify only in the explicitly approved target transaction.
-- statement
ALTER TABLE rh_research.project_intent ADD COLUMN opportunity_origin jsonb;
-- statement
CREATE FUNCTION rh_research.keep_opportunity_origin() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.opportunity_origin IS DISTINCT FROM OLD.opportunity_origin THEN
  RAISE EXCEPTION 'RESEARCH_OPPORTUNITY_ORIGIN_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
-- statement
CREATE TRIGGER keep_opportunity_origin BEFORE UPDATE ON rh_research.project_intent FOR EACH ROW EXECUTE FUNCTION rh_research.keep_opportunity_origin();

-- statement
REVOKE ALL ON FUNCTION rh_research.keep_opportunity_origin() FROM PUBLIC,researchhub_demo_app;
