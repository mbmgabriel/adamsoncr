'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('c_assistance_form_proofs', 'attachment_name', { type: Sequelize.STRING(255) });
    await queryInterface.addColumn('c_assistance_form_proofs', 'attachment_type', { type: Sequelize.STRING(64) });
    await queryInterface.addColumn('c_assistance_form_proofs', 'attachment_data', { type: Sequelize.BLOB('long') });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('c_assistance_form_proofs', 'attachment_data');
    await queryInterface.removeColumn('c_assistance_form_proofs', 'attachment_type');
    await queryInterface.removeColumn('c_assistance_form_proofs', 'attachment_name');
  },
};
