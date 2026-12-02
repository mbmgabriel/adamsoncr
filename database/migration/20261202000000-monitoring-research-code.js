'use strict';

const prefixes = {
  'adamson center for executive studies (aces)': 'ACES',
  'basic education department': 'BED',
  'college of architecture': 'COA',
  'college of business administration': 'CBA',
  'college of computing and information technology': 'CCIT',
  'college of education & liberal arts': 'CELA',
  'college of engineering': 'COE',
  'college of law': 'COL',
  'college of nursing': 'CON',
  'college of pharmacy': 'COP',
  'college of science': 'COS',
  'institute of religious education': 'IRED',
  'svst-st. vincent school of theology': 'SVST'
};

const normalize = value => String(value || '').trim().toUpperCase();
const valid = value => /^[A-Z][A-Z0-9]{1,11}$/.test(value);

module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async transaction => {
      await q.addColumn('monitoring_projects', 'research_code', { type: S.STRING(32) }, { transaction });
      const options = { transaction, type: S.QueryTypes.SELECT };
      const colleges = await q.sequelize.query('SELECT id, name, initials FROM colleges WHERE deleted_at IS NULL', options);
      const used = new Set(colleges.map(college => normalize(college.initials)));
      for (const college of colleges) {
        const prefix = prefixes[String(college.name).trim().toLowerCase()];
        if (!prefix || normalize(college.initials) || used.has(prefix)) continue;
        await q.bulkUpdate('colleges', { initials: prefix }, { id: college.id }, { transaction });
        college.initials = prefix;
        used.add(prefix);
      }
      const projects = await q.sequelize.query('SELECT id, research_id, snapshot FROM monitoring_projects WHERE deleted_at IS NULL', options);
      for (const project of projects) {
        const name = normalize(JSON.parse(project.snapshot).college);
        const matches = colleges.filter(college => name && normalize(college.name) === name);
        const prefix = normalize(matches[0]?.initials);
        if (matches.length !== 1 || !valid(prefix) ||
            colleges.filter(college => normalize(college.initials) === prefix).length !== 1) continue;
        const code = prefix + '-RP-' + String(project.research_id).padStart(6, '0');
        await q.bulkUpdate('monitoring_projects', { research_code: code }, { id: project.id }, { transaction });
      }
    });
  },

  async down(q) {
    await q.removeColumn('monitoring_projects', 'research_code');
  }
};
