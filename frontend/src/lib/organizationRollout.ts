// Supabase enforces access independently once the database rollout is activated.
export const organizationApprovalEnabled = process.env.NEXT_PUBLIC_ORGANIZATION_APPROVAL_ENABLED !== "false";
