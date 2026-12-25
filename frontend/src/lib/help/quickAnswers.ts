import type { AppRole } from "@/lib/roles";

/**
 * Quick answers: simple questions the help assistant answers by itself, without the AI.
 *
 * How a question is matched (the same question always gives the same result):
 *   1. First check whole FAQ phrases. Otherwise turn each word into a keyword ("inbox" -> message),
 *      a question word ("where"), or nothing at all ("the").
 *   2. A word that is not in the list means the question says something the rules cannot
 *      account for ("why", "not", "before", a name...), so it goes to the AI.
 *   3. The keywords must fit exactly one rule in RULES. None, or more than one, also goes
 *      to the AI.
 *
 * Being strict is deliberate: a question sent to the AI by mistake costs one request, but
 * a wrong instant answer misleads someone. To cover a new question, add its words and a
 * rule, and add it to tests/help-quick-answers.test.mjs. The wording follows the reviewed
 * guide in docs/tutorial-content.md, so a person on the team should review any change.
 */

export type QuickLink = { label: string; path: string };
export type QuickAnswer = { answer: string; links: QuickLink[] };

type Ask = "where" | "how" | "what" | "can" | "none";

type Rule = {
  /** Kinds of question the rule answers. "none" is a bare phrase such as "my messages". */
  asks: Ask[];
  /** Keywords that must be present. In "a|b", either one is enough. */
  needs: string[];
  /** Other keywords that may be present without changing the answer. */
  may?: string[];
  /** The answer for each kind of account. A role with no answer goes to the AI. */
  answers: Partial<Record<AppRole, QuickAnswer>>;
};

// ---- Words -----------------------------------------------------------------------------

const QUESTION_WORDS = new Map<string, Ask>([
  ["where", "where"], ["wheres", "where"],
  ["how", "how"], ["hows", "how"],
  ["what", "what"], ["whats", "what"],
]);

/** Words that carry no meaning of their own here. */
const FILLER = new Set(
  ("a an the my our i we is are do does to for of in on at as with there here now this " +
    "please thanks hi hello hey ok want need would like").split(" "),
);

const KEYWORDS = new Map<string, string>(
  Object.entries({
    hsf: "hsf website site app platform",
    about: "about",
    work: "work works",
    use: "use",
    page: "page pages tab section screen",
    open: "open see view find get go check access look locate",
    browse: "browse search explore",
    project: "project projects",
    apply: "apply applying submit",
    application: "application applications",
    status: "status track progress timeline",
    profile: "profile",
    skill: "skill skills",
    interest: "interest interests",
    resume: "resume resumes résumé résumés cv",
    upload: "upload attach",
    format: "file files type types format formats",
    save: "save",
    edit: "edit change update manage",
    create: "create make add post publish new start",
    message: "message messages messaging inbox conversation conversations chat chats",
    send: "send",
    contact: "contact",
    email: "email",
    share: "share sharing",
    organization: "organization organizations organisation organisations nonprofit nonprofits",
    description: "description mission name",
    volunteer: "volunteer volunteers",
    applicant: "applicant applicants",
    review: "review",
    decide: "approve accept reject decline",
    settings: "settings",
    help: "help",
    tour: "tour tutorial guide",
  }).flatMap(([keyword, words]) => words.split(" ").map((word): [string, string] => [word, keyword])),
);

/** Keywords that say what the person wants to do. "How" and "can" questions need one. */
const ACTIONS = new Set([
  "work", "use", "open", "browse", "apply", "status", "upload", "save", "edit", "create",
  "message", "send", "contact", "share", "review", "decide",
]);

// ---- Answers -----------------------------------------------------------------------------

const link = (label: string, path: string): QuickLink => ({ label, path });
const BROWSE = link("Browse Projects", "/projects");
const VOLUNTEER_PROJECTS = link("My Projects", "/volunteer/projects");
const PROFILE = link("My Profile", "/volunteer/profile");
const ORGANIZATION_PROJECTS = link("My Projects", "/nonprofit/dashboard");
const APPLICANTS = link("Applicants", "/nonprofit/dashboard/applicants");
const SETTINGS = link("Settings", "/nonprofit/settings");
const MESSAGES = link("Messages", "/messages");
const TOUR = link("Help guide", "/help/tutorial");

const ABOUT =
  "Human Service Forum (HSF) is a website where volunteers find and apply to projects run by nonprofit organizations.";

const RESUME: QuickAnswer = {
  answer:
    "You upload your resume in the application form when you apply to a project. You can also add or replace one under My Profile, then choose Save profile. It must be a PDF, DOC or DOCX file.",
  links: [BROWSE, PROFILE],
};

