const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parsePeriod,
  withinPeriod,
} = require("../app/services/dashboard/period");
const { summarize } = require("../app/services/dashboard/analytics");

test("resolves month and quarter bounds including leap years and year-end", () => {
  assert.deepEqual(parsePeriod({ period: "month", month: "2024-02" }), {
    type: "month",
    start: "2024-02-01",
    end: "2024-02-29",
    label: "February 2024",
  });
  assert.deepEqual(
    parsePeriod({ period: "quarter", year: "2026", quarter: "4" }),
    {
      type: "quarter",
      start: "2026-10-01",
      end: "2026-12-31",
      label: "Q4 2026",
    },
  );
});

test("rejects invalid, missing, and reversed ranges", () => {
  for (const query of [
    { period: "month", month: "2026-13" },
    { period: "quarter", year: "2026", quarter: "5" },
    { period: "range", from: "2026-02-30", to: "2026-03-01" },
    { period: "range", from: "2026-11-28", to: "2026-11-27" },
    { period: "range" },
    { period: "unsupported" },
  ]) {
    assert.throws(
      () => parsePeriod(query),
      (error) => error.status === 400,
    );
  }
});

test("includes both date boundaries in Manila and handles undated records", () => {
  const period = parsePeriod({
    period: "range",
    from: "2026-11-01",
    to: "2026-11-30",
  });
  const matches = (value) =>
    withinPeriod({ created_at: value }, ["created_at"], period);
  assert.equal(matches("2026-10-31T16:00:00Z"), true);
  assert.equal(matches("2026-11-30T15:59:59Z"), true);
  assert.equal(matches("2026-11-30T16:00:00Z"), false);
  assert.equal(matches("2026-10-31T15:59:59Z"), false);
  assert.equal(matches(null), false);
  assert.equal(withinPeriod({}, ["created_at"], parsePeriod()), true);
});

test("filters each source by its date while monitoring uses enrollment dates", () => {
  const data = summarize({
    period: parsePeriod({ period: "month", month: "2026-11" }),
    researches: [
      { id: 1, status_id: 2, submitted_date: "2026-10-01" },
      { id: 2, status_id: 1, created_at: "2026-11-01" },
    ],
    incentives: [
      { publication_date: "2026-10-10", submission_date: "2026-11-01" },
      { submission_date: "2026-11-02" },
    ],
    presentations: [
      { conference_date: "2026-11-10", created_at: "2026-10-01" },
      { conference_date: "2026-12-10" },
    ],
    projects: [{ id: 1, research_id: 1, created_at: "2026-11-05" }],
    items: [{ project_id: 1, status: "complete" }],
    endorsements: [],
    statuses: [{ id: 1, status: "On-going" }],
  });
  assert.deepEqual(data.totals, {
    publishedResearch: 1,
    presentedResearch: 1,
    researchProposals: 1,
    applicationsReviewed: 1,
    completedProjects: 1,
  });
  assert.equal(data.charts.monitoring[0].value, 1);
  assert.equal(data.charts.published[0].name, "Nov 2026");
});
