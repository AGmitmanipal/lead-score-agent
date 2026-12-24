import type { ScoringCriterion, ColumnMapping } from "@/types/scoring";

export const DEFAULT_SCORING_CRITERIA: ScoringCriterion[] = [
  {
    id: "role_authority",
    name: "Role & Decision Authority",
    description:
      "Does the contact hold a decision-making or influencing title relevant to buying the product (e.g., VP, Director, Head of, Founder)?",
    weight: 30,
    required: true,
  },
  {
    id: "company_fit",
    name: "Company & Industry Fit",
    description:
      "Does the company's industry and size align with the target B2B customer profile described in business context?",
    weight: 25,
    required: true,
  },
  {
    id: "buying_intent",
    name: "Stated Need & Timing",
    description:
      "Do the provided notes show explicit need, urgency, timeline, pricing request, or active evaluation?",
    weight: 30,
    required: true,
  },
  {
    id: "data_completeness",
    name: "Actionable Contact Completeness",
    description:
      "Are key fields present (work email, company, role, context notes) so a reviewer can act without guesswork?",
    weight: 15,
    required: false,
  },
];

export const DEFAULT_BUSINESS_CONTEXT =
  "We build workflow automation software for B2B SaaS, FinTech, and mid-market software teams (30–1000 employees). Best-fit contacts are Sales, RevOps, Growth, or Engineering leaders who mention pipeline bottlenecks, manual spreadsheet reviews, or active evaluation timelines.";

export const DEMO_HEADERS = [
  "Full Name",
  "Work Email",
  "Company",
  "Job Title",
  "Industry",
  "Company Size",
  "Website",
  "Notes",
];

export const DEMO_COLUMN_MAPPING: ColumnMapping = {
  name: "Full Name",
  email: "Work Email",
  company: "Company",
  title: "Job Title",
  industry: "Industry",
  companySize: "Company Size",
  website: "Website",
  notes: "Notes",
};

/**
 * Fictional demo dataset with realistic edge cases:
 * - Strong ICP fits with explicit intent
 * - Partial fits missing details
 * - Low fits / unrelated industries
 * - One duplicate email row
 * - One sparse row with missing fields (triggers needs_review or low completeness)
 */
export const DEMO_LEADS_ROWS: Array<Record<string, string>> = [
  {
    "Full Name": "Maya Lin",
    "Work Email": "maya.lin@cloudharbor.example",
    Company: "CloudHarbor Systems",
    "Job Title": "VP of Revenue Operations",
    Industry: "B2B SaaS",
    "Company Size": "180 employees",
    Website: "https://cloudharbor.example",
    Notes: "Requested pricing for 25 seats; wants to replace manual spreadsheet lead triage before Q3 board review.",
  },
  {
    "Full Name": "Devon Brooks",
    "Work Email": "dbrooks@ledgerpeak.example",
    Company: "LedgerPeak Financial",
    "Job Title": "Director of Sales Ops",
    Industry: "FinTech",
    "Company Size": "320 employees",
    Website: "https://ledgerpeak.example",
    Notes: "Budget allocated for Q2 pilot. Currently evaluating two vendors for lead prioritization.",
  },
  {
    "Full Name": "Priya Nair",
    "Work Email": "priya@signalforge.example",
    Company: "SignalForge Software",
    "Job Title": "Head of Growth",
    Industry: "B2B SaaS",
    "Company Size": "95 employees",
    Website: "https://signalforge.example",
    Notes: "High inbound lead volume; team struggles with manual follow-up prioritization. Asked for a demo next week.",
  },
  {
    "Full Name": "Carlos Mendez",
    "Work Email": "cmendez@novagrid.example",
    Company: "NovaGrid Data",
    "Job Title": "Account Executive",
    Industry: "Enterprise Software",
    "Company Size": "450 employees",
    Website: "https://novagrid.example",
    Notes: "Attended webinar on workflow automation. Did not share timeline or budget authority.",
  },
  {
    "Full Name": "Hannah Abbott",
    "Work Email": "habbott@sunrisecafe.example",
    Company: "Sunrise Corner Bakery",
    "Job Title": "Shift Supervisor",
    Industry: "Food & Beverage",
    "Company Size": "9 employees",
    Website: "",
    Notes: "Just browsing the website out of curiosity.",
  },
  {
    "Full Name": "Jonas Weber",
    "Work Email": "jonas.weber@orbitstack.example",
    Company: "OrbitStack Cloud",
    "Job Title": "Founder & CEO",
    Industry: "Cloud Infrastructure",
    "Company Size": "45 employees",
    Website: "https://orbitstack.example",
    Notes: "Explicitly asked about API integration and data privacy for scoring inbound trials.",
  },
  {
    "Full Name": "Maya Lin (Duplicate Import)",
    "Work Email": "maya.lin@cloudharbor.example",
    Company: "CloudHarbor Systems",
    "Job Title": "VP of Revenue Operations",
    Industry: "B2B SaaS",
    "Company Size": "180 employees",
    Website: "https://cloudharbor.example",
    Notes: "Duplicate record from trade show CSV export.",
  },
  {
    "Full Name": "Unknown Contact",
    "Work Email": "",
    Company: "",
    "Job Title": "",
    Industry: "",
    "Company Size": "",
    Website: "",
    Notes: "Left partial form submission with no company, role, or email.",
  },
  {
    "Full Name": "Liam O'Connor",
    "Work Email": "liam@oakwoodplumbing.example",
    Company: "Oakwood Plumbing Co",
    "Job Title": "Owner",
    Industry: "Local Services",
    "Company Size": "6 employees",
    Website: "",
    Notes: "Looking for local website redesign services, not B2B workflow software.",
  },
  {
    "Full Name": "Aisha Rahman",
    "Work Email": "aisha.r@veritypay.example",
    Company: "VerityPay",
    "Job Title": "Senior Marketing Manager",
    Industry: "FinTech",
    "Company Size": "210 employees",
    Website: "https://veritypay.example",
    Notes: "Downloaded guide on lead scoring criteria. Exploring options for next quarter.",
  },
];
