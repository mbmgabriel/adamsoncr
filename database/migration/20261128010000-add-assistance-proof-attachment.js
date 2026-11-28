'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('request_assistance_forms', 'attachment_name', { type: Sequelize.STRING(255) });
    await queryInterface.addColumn('request_assistance_forms', 'attachment_type', { type: Sequelize.STRING(64) });
    await queryInterface.addColumn('request_assistance_forms', 'attachment_data', { type: Sequelize.BLOB('long') });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('request_assistance_forms', 'attachment_data');
    await queryInterface.removeColumn('request_assistance_forms', 'attachment_type');
    await queryInterface.removeColumn('request_assistance_forms', 'attachment_name');
  },
};