const HELP: QuickAnswer = {
  answer:
    "Open Help in the top bar for common questions. To replay the tour or read the same guide as plain text, choose Tour & help at the bottom left.",
  links: [TOUR],
};

// Some questions depend on word order or a qualifier such as "before" or "twice".
// Match the whole phrase instead of making those words optional in every keyword rule.
type FAQ = {
  questions: string[];
  answer: string;
  links: Partial<Record<AppRole, QuickLink[]>>;
};
const everyone = (page: QuickLink) => ({ volunteer: [page], nonprofit: [page] });
// The sign-in screen redirects signed-in visitors. Explain how to reach it
// without linking back to Help or navigating away from an active session.
const accountLinks = { volunteer: [], nonprofit: [] };
const FAQS: FAQ[] = [
  {
    questions: ["i forgot my password", "forgot password", "how do i reset my password", "how do i change my password", "where is forgot password"],
    answer: "If you're signed in, save your work and choose Sign Out in the top bar. Choose Forgot password? Enter your account email and choose Send reset link. Open the link in your email, enter your new password twice and choose Save new password. Your account type stays the same.",
    links: accountLinks,
  },
  {
    questions: ["what is a magic link", "how do i get a magic link", "how do i sign in without a password", "how do i sign in with a magic link", "can i sign in without a password"],
    answer: "A magic link signs you in once without a password. Next time you sign in, choose Sign in without a password (magic link). Enter your account email, choose Send magic link and open the link in your inbox.",
    links: accountLinks,
  },
  {
    questions: ["can i use the same email for both accounts", "can i use the same email for both roles", "can i be a volunteer and an organization", "can i use the same email for a volunteer and an organization account"],
    answer: "Each email has one account type. To use HSF as both a volunteer and an organization, sign up with a different email for the second account. Resetting your password does not switch roles.",
    links: accountLinks,
  },
  {
    questions: ["how do i sign out", "where is sign out", "how do i logout"],
    answer: "Choose Sign Out in the top bar. To switch accounts, sign in again with the other account's email and account type.",
    links: accountLinks,
  },
  {
    questions: ["how do i replay the tour", "how do i restart the tour", "how do i take the tour again", "where is the guided tour"],
    answer: "Open Tour & help at the bottom left and choose Take the guided tour. You can also choose Read the guide as text.",
    links: everyone(TOUR),
  },
  {
    questions: ["is my contact email shared automatically", "is my email shared automatically", "is contact sharing on by default", "is my login email shared"],
    answer: "No. Contact sharing is off by default. To share a contact email, open Contact Preferences on the page below. HSF does not automatically share your sign-in email.",
    links: { volunteer: [PROFILE], nonprofit: [SETTINGS] },
  },
  {
    questions: ["can we message before an application is approved", "can i message before approval", "can i send a message before approval", "can i message before my application is approved"],
    answer: "Yes. Open Messages, choose New message and select the application. You can message while it is under review or approved. If the application is rejected, the existing conversation becomes read-only.",
    links: everyone(MESSAGES),
  },
  {
    questions: ["can i message after rejection", "can i still message after rejection", "can i send messages after an application is rejected"],
    answer: "No. You can still read the conversation in Messages, but you cannot send new messages about a rejected application.",
    links: everyone(MESSAGES),
  },
  {
    questions: ["how do i find a project that fits me", "how do i find projects that match my interests", "how do i filter projects", "how do i filter projects by skill", "how do i filter projects by cause area", "how do i use my interests"],
    answer: "In Browse Projects, search by title, organization or skill. Filter by cause area or skills needed. To use your saved causes, choose Save interests in My Profile, then turn on Use my interests in Browse Projects.",
    links: { volunteer: [BROWSE, PROFILE] },
  },
  {
    questions: ["why are there separate save profile and save interests buttons", "how do i save my skills and interests", "does save profile save my interests"],
    answer: "Skills and interests are saved separately. Choose Save profile for skills and experience. Choose Save interests for cause areas. If you changed both, use both buttons.",
    links: { volunteer: [PROFILE] },
  },
  {
    questions: ["can i apply to a project twice", "can i apply to the same project twice", "can i apply twice", "how many times can i apply to a project"],
    answer: "You can apply once per project. To check a submission, open My Projects and choose Application details beside the project.",
    links: { volunteer: [VOLUNTEER_PROJECTS] },
  },
  {
    questions: ["what does under review mean", "what does pending mean", "what does application pending mean", "what does pending application mean"],
    answer: "Under review means the application is waiting for a decision. It can also mean an earlier decision was withdrawn. Open My Projects and choose Application details to see saved updates.",
    links: { volunteer: [VOLUNTEER_PROJECTS] },
  },
  {
    questions: ["what does not selected mean", "what does rejected mean", "what does application rejected mean"],
    answer: "Not selected means the organization declined the application. Open My Projects and choose Application details for its history. You can still apply to other active projects.",
    links: { volunteer: [VOLUNTEER_PROJECTS, BROWSE] },
  },
  {
    questions: ["where are my approved applications", "where are my current projects", "what does approved mean"],
    answer: "Approved means the organization accepted the application. Open My Projects and look under Current projects. Choose Application details to see the history.",
    links: { volunteer: [VOLUNTEER_PROJECTS] },
  },
  {
    questions: ["how do i close a project", "how do i mark a project as completed", "how do i complete a project"],
    answer: "Open My Projects, choose More next to the project and select Set as Completed if the work is finished. This stops new applications and counts the project as completed in HSF reporting.",
    links: { nonprofit: [ORGANIZATION_PROJECTS] },
  },
  {
    questions: ["how do i reopen a project", "how do i publish a draft", "how do i publish a draft project", "how do i make a project active"],
    answer: "Open My Projects, find the project under Drafts or Completed, choose More and select Set as Active. Volunteers can then find the project and apply.",
    links: { nonprofit: [ORGANIZATION_PROJECTS] },
  },
  {
    questions: ["can volunteers see drafts", "can volunteers see draft projects", "how do i unpublish a project", "how do i make a project a draft", "how do i stop accepting applications", "how do i pause applications"],
    answer: "Drafts are private. To pause new applications, open My Projects, choose More and select Set as Draft. This hides the listing from Browse Projects. Select Set as Active to reopen it. Only use Set as Completed when the work is finished.",
    links: { nonprofit: [ORGANIZATION_PROJECTS] },
  },
  {
    questions: ["how do i search applicants", "how do i find an applicant", "how do i filter applicants", "can i search for an applicant by email address", "can i search applicants by email", "how do i see all applicants"],
    answer: "Open Applicants and choose All for the status and All projects for the project. Clear the search box to see everyone, or search by applicant name or project title. The search does not look up email addresses.",
    links: { nonprofit: [APPLICANTS] },
  },
];

