BEGIN;

CREATE TABLE public.rh_account_token_policy (
  tenant_id text NOT NULL REFERENCES public.tenant(id),
  account_id text NOT NULL REFERENCES public.account(id),
  daily_limit bigint CHECK (daily_limit >= 0),
  explicit_total boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (tenant_id, account_id)
);

ALTER TABLE public.rh_account_token_policy ENABLE ROW LEVEL SECURITY;

CREATE POLICY rh_account_token_policy_read_self ON public.rh_account_token_policy
  FOR SELECT USING (
    tenant_id = current_setting('app.tenant_id', true)
    AND account_id = current_setting('app.account_id', true)
  );

REVOKE ALL ON public.rh_account_token_policy FROM PUBLIC;

COMMIT;
