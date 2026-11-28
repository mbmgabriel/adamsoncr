const { withinPeriod } = require("./period");
const { progress } = require("../monitoring/checklist");

function byMonth(rows, dateFields) {
  const months = new Map();
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    year: "numeric",
  });
  for (const row of rows) {
    const date = new Date(
      dateFields.map((field) => row[field]).find(Boolean) || NaN,
    );
    const valid = Number.isFinite(date.getTime());
    const parts = valid
      ? new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit",
        }).formatToParts(date)
      : [];
    const key = valid
      ? `${parts.find((part) => part.type === "year").value}-${parts.find((part) => part.type === "month").value}`
      : "undated";
    if (!months.has(key))
      months.set(key, {
        name: valid ? formatter.format(date) : "Undated",
        value: 0,
        approved: 0,
        rejected: 0,
        awaitingReview: 0,
        color: "#2f855a",
      });
    const bucket = months.get(key);
    bucket.value++;
    const status = Number(row.status_id);
    const series =
      status === 10
        ? "approved"
        : status === 11
          ? "rejected"
          : "awaitingReview";
    bucket[series]++;
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, value]) => value);
}

function summarize({
  researches,
  incentives,
  presentations,
  projects,
  items,
  endorsements,
  statuses,
  period,
}) {
  const allResearches = researches;
  researches = researches.filter((row) =>
    withinPeriod(row, ["submitted_date", "created_at"], period),
  );
  incentives = incentives.filter((row) =>
    withinPeriod(
      row,
      ["publication_date", "submission_date", "created_at"],
      period,
    ),
  );
  presentations = presentations.filter((row) =>
    withinPeriod(row, ["conference_date", "created_at"], period),
  );
  projects = projects.filter((row) =>
    withinPeriod(row, ["created_at"], period),
  );
  const ongoing = researches.filter((row) => Number(row.status_id) === 1);
  const reviewStatus = [
    { name: "New", value: 0, color: "#8fb3ce" },
    { name: "Revised", value: 0, color: "#d9a514" },
    { name: "Endorsed", value: 0, color: "#2f855a" },
  ];
  const endorsedIds = new Set(
    endorsements
      .filter((row) => Number(row.status_id) === 6)
      .map((row) => Number(row.research_id)),
  );
  for (const research of ongoing) {
    const bucket = endorsedIds.has(Number(research.id))
      ? 2
      : Number(research.version_number) > 1
        ? 1
        : 0;
    reviewStatus[bucket].value++;
  }
  const proposalStatuses = new Map();
  for (const research of researches) {
    const statusId = Number(research.status_id);
    if (!proposalStatuses.has(statusId))
      proposalStatuses.set(statusId, {
        name:
          statusId === 2
            ? "Approved proposal"
            : statuses.find((row) => Number(row.id) === statusId)?.status ||
              "Unknown",
        value: 0,
        color: statusId === 2 ? "#2f855a" : "#8fb3ce",
      });
    proposalStatuses.get(statusId).value++;
  }
  const itemsByProject = new Map();
  for (const item of items) {
    if (!itemsByProject.has(Number(item.project_id)))
      itemsByProject.set(Number(item.project_id), []);
    itemsByProject.get(Number(item.project_id)).push(item);
  }
  const approvedIds = new Set(
    allResearches
      .filter((row) => Number(row.status_id) === 2)
      .map((row) => Number(row.id)),
  );
  const monitoredProjects = projects.filter((project) =>
    approvedIds.has(Number(project.research_id)),
  );
  const completedProjects = monitoredProjects.filter(
    (project) =>
      progress(itemsByProject.get(Number(project.id)) || []).finished,
  ).length;
  return {
    totals: {
      publishedResearch: incentives.length,
      presentedResearch: presentations.length,
      researchProposals: researches.length,
      applicationsReviewed: ongoing.length,
      completedProjects,
    },
    charts: {
      monitoring: [
        { name: "Completed", value: completedProjects, color: "#16734b" },
        {
          name: "In progress",
          value: monitoredProjects.length - completedProjects,
          color: "#b57812",
        },
      ],
      reviewStatus,
      proposals: [...proposalStatuses.values()],
      published: byMonth(incentives, [
        "publication_date",
        "submission_date",
        "created_at",
      ]),
      presented: byMonth(presentations, ["conference_date", "created_at"]),
    },
  };
}
module.exports = { summarize };
