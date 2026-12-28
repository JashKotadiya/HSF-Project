-- Run once as the database owner after the rollout steps in docs/organization-approval.md.
-- Existing test organizations keep access. Re-running never exempts later signups.
select public.activate_organization_approval(true);
