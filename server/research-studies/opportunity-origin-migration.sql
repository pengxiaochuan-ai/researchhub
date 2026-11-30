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
REVOKE ALL ON FUNCTION rh_research.keep_opportunity_origin() FROM PUBLIC,aisci_app;
