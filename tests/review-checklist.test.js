const test = require("node:test");
const assert = require("node:assert/strict");
const {
  REVIEW_SECTION_KEYS,
  requireReviewedSections,
} = require("../app/services/research/review-checklist");

for (const role of [3, 4, 5, 8]) {
  test(`role ${role} must confirm every review section before endorsement or approval`, () => {
    for (const action of ["endorse", "approve_urb"]) {
      for (const sections of [
        undefined,
        [],
        REVIEW_SECTION_KEYS.slice(1),
        [...REVIEW_SECTION_KEYS.slice(1), REVIEW_SECTION_KEYS[1]],
        [...REVIEW_SECTION_KEYS.slice(1), "unknown"],
      ]) {
        assert.throws(
          () => requireReviewedSections(role, action, sections),
          (error) => error.status === 400,
        );
      }
      assert.doesNotThrow(() =>
        requireReviewedSections(
          role,
          action,
          [...REVIEW_SECTION_KEYS].reverse(),
        ),
      );
    }
    assert.doesNotThrow(() =>
      requireReviewedSections(role, "request_revision"),
    );
  });
}

test("CRD staff and director actions are exempt from section confirmations", () => {
  for (const role of [6, 7])
    for (const action of ["endorse", "approve_urb", "complete"]) {
      assert.doesNotThrow(() => requireReviewedSections(role, action));
    }
});

test('review remarks are excluded from the required sections', () => {
  assert.equal(REVIEW_SECTION_KEYS.length, 8);
  assert.equal(REVIEW_SECTION_KEYS.includes('review_remarks'), false);
  assert.doesNotThrow(() => requireReviewedSections(3, 'endorse', REVIEW_SECTION_KEYS));
  assert.doesNotThrow(() => requireReviewedSections(3, 'endorse', [...REVIEW_SECTION_KEYS, 'review_remarks']));
});
