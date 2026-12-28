export default function OrganizationReviewCriteria() {
  return <section className="hsf-card space-y-3 p-5" aria-labelledby="approval-criteria">
    <h2 id="approval-criteria" className="text-lg font-semibold">What to check before approval</h2>
    <ol className="list-decimal space-y-2 pl-5">
      <li><strong>Organization identity.</strong> Check that the name and services match an official website or a trusted public directory.</li>
      <li><strong>Organizer authority.</strong> Check the name and verified work email against the organization’s staff listing or domain. If unclear, confirm with a contact you find independently.</li>
      <li><strong>Volunteer work.</strong> Confirm the description explains who the organization serves and how volunteers will help its mission.</li>
    </ol>
    <p>Approve when all three checks pass. If details are missing, decline and explain what the organizer should correct. Keep private verification details in internal notes.</p>
  </section>;
}
