const REVIEW_SECTION_KEYS = [
  "overview",
  "agenda",
  "purpose",
  "investigators",
  "project_details",
  "submission_details",
  "review_decisions",
  "supporting_requirements",
];

function requireReviewedSections(role, action, sections) {
  if (
    ![3, 4, 5, 8].includes(Number(role)) ||
    !["endorse", "approve_urb"].includes(action)
  )
    return;
  // Accept confirmations from earlier clients that also checked review remarks.
  if (Array.isArray(sections)) sections = sections.filter(key => key !== 'review_remarks');
  if (
    !Array.isArray(sections) ||
    sections.length !== REVIEW_SECTION_KEYS.length ||
    new Set(sections).size !== REVIEW_SECTION_KEYS.length ||
    !REVIEW_SECTION_KEYS.every((key) => sections.includes(key))
  ) {
    throw Object.assign(
      new Error(
        "Review and check every section before endorsing or approving this application.",
      ),
      { status: 400 },
    );
  }
}
module.exports = { REVIEW_SECTION_KEYS, requireReviewedSections };
