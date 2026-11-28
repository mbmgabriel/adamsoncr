module.exports = (sequelize, DataTypes) => {
  const IncentiveFiles = sequelize.define('IncentiveFiles', {
    incentive_form_id: DataTypes.INTEGER,
    item_key: DataTypes.STRING(80),
    attachment_name: DataTypes.STRING(255),
    attachment_type: DataTypes.STRING(128),
    attachment_data: DataTypes.BLOB('long'),
  }, { tableName: 'incentive_files', defaultScope: { attributes: { exclude: ['attachment_data'] } } });
  IncentiveFiles.associate = models => {
    IncentiveFiles.belongsTo(models.IncentiveForms, { foreignKey: 'incentive_form_id' });
  };
  return IncentiveFiles;
};
