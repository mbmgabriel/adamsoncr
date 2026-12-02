module.exports = (sequelize, D) => sequelize.define('UrbInvitation', {
  email: { type: D.STRING(254), allowNull: false },
  token_hash: { type: D.STRING(64), allowNull: false, unique: true },
  issuer_id: { type: D.INTEGER, allowNull: false },
  expires_at: { type: D.DATE, allowNull: false },
  accepted_at: D.DATE,
  accepted_account_id: D.INTEGER,
  revoked_at: D.DATE,
  revoked_by: D.INTEGER
}, { tableName: 'urb_invitations', paranoid: false });
