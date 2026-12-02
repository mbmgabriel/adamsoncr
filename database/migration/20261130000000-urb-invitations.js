'use strict';
module.exports = {
  async up(q, S) {
    await q.createTable('urb_invitations', {
      id: { type: S.INTEGER, primaryKey: true, autoIncrement: true },
      email: { type: S.STRING(254), allowNull: false },
      token_hash: { type: S.STRING(64), allowNull: false, unique: true },
      issuer_id: { type: S.INTEGER, allowNull: false, references: { model: 'user_accounts', key: 'id' } },
      expires_at: { type: S.DATE, allowNull: false },
      accepted_at: S.DATE,
      accepted_account_id: { type: S.INTEGER, references: { model: 'user_accounts', key: 'id' } },
      revoked_at: S.DATE,
      revoked_by: { type: S.INTEGER, references: { model: 'user_accounts', key: 'id' } },
      created_at: { type: S.DATE, allowNull: false },
      updated_at: { type: S.DATE, allowNull: false }
    });
    await q.addIndex('urb_invitations', ['email']);
  },
  async down(q) { await q.dropTable('urb_invitations'); }
};
