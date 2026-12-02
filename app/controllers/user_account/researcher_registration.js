const bcrypt = require('bcrypt');
const { Colleges, Departments, User, UserAccount, UserRole, sequelize } = require('../../models');

const { lockAccounts, existingIdentity } = require('../../services/accounts/identity');
const RESEARCHER_ROLE_ID = 2;
const text = value => typeof value === 'string' ? value.trim() : '';

async function options(req, res, next) {
  try {
    const [colleges, departments] = await Promise.all([
      Colleges.findAll({ where: { active: true }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
      Departments.findAll({
        where: { active: true },
        attributes: ['id', 'dept_name', 'college_id'],
        order: [['dept_name', 'ASC']]
      })
    ]);
    const activeColleges = new Set(colleges.map(college => college.id));
    const eligibleDepartments = departments.filter(department => activeColleges.has(department.college_id));
    const eligibleColleges = new Set(eligibleDepartments.map(department => department.college_id));
    res.json({
      colleges: colleges.filter(college => eligibleColleges.has(college.id)),
      departments: eligibleDepartments
    });
  } catch (error) {
    next(error);
  }
}

async function register(req, res, next) {
  const body = req.body || {};
  const username = text(body.username);
  const email = text(body.email).toLowerCase();
  const first_name = text(body.first_name);
  const last_name = text(body.last_name);
  const contact_number = text(body.contact_number);
  const password = typeof body.password === 'string' ? body.password : '';
  const dept_id = /^[1-9]\d*$/.test(String(body.dept_id)) ? Number(body.dept_id) : 0;

  if (!/^[a-z0-9_.-]{3,64}$/i.test(username)) {
    return res.status(400).json({ message: 'Use 3–64 letters, numbers, dots, underscores, or hyphens for your username.' });
  }
  if (!first_name || !last_name || first_name.length > 100 || last_name.length > 100) {
    return res.status(400).json({ message: 'Enter your first and last names, up to 100 characters each.' });
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ message: 'Use a password with at least 8 characters and at most 72 bytes.' });
  }
  if (contact_number.length > 32 || !Number.isSafeInteger(dept_id) || dept_id < 1) {
    return res.status(400).json({ message: 'Select your department and enter a phone number of up to 32 characters if provided.' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await sequelize.transaction(async transaction => {
      // Use the same identity lock order as admin writes and invitation acceptance.
      await lockAccounts(transaction);
      const role = await UserRole.findByPk(RESEARCHER_ROLE_ID, { transaction, lock: transaction.LOCK.UPDATE });
      if (role?.role_name?.toLowerCase() !== 'researcher') return 'unavailable';

      const department = await Departments.findOne({ where: { id: dept_id, active: true }, transaction });
      const college = department?.college_id && await Colleges.findOne({
        where: { id: department.college_id, active: true },
        transaction
      });
      if (!college) return 'department';

      const existing = await existingIdentity(email, username, transaction);
      if (existing) return 'duplicate';

      const account = await UserAccount.create({
        username, email, password: passwordHash, role_id: role.id, active: true
      }, { transaction });
      await User.create({
        user_account_id: account.id, first_name, last_name, contact_number, dept_id
      }, { transaction });
      return 'created';
    });

    if (result === 'department') {
      return res.status(400).json({ message: 'Select a department in an active college.' });
    }
    if (result === 'duplicate') {
      return res.status(409).json({ message: 'That username or email is already in use.' });
    }
    if (result === 'unavailable') {
      return res.status(503).json({ message: 'Researcher registration is temporarily unavailable.' });
    }
    return res.status(201).json({ message: 'Your researcher account is ready. You can sign in now.' });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError' || error.message === 'User Already Exists.') {
      return res.status(409).json({ message: 'That username or email is already in use.' });
    }
    return next(error);
  }
}

module.exports = { options, register };
