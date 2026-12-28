import supabase from "@/lib/supabase";

export type OrganizationStatus = "pending" | "approved" | "declined";

export const organizationStatusLabel: Record<OrganizationStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
};

export type OrganizationDetails = {
  organization_name: string;
  public_reference: string;
  description: string;
  organizer_name: string;
  work_email: string;
};

type RequestStatus = {
  status: OrganizationStatus;
  needs_review: boolean;
  submitted_at: string;
};

export type OrganizationRequest = OrganizationDetails & RequestStatus & {
  revision: number;
  decided_at: string | null;
  decision_message: string | null;
};

export type OrganizationQueueEntry = RequestStatus & {
  user_id: string;
  organization_name: string;
  reviewer_email: string | null;
};

export type OrganizationReview = OrganizationRequest & {
  user_id: string;
  decisions: Array<{
    id: string;
    status: "approved" | "declined";
    reviewer_email: string | null;
    decided_at: string;
    decision_message: string | null;
    internal_notes: string | null;
  }>;
};

type Registration = { enabled: boolean; can_manage: boolean; request: OrganizationRequest | null };

export async function getOrganizationRegistration(): Promise<Registration> {
  const { data, error } = await supabase.rpc("my_organization_registration");
  // A frontend deployed ahead of the SQL can still render the existing dashboard.
  // All writes remain subject to database policies. Other errors block the dashboard.
  if (error?.code === "PGRST202") return { enabled: false, can_manage: true, request: null };
  if (error) throw error;
  return data;
}

export async function saveOrganizationRegistration(details: OrganizationDetails, revision: number | null) {
  const { error } = await supabase.rpc("submit_organization_registration", {
    p_organization_name: details.organization_name,
    p_public_reference: details.public_reference,
    p_description: details.description,
    p_organizer_name: details.organizer_name,
    p_work_email: details.work_email,
    p_revision: revision,
  });
  if (error) throw error;
}

export type StaffAccess = { reviewer: boolean; impact: boolean; admin: boolean; registration: boolean };

export async function getOrganizationReviewPermissions(): Promise<StaffAccess> {
  const { data, error } = await supabase.rpc("my_organization_review_permissions");
  if (error) throw error;
  return data;
}

export async function listOrganizationRequests(filter: OrganizationStatus, offset: number): Promise<OrganizationQueueEntry[]> {
  const { data, error } = await supabase.rpc("list_organization_requests", { p_filter: filter, p_offset: offset });
  if (error) throw error;
  return data;
}

export async function getOrganizationRequest(userId: string): Promise<OrganizationReview | null> {
  const { data, error } = await supabase.rpc("get_organization_request", { p_user: userId });
  if (error) throw error;
  return data;
}

export async function decideOrganizationRequest(
  request: OrganizationReview, decision: "approved" | "declined", message: string, notes: string,
) {
  const { error } = await supabase.rpc("decide_organization_request", {
    p_user: request.user_id, p_revision: request.revision,
    p_status: decision, p_message: message, p_notes: notes,
  });
  if (error) throw error;
}

export async function setOrganizationReviewer(userId: string, enabled: boolean) {
  const { error } = await supabase.rpc("set_organization_reviewer", { p_user: userId, p_enabled: enabled });
  if (error) throw error;
}
