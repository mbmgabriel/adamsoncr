const { Op, fn, col, where } = require('sequelize');
const db = require('../../models');

// All identity writers take these transaction-held update locks first, in ID order.
// MSSQL ignores Sequelize's lock option; it requires an explicit UPDLOCK hint.
async function lockAccounts(transaction) {
  await db.UserRole.findAll({ order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
    ...(db.sequelize.getDialect() === 'mssql' ? { tableHint: db.Sequelize.TableHints.UPDLOCK } : {}), logging: false });
}
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
function emailWhere(email) {
  return where(fn('LOWER', fn('TRIM', col('email'))), normalizeEmail(email));
}
async function existingIdentity(email, username, transaction, excludeId) {
  return db.UserAccount.findOne({
    where: { [Op.or]: [emailWhere(email), ...(username ? [{ username }] : [])],
      ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) },
    paranoid: false, transaction, logging: false
  });
}
module.exports = { lockAccounts, normalizeEmail, existingIdentity };
