const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize } = require("../app/services/dashboard/analytics");

const empty = {
  researches: [],
  incentives: [],
  presentations: [],
  projects: [],
  items: [],
  endorsements: [],
  statuses: [],
};

test("uses request totals, all research applications, and ongoing proposals for the overview", () => {
  const data = summarize({
    ...empty,
    researches: [
      { id: 1, status_id: 1, version_number: "1" },
      { id: 2, status_id: 1, version_number: "2" },
      { id: 3, status_id: 1, version_number: "1" },
      { id: 4, status_id: 2 },
      { id: 5, status_id: 3 },
    ],
    endorsements: [{ research_id: 3, status_id: 6 }],
    incentives: [
      { publication_date: "2026-11-02" },
      { submission_date: "2026-10-01" },
      {},
    ],
    presentations: [{ conference_date: "2026-11-10" }],
    statuses: [
      { id: 1, status: "On-going" },
      { id: 2, status: "Completed" },
      { id: 3, status: "For Approval" },
    ],
  });
  assert.deepEqual(data.totals, {
    publishedResearch: 3,
    presentedResearch: 1,
    researchProposals: 5,
    applicationsReviewed: 3,
    completedProjects: 0,
  });
  assert.deepEqual(
    data.charts.reviewStatus.map((row) => row.value),
    [1, 1, 1],
  );
  assert.equal(
    data.charts.proposals.find((row) => row.name === "Approved proposal").value,
    1,
  );
  assert.equal(
    data.charts.published.reduce((sum, row) => sum + row.value, 0),
    3,
  );
  assert.equal(data.charts.published.at(-1).name, "Undated");
});

test("counts only approved projects with every applicable monitoring requirement complete", () => {
  const input = {
    ...empty,
    researches: [1, 2, 3, 4].map((id) => ({ id, status_id: id === 4 ? 1 : 2 })),
    projects: [1, 2, 3, 4].map((id) => ({ id, research_id: id })),
    items: [
      { project_id: 1, status: "complete" },
      { project_id: 1, status: "na" },
      { project_id: 2, status: "pending" },
      { project_id: 3, status: "na" },
      { project_id: 4, status: "complete" },
    ],
  };
  assert.equal(summarize(input).totals.completedProjects, 1);
  assert.deepEqual(
    summarize(input).charts.monitoring.map((row) => row.value),
    [1, 2],
  );
  input.items[0].status = "changes";
  assert.equal(summarize(input).totals.completedProjects, 0);
  assert.deepEqual(
    summarize(input).charts.monitoring.map((row) => row.value),
    [0, 3],
  );
});

test("returns genuine zero counts for an empty database", () => {
  assert.ok(
    Object.values(summarize(empty).totals).every((value) => value === 0),
  );
});

test("breaks down each month by the three request decision statuses", () => {
  const rows = [
    { status_id: 10, created_at: "2026-11-01" },
    { status_id: 11, created_at: "2026-11-02" },
    { status_id: 1, created_at: "2026-11-03" },
    { status_id: 4, created_at: "2026-11-04" },
    { status_id: 10, created_at: "2026-10-31T15:59:59Z" },
  ];
  const data = summarize({ ...empty, incentives: rows, presentations: rows });
  for (const chart of [data.charts.published, data.charts.presented]) {
    const november = chart.find((row) => row.name === "Nov 2026");
    assert.equal(november.value, 4);
    assert.equal(november.approved, 1);
    assert.equal(november.rejected, 1);
    assert.equal(november.awaitingReview, 2);
    assert.equal(
      november.approved + november.rejected + november.awaitingReview,
      november.value,
    );
    assert.equal(chart.find((row) => row.name === "Oct 2026").value, 1);
  }
});
