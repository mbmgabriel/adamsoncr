'use strict';
module.exports = {
  async up(q, S) {
    await q.addColumn('incentive_forms', 'incentive_type_ids', { type: S.TEXT });
    await q.createTable('incentive_files', {
      id: { type: S.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      incentive_form_id: { type: S.INTEGER, allowNull: false, references: { model: 'incentive_forms', key: 'id' } },
      item_key: { type: S.STRING(80), allowNull: false },
      attachment_name: S.STRING(255), attachment_type: S.STRING(64), attachment_data: S.BLOB('long'),
      created_at: { type: S.DATE, allowNull: false }, updated_at: { type: S.DATE, allowNull: false }, deleted_at: S.DATE,
    });
    await q.addIndex('incentive_files', ['incentive_form_id', 'item_key'], { unique: true });
  },
  async down(q) {
    await q.dropTable('incentive_files');
    await q.removeColumn('incentive_forms', 'incentive_type_ids');
  },
};
