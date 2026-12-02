'use strict';

const fields = ['director_account_id', 'final_approved_by', 'final_approved_at', 'legacy_clearance'];

module.exports = {
  async up(query, DataTypes) {
    await query.addColumn('monitoring_projects', fields[0], { type: DataTypes.INTEGER });
    await query.addColumn('monitoring_projects', fields[1], { type: DataTypes.INTEGER });
    await query.addColumn('monitoring_projects', fields[2], { type: DataTypes.DATE });
    await query.addColumn('monitoring_projects', fields[3], { type: DataTypes.BOOLEAN, defaultValue: false, allowNull: false });
    await query.sequelize.query(`
      UPDATE monitoring_projects SET legacy_clearance = 1
      WHERE id IN (SELECT project_id FROM monitoring_clearances WHERE deleted_at IS NULL)
        AND EXISTS (SELECT 1 FROM monitoring_items WHERE project_id = monitoring_projects.id AND deleted_at IS NULL AND status = 'complete')
        AND NOT EXISTS (SELECT 1 FROM monitoring_items WHERE project_id = monitoring_projects.id AND deleted_at IS NULL AND status NOT IN ('complete', 'na'))
    `);
  },
  async down(query) {
    for (const field of [...fields].reverse()) await query.removeColumn('monitoring_projects', field);
  }
};
