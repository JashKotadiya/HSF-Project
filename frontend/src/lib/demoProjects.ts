import { getSkills, type Project } from "@/lib/projects";

const photo = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=640&h=640&q=80`;

/** Sample listings so Browse Projects shows real-looking work with photos. */
export const DEMO_PROJECTS: Project[] = [
  {
    id: "c0ffee00-0000-4000-8000-000000000001",
    title: "Rebuild the pantry website",
    content: "Replace our outdated site with a Next.js app where neighbors can see pantry hours, reserve a pickup slot, and read what we have in stock.",
    status: "Active",
    created_at: "2026-11-18T15:00:00.000Z",
    organization_name: "Harborlight Food Collective",
    location: "Boston, MA · Remote",
    cause: "Human Services",
    skills_needed: ["Web Development", "React", "Next.js"],
    logo_url: photo("photo-1498050108023-c5249f4df085"),
    what_we_need: "A developer to design and ship the public site and a simple admin page for staff.",
    what_we_have_in_place: "Current copy, a Figma sketch, and a staff person who can review weekly.",
    how_this_will_help: "People stop calling to ask if we are open, and staff stop updating a PDF.",
    volunteer_experience: "Comfortable with React. You own the repo and we review together.",
    org_mission: "No one in our neighborhood should leave hungry.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000002",
    title: "Water-quality data dashboard",
    content: "Turn three years of river samples in spreadsheets into a dashboard staff and volunteers can filter by site and date.",
    status: "Active",
    created_at: "2026-11-22T15:00:00.000Z",
    organization_name: "Charles River Friends",
    location: "Cambridge, MA · Remote",
    cause: "Environment",
    skills_needed: ["Python", "Data", "SQL"],
    logo_url: photo("photo-1551288049-bebda4e38f71"),
    what_we_need: "Someone to clean the CSVs, load them into a database, and build a small chart view.",
    what_we_have_in_place: "The spreadsheets and a written definition of each column.",
    how_this_will_help: "We can show funders which sites improved instead of emailing a spreadsheet.",
    org_mission: "A cleaner river, measured with data people can actually read.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000003",
    title: "Student progress tracker",
    content: "Build an internal tool so tutors log reading level, attendance, and the next book. Parents should see a simple weekly summary.",
    status: "Active",
    created_at: "2026-11-12T15:00:00.000Z",
    organization_name: "Dorchester Readers",
    location: "Dorchester, MA · Remote",
    cause: "Education",
    skills_needed: ["Web Development", "TypeScript", "PostgreSQL"],
    logo_url: photo("photo-1517694712202-14dd9538aa97"),
    what_we_need: "A full-stack volunteer for a six-week build, about five hours a week.",
    volunteer_experience: "You have shipped a small web app before. We do not need a designer.",
    how_this_will_help: "Tutors stop losing notes in group chats.",
    org_mission: "Every child in our program has a record of how their reading is moving.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000004",
    title: "Adoption listing web app",
    content: "Our dogs live in a shared spreadsheet. We need a public listing with photos, filters, and a form that lands in our inbox.",
    status: "Active",
    created_at: "2026-11-28T15:00:00.000Z",
    organization_name: "Quincy Harbor Rescue",
    location: "Quincy, MA · Remote",
    cause: "Animal Welfare",
    skills_needed: ["React", "Node.js", "Web Development"],
    logo_url: photo("photo-1461749280684-dccba630e2f6"),
    what_we_need: "Frontend and a small API. Photo upload can start as staff-only.",
    what_we_have_in_place: "Photos, breed notes, and the questions we already ask adopters.",
    org_mission: "Dogs in our care get a clear public page until they are adopted.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000005",
    title: "Appointment API for the clinic",
    content: "Connect our paper schedule to a small API so the front desk and a new booking page stay in sync. No patient medical records in this project.",
    status: "Active",
    created_at: "2026-11-08T15:00:00.000Z",
    organization_name: "South End Community Clinic",
    location: "Boston, MA · Remote",
    cause: "Health",
    skills_needed: ["API", "Node.js", "PostgreSQL"],
    logo_url: photo("photo-1555066931-4365d14bab8c"),
    what_we_need: "An engineer to design the endpoints, the database, and a basic booking form.",
    volunteer_experience: "You have built a REST API. HIPAA-covered data stays out of scope.",
    how_this_will_help: "Patients book a slot without calling, and we stop double-booking.",
    org_mission: "Care that is easy to walk into, and easy to schedule.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000006",
    title: "Repair-request mobile app",
    content: "Neighbors request a small home repair from their phone. Volunteers claim a job, see the address, and mark it done.",
    status: "Active",
    created_at: "2026-11-15T15:00:00.000Z",
    organization_name: "Home Again Jamaica Plain",
    location: "Jamaica Plain, MA · Remote",
    cause: "Community Development",
    skills_needed: ["React Native", "Mobile", "Firebase"],
    logo_url: photo("photo-1516321318423-f06f85e504b3"),
    what_we_need: "A mobile developer for an iOS and Android build we can pilot with 20 households.",
    what_we_have_in_place: "The request fields we use on paper and a staff coordinator.",
    how_this_will_help: "Jobs stop getting lost between text threads.",
    org_mission: "Practical help that lets neighbors stay home.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000007",
    title: "Student portfolio site",
    content: "Ship a site where teens publish art from Saturday studio. Each student gets a page, and staff can feature work on the home screen.",
    status: "Active",
    created_at: "2026-11-25T15:00:00.000Z",
    organization_name: "Studio Open",
    location: "Roxbury, MA · Remote",
    cause: "Arts & Culture",
    skills_needed: ["Web Development", "Next.js", "CSS"],
    logo_url: photo("photo-1522071820081-009f0129c71c"),
    what_we_need: "A frontend developer for layout, image upload, and a simple CMS.",
    volunteer_experience: "Strong CSS and React. You will pair with one staff member.",
    org_mission: "A free studio where young people make work that gets seen.",
  },
  {
    id: "c0ffee00-0000-4000-8000-000000000008",
    title: "Services map and intake form",
    content: "Build a map of coat and meal sites plus an intake form that writes to our spreadsheet. Staff need to turn a site on or off without a developer.",
    status: "Active",
    created_at: "2026-12-02T15:00:00.000Z",
    organization_name: "Somerville Winter Response",
    location: "Somerville, MA · Remote",
    cause: "Human Services",
    skills_needed: ["Web Development", "JavaScript", "Maps"],
    logo_url: photo("photo-1519389950473-47ba0277781c"),
    what_we_need: "One developer to ship the map, the form, and an admin toggle.",
    how_this_will_help: "People find an open site tonight instead of calling a closed number.",
    org_mission: "Nobody spends a cold night without a coat or a meal.",
  },
];

const demoIds = new Set(DEMO_PROJECTS.map((project) => project.id));

export function findDemoProject(id: string) {
  return DEMO_PROJECTS.find((project) => project.id === id) ?? null;
}

export function isDemoProject(id: string) {
  return demoIds.has(id);
}

export function matchingDemoProjects(filters: {
  search: string;
  status: string;
  causes: string[];
  skills: string[];
}) {
  if (filters.status && filters.status !== "Active") return [];
  const query = filters.search.trim().toLowerCase();
  return DEMO_PROJECTS.filter((project) => {
    if (filters.causes.length > 0 && !filters.causes.includes(project.cause || "")) return false;
    const skills = getSkills(project);
    if (filters.skills.length > 0 && !filters.skills.some((skill) => skills.includes(skill))) return false;
    if (!query) return true;
    const haystack = [project.title, project.content, project.organization_name, project.location, project.cause, ...skills]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}
