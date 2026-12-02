const test = require('node:test');
const assert = require('node:assert/strict');
const { Sequelize } = require('sequelize');
const db = require('../app/models');
const { lockAccounts } = require('../app/services/accounts/identity');

test('the shared identity mutex generates transaction-held update locks on MySQL and MSSQL', async () => {
  const originalFind = db.UserRole.findAll;
  const originalDialect = db.sequelize.getDialect;
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  try {
    for (const dialect of ['mysql', 'mssql']) {
      const generator = new Sequelize('test', 'test', 'test', { dialect, logging: false });
      try {
        db.sequelize.getDialect = () => dialect;
        db.UserRole.findAll = async options => {
          assert.equal(options.transaction, transaction);
          const sql = generator.dialect.queryGenerator.selectQuery('user_roles', options);
          assert.match(sql, dialect === 'mysql' ? /FOR UPDATE/ : /WITH \(UPDLOCK\)/);
          assert.match(sql, /ORDER BY.*id.*ASC/);
        };
        await lockAccounts(transaction);
      } finally { await generator.close(); }
    }
  } finally {
    db.UserRole.findAll = originalFind;
    db.sequelize.getDialect = originalDialect;
  }
});
