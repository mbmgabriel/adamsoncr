const { parsePeriod } = require("../../services/dashboard/period");
const db = require("../../models");
const { summarize } = require("../../services/dashboard/analytics");

module.exports = async (req, res, next) => {
  try {
    const role = Number(req.user.role_id);
    const period = parsePeriod(req.query);
    if (![1, 2, 3, 4, 5, 6, 7, 8].includes(role))
      return res
        .status(403)
        .json({ message: "Analytics are unavailable for this account." });
    const result = await db.sequelize.transaction(async (transaction) => {
      const allResearchers = [1, 6, 7].includes(role);
      let researchWhere = {};
      if (!allResearchers) {
        const actor = await db.User.findOne({
          where: { user_account_id: req.user.id },
          attributes: ["id"],
          transaction,
        });
        if (role === 2) researchWhere = { created_by: actor?.id || 0 };
        else {
          const assignments = actor
            ? await db.Endorsements.findAll({
                where: { form_type_id: 1, endorsement_rep_id: actor.id },
                attributes: ["research_id"],
                transaction,
              })
            : [];
          researchWhere = { id: assignments.map((row) => row.research_id) };
        }
      }
      const researches = await db.Research.findAll({
        where: researchWhere,
        attributes: [
          "id",
          "created_by",
          "status_id",
          "version_number",
          "submitted_date",
          "created_at",
        ],
        transaction,
      });
      const owners =
        !allResearchers && role !== 2
          ? await db.User.findAll({
              where: {
                id: [...new Set(researches.map((row) => row.created_by))],
              },
              attributes: ["user_account_id"],
              transaction,
            })
          : [];
      const formWhere = allResearchers
        ? {}
        : {
            created_by:
              role === 2
                ? req.user.id
                : owners.map((row) => row.user_account_id),
          };
      const incentives = await db.IncentiveForms.findAll({
        where: formWhere,
        attributes: ["publication_date", "submission_date", "created_at", "status_id"],
        transaction,
      });
      const presentations = await db.RequestAssistanceForms.findAll({
        where: formWhere,
        attributes: ["conference_date", "created_at", "status_id"],
        transaction,
      });
      const projects = await db.MonitoringProject.findAll({
        where: { research_id: researches.map((row) => row.id) },
        attributes: ["id", "research_id", "created_at"],
        transaction,
      });
      const items = await db.MonitoringItem.findAll({
        where: { project_id: projects.map((row) => row.id) },
        attributes: ["project_id", "status"],
        transaction,
      });
      const endorsements = await db.Endorsements.findAll({
        where: {
          research_id: researches.map((row) => row.id),
          form_type_id: 1,
        },
        attributes: ["research_id", "status_id"],
        transaction,
      });
      const statuses = await db.StatusTables.findAll({
        attributes: ["id", "status"],
        transaction,
      });
      return {
        ...summarize({
          researches,
          incentives,
          presentations,
          projects,
          items,
          endorsements,
          statuses,
          period,
        }),
        period,
        scope: allResearchers
          ? "All researchers"
          : role === 2
            ? "Your submissions"
            : "Assigned researchers",
        updatedAt: new Date().toISOString(),
      };
    });
    res.set("Cache-Control", "private, no-store");
    return res.json(result);
  } catch (error) {
    if (error.status)
      return res.status(error.status).json({ message: error.message });
    return next(error);
  }
};
