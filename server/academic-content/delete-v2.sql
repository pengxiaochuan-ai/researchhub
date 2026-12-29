-- Run as one transaction after verifying the unchanged V1 baseline.
ALTER TABLE rh_academic.content
 DROP CONSTRAINT content_status_check,
 ADD CONSTRAINT academic_content_status_v2 CHECK(status IN ('draft','published','withdrawn','deleted'));
-- statement
ALTER TABLE rh_academic.event
 DROP CONSTRAINT event_action_check,
 ADD CONSTRAINT academic_event_action_v2 CHECK(action IN ('create','save','publish','withdraw','delete'));
-- statement
CREATE OR REPLACE FUNCTION rh_academic.require_event() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE e rh_academic.event%ROWTYPE;
BEGIN
 SELECT * INTO e FROM rh_academic.event WHERE content_id=NEW.id AND tenant_id=NEW.tenant_id AND hub_key=NEW.hub_key AND revision=NEW.revision;
 IF e.id IS NULL OR e.result->'content'->'draft' IS DISTINCT FROM NEW.draft OR e.result->'content'->>'status' IS DISTINCT FROM NEW.status OR e.result->'content'->>'publishedVersionId' IS DISTINCT FROM NEW.published_version_id THEN RAISE EXCEPTION 'academic event required'; END IF;
 IF TG_OP='INSERT' THEN
  IF e.action<>'create' THEN RAISE EXCEPTION 'academic creation event invalid'; END IF;
 ELSIF OLD.status='deleted' THEN
  RAISE EXCEPTION 'academic deletion terminal';
 ELSIF e.action='delete' THEN
  IF NEW.status<>'deleted' OR NEW.published_version_id IS NOT NULL OR NEW.published_audience IS NOT NULL
     OR NEW.published_hash IS NOT NULL OR NEW.draft IS DISTINCT FROM OLD.draft
     OR NEW.first_published_at IS DISTINCT FROM OLD.first_published_at THEN
   RAISE EXCEPTION 'academic deletion event invalid';
  END IF;
 ELSIF e.action='save' THEN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.published_version_id IS DISTINCT FROM OLD.published_version_id OR NEW.published_hash IS DISTINCT FROM OLD.published_hash THEN RAISE EXCEPTION 'academic draft changed publication'; END IF;
 ELSIF e.action='publish' THEN
  IF NEW.status<>'published' OR NEW.published_version_id IS NULL OR NEW.published_version_id IS NOT DISTINCT FROM OLD.published_version_id OR NEW.draft IS DISTINCT FROM OLD.draft THEN RAISE EXCEPTION 'academic publish event invalid'; END IF;
 ELSIF e.action='withdraw' THEN
  IF OLD.status<>'published' OR NEW.status<>'withdrawn' OR NEW.published_version_id IS NOT NULL OR NEW.draft IS DISTINCT FROM OLD.draft THEN RAISE EXCEPTION 'academic withdrawal event invalid'; END IF;
 ELSE RAISE EXCEPTION 'academic mutation event invalid'; END IF;
 RETURN NULL;
END
$$;
