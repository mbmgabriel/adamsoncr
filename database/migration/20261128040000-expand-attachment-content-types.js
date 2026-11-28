'use strict';
const tables = ['request_assistance_forms', 'c_assistance_form_proofs', 'incentive_files'];
module.exports = {
  async up(q, S) {
    for (const table of tables) await q.changeColumn(table, 'attachment_type', { type: S.STRING(128) });
  },
  async down(q, S) {
    for (const table of tables) await q.changeColumn(table, 'attachment_type', { type: S.STRING(64) });
  },
};
