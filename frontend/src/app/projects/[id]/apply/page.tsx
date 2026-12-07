import supabase from "@/lib/supabase";
import { findDemoProject } from "@/lib/demoProjects";
import ApplicationForm from "@/components/application/ApplicationForm";
import PageHeader from "@/components/layout/PageHeader";

export const revalidate = 0;

export default async function ApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { data } = await supabase
    .from("posts")
    .select("id, title, content, organization_name")
    .eq("id", id)
    .eq("status", "Active")
    .maybeSingle();
  const sample = findDemoProject(id);
  const project = data ?? (sample
    ? { id: sample.id, title: sample.title, content: sample.content, organization_name: sample.organization_name }
    : null);

  if (!project) {
    return (
      <main className="hsf-page">
        <PageHeader
          title="This project isn't accepting applications"
          subtitle="It may have been closed or removed."
          backHref="/projects"
          backLabel="Back to projects"
        />
      </main>
    );
  }

  return (
    <main className="hsf-page">
      <PageHeader
        eyebrow={project.organization_name || "Apply to Project"}
        title={`Apply: ${project.title}`}
        subtitle="Answer a few short questions and upload your resume."
        backHref={`/projects/${id}`}
        backLabel="Back to project"
      />
      <div className="mx-auto max-w-4xl px-6 py-12">
        <ApplicationForm
          projectId={id}
          projectTitle={project.title}
          projectSummary={project.content ?? undefined}
        />
      </div>
    </main>
  );
}