function faqKey(text: string, role: AppRole) {
  const key = text
    .replace(/^how (?:can i|to) /, "how do i ")
    .replace(/\blog in\b/g, "sign in")
    .replace(/\blog out\b/g, "sign out")
    .replace(/\borganisation\b/g, "organization");
  // Only expand the other participant when the account can message that person.
  const recipient = role === "volunteer" ? "an organization" : "an applicant";
  return key.replace(`can i message ${recipient} before `, "can i message before ");
}

const FAQ_LOOKUP = new Map<string, FAQ>();
for (const faq of FAQS) {
  for (const question of faq.questions) FAQ_LOOKUP.set(question, faq);
}

const RULES: Rule[] = [
  {
    asks: ["what", "how", "none"],
    needs: ["hsf"],
    may: ["about", "work", "use"],
    answers: {
      volunteer: {
        answer: `${ABOUT} As a volunteer, you can browse projects, apply, follow your applications and message organizations.`,
        links: [BROWSE],
      },
      nonprofit: {
        answer: `${ABOUT} As an organization, you can post projects, review applicants and message volunteers.`,
        links: [ORGANIZATION_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["project"],
    may: ["page", "open", "browse", "hsf"],
    answers: {
      volunteer: {
        answer:
          "Open Browse Projects in the top bar to find projects you can apply to. Projects you have already applied to are under My Projects.",
        links: [BROWSE, VOLUNTEER_PROJECTS],
      },
      nonprofit: {
        answer: "Open My Projects in the top bar to see and manage your organization's projects.",
        links: [ORGANIZATION_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["apply"],
    may: ["project", "application", "page", "open"],
    answers: {
      volunteer: {
        answer:
          "Open an Active project from Browse Projects and choose Apply now. Enter your full name, answer the short questions and upload your resume (PDF, DOC or DOCX), then choose Submit Application. You can apply once per project.",
        links: [BROWSE],
      },
    },
  },
  {
    asks: ["where", "how", "what", "can", "none"],
    needs: ["status"],
    may: ["application", "project", "page", "open"],
    answers: {
      volunteer: {
        answer:
          "Open My Projects to see applications under review, current projects and applications that were not selected. Choose Application details next to a project to see its saved progress.",
        links: [VOLUNTEER_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["application"],
    may: ["project", "page", "open"],
    answers: {
      volunteer: {
        answer:
          "Your applications are under My Projects, grouped into applications under review, current projects and applications that were not selected.",
        links: [VOLUNTEER_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["profile|skill"],
    may: ["edit", "create", "save", "page", "open"],
    answers: {
      volunteer: {
        answer:
          "Open My Profile to add your skills and a short description of your experience, then choose Save profile to keep your changes. Interests are saved separately, with Save interests on the same page.",
        links: [PROFILE],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["interest"],
    may: ["edit", "create", "save", "page", "open", "profile"],
    answers: {
      volunteer: {
        answer:
          "Open My Profile and go to the Interests panel. Tick the causes you care about, then choose Save interests. This is separate from the Save profile button.",
        links: [PROFILE],
      },
    },
  },
  {
    asks: ["where", "how", "can"],
    needs: ["resume"],
    may: ["upload", "create", "edit", "save", "profile", "page", "open"],
    answers: { volunteer: RESUME },
  },
  {
    asks: ["what", "none"],
    needs: ["resume", "format"],
    may: ["upload"],
    answers: { volunteer: RESUME },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["message"],
    may: ["send", "create", "page", "open", "work", "organization"],
    answers: {
      volunteer: {
        answer:
          "Open Messages in the top bar to read your conversations. To start one, choose New message, then pick the organization and project. You can message while an application is under review or approved.",
        links: [MESSAGES],
      },
    },
  },
  {
    asks: ["how", "can"],
    needs: ["contact", "organization"],
    answers: {
      volunteer: {
        answer:
          "Open Messages in the top bar and choose New message, then pick the organization and project. You can message while your application is under review or approved.",
        links: [MESSAGES],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["message"],
    may: ["send", "create", "page", "open", "work", "applicant", "volunteer"],
    answers: {
      nonprofit: {
        answer:
          "Open Messages in the top bar to read your conversations. To start one, choose New message, then pick the applicant. You can message while an application is under review or approved.",
        links: [MESSAGES],
      },
    },
  },
  {
    asks: ["how", "can"],
    needs: ["contact", "applicant|volunteer"],
    answers: {
      nonprofit: {
        answer:
          "Open Messages in the top bar and choose New message, then pick the applicant. You can message while an application is under review or approved.",
        links: [MESSAGES],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["share", "contact|email"],
    answers: {
      volunteer: {
        answer:
          "Contact sharing is optional and off by default. Under Contact Preferences on My Profile, add a contact email and choose whether to share it with organizations you apply to. Your login email is never shared.",
        links: [PROFILE],
      },
      nonprofit: {
        answer:
          "Contact sharing is optional and off by default. Under Contact Preferences in Settings, add a contact email and choose whether to share it with applicants. Your login email is never shared.",
        links: [SETTINGS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["create", "project"],
    may: ["page"],
    answers: {
      nonprofit: {
        answer:
          "From My Projects, choose Create Project and fill in the details. Set the status to Active and choose Save Project. Drafts stay private; only Active projects appear to volunteers and accept applications.",
        links: [ORGANIZATION_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["edit", "project"],
    may: ["page"],
    answers: {
      nonprofit: {
        answer:
          "Open My Projects, choose More next to the project and select Edit Project. Make your changes, then choose Save Project.",
        links: [ORGANIZATION_PROJECTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["applicant|application"],
    may: ["review", "project", "page", "open"],
    answers: {
      nonprofit: {
        answer:
          "Open Applicants in the top bar to see everyone who applied to your projects. You can filter by project or search by applicant name or project title. Select an applicant to read their answers.",
        links: [APPLICANTS],
      },
    },
  },
  {
    // Not "none": "Approve the applicant" asks for something to be done.
    asks: ["where", "how", "can"],
    needs: ["decide"],
    may: ["applicant", "application", "volunteer"],
    answers: {
      nonprofit: {
        answer:
          "Open Applicants and select an applicant to see their answers, then choose Approve or Reject. Approving asks you to confirm first.",
        links: [APPLICANTS],
      },
    },
  },
  {
    asks: ["where", "how", "can", "none"],
    needs: ["settings|profile"],
    may: ["organization", "edit", "create", "save", "page", "open"],
    answers: {
      nonprofit: {
        answer:
          "Open Settings in the top bar to edit your organization's name, mission, description and contact details, then choose Save Changes.",
        links: [SETTINGS],
      },
    },
  },
  {
    asks: ["where", "how", "can"],
    needs: ["edit", "organization|description"],
    may: ["save", "page"],
    answers: {
      nonprofit: {
        answer:
          "Open Settings in the top bar to edit your organization's name, mission and description, then choose Save Changes.",
        links: [SETTINGS],
      },
    },
  },
  {
    asks: ["where", "how", "none"],
    needs: ["help|tour"],
    may: ["page", "open", "create"],
    answers: { volunteer: HELP, nonprofit: HELP },
  },
];

// ---- Matching --------------------------------------------------------------------------

/** "Is the project open?" wants a yes or no, which no fixed answer here gives. */
const YES_NO = /^(?:is|are|do|does) /;
/** "Can organizations see my messages?" asks about someone else, not about how to do it. */
const ABOUT_OTHERS = /\b(?:can|do|does) (?:the |an? |my |our )?(?:organi[sz]ation|nonprofit|volunteer|applicant)s?\b/;

/** Lower-case words only, with "HSF" for the full name and "what is" for "what's". */
function normalize(question: string) {
  return question
    .toLowerCase()
    // Expand question words only. A possessive like "a volunteer's messages"
    // asks about someone else's data and must not become a navigation answer.
    .replace(/\b(what|where|how)['’]s\b/g, "$1 is")
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean)
    .join(" ")
    .replace(/\bhuman services? forum\b/g, "hsf")
    // Polite openings: "Hi, can you please tell me how to apply" asks "how to apply".
    .replace(/^(?:(?:hi|hello|hey|ok|please) )+/, "")
    .replace(/^(?:(?:can|could|would) you (?:please )?)?(?:tell|show) me /, "")
    .replace(/^what does hsf stand for$/, "what is hsf")
    // Two options for one decision. Other conjunctions can join separate questions.
    .replace(/\b(?:approve or reject|reject or approve)\b/g, "approve")
    // "on HSF" only says where the person already is.
    .replace(/ (?:on|in) (?:the |this )?(?:hsf|website|site|app|platform)$/, "");
}

/** The kind of question and its keywords, or null if any word is not known. */
function read(text: string): { ask: Ask; keywords: Set<string> } | null {
  if (YES_NO.test(text) || ABOUT_OTHERS.test(text)) return null;
  if (/\b(?:organi[sz]ation|nonprofit|volunteer|applicant)s (?:messages?|inbox|chats?)\b/.test(text)) return null;
  const asked = new Set<Ask>();
  const keywords = new Set<string>();
  let can = false;
  for (const word of text.split(" ")) {
    const questionWord = QUESTION_WORDS.get(word);
    const keyword = KEYWORDS.get(word);
    if (questionWord) asked.add(questionWord);
    else if (keyword) keywords.add(keyword);
    else if (word === "can") can = true;
    else if (!FILLER.has(word)) return null;
  }
  if (asked.size > 1 || keywords.size === 0) return null;
  const [questionWord] = asked;
  return { ask: questionWord ?? (can ? "can" : "none"), keywords };
}

function fits(rule: Rule, ask: Ask, keywords: Set<string>) {
  if (!rule.asks.includes(ask)) return false;
  const needs = rule.needs.map((need) => need.split("|"));
  const known = new Set([...needs.flat(), ...(rule.may ?? [])]);
  return needs.every((either) => either.some((keyword) => keywords.has(keyword))) && [...keywords].every((keyword) => known.has(keyword));
}

/** The answer to a simple question, or null when the question should go to the AI. */
export function quickAnswer(question: string, role: AppRole | null): QuickAnswer | null {
  if (!role) return null;
  const text = normalize(question);
  const faq = FAQ_LOOKUP.get(faqKey(text, role));
  if (faq) {
    const links = faq.links[role];
    return links ? { answer: faq.answer, links } : null;
  }
  const found = read(text);
  if (!found) return null;
  const { ask, keywords } = found;
  if ((ask === "how" || ask === "can") && ![...keywords].some((keyword) => ACTIONS.has(keyword))) return null;
  const answers = RULES.flatMap((rule) => {
    const answer = rule.answers[role];
    return answer && fits(rule, ask, keywords) ? [answer] : [];
  });
  return answers.length === 1 ? answers[0] : null;
}

/** Every answer above, so tests can check its links and wording against the real screens. */
export const ALL_QUICK_ANSWERS = [
  ...RULES.flatMap((rule) =>
    (Object.entries(rule.answers) as [AppRole, QuickAnswer][]).map(([role, answer]) => ({ role, ...answer })),
  ),
  ...FAQS.flatMap(({ answer, links }) =>
    (Object.entries(links) as [AppRole, QuickLink[]][]).map(([role, pages]) => ({ role, answer, links: pages })),
  ),
];
