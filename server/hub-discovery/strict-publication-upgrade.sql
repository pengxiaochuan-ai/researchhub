-- Narrow local upgrade candidate. The runner must assert the original schema,
-- function owner/ACL, and exact old CHECK definitions before applying.
-- No data updates, grants, or role ownership changes are included.
-- statement
ALTER TABLE rh_hub_discovery.entry DROP CONSTRAINT entry_check1;
-- statement
ALTER TABLE rh_hub_discovery.entry ADD CONSTRAINT entry_check1 CHECK(publication_status<>'published' OR (COALESCE(authorization_ref @> '{"confirmed":true}'::jsonb,false) AND COALESCE(jsonb_array_length(payload->'evidence'),0)>0 AND(kind='opportunities' OR study_id IS NOT NULL)));
-- statement
CREATE OR REPLACE FUNCTION rh_hub_discovery.study_visible(t text,h text,s text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog SET row_security=off AS $$
 SELECT t=current_setting('app.tenant_id',true) AND h=current_setting('app.hub_key',true) AND (rh_hub_discovery.current_admin(t,h) OR EXISTS(SELECT 1 FROM rh_hub_discovery.entry e WHERE e.tenant_id=t AND e.hub_key=h AND e.kind='related-studies' AND e.study_id=s AND e.publication_status='published' AND COALESCE(e.authorization_ref @> '{"confirmed":true}'::jsonb,false))) AND EXISTS(
 SELECT 1 FROM rh_research.study_binding b JOIN public.research_project p ON p.id=b.execution_project_id AND p."tenantId"=b.tenant_id JOIN public.study_group g ON g.id=b.study_group_id AND g."tenantId"=b.tenant_id WHERE b.tenant_id=t AND b.hub_key=h AND b.id=s AND p.status='active' AND g.status='active')
$$;
