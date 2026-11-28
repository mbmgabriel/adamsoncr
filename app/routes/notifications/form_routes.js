const express = require('express');
const multer = require('multer');
const auth = require('../../middlewares/auth/verify_user_account');
const db = require('../../models');
const applications = require('../../services/notifications/applications');
const { specs } = require('../../services/notifications/service');

const parseAssistanceAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 20, fields: 1, parts: 22, fieldSize: 64 * 1024 },
}).any();

function assistanceMultipart(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  return parseAssistanceAttachment(req, res, error => {
    if (error) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        message: tooLarge ? 'The attachment must be 20 MB or smaller.' : 'Choose one attachment per proof and try again.',
      });
    }
    try {
      const fields = JSON.parse(req.body.application);
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Invalid fields');
      req.body = fields;
      req.file = req.files.find(file => file.fieldname === 'attachment');
    } catch {
      return res.status(400).json({ message: 'The request details are invalid.' });
    }
    return next();
  });
}

// Keep the existing URLs while routing creation, reads, and decisions through account-scoped handlers.
module.exports = function formRoutes(type, legacy) {
  const router = express.Router();
  const spec = specs[type];
  router.use(auth);
  if (type === 'assistance') {
    router.post('/create', assistanceMultipart, applications.createForm(type));
    router.get('/:id/proofs/:proofId/attachment', applications.downloadAssistanceAttachment);
    router.get('/:id/attachment', applications.downloadAssistanceAttachment);
  } else {
    router.post('/create', assistanceMultipart, applications.createForm(type));
    router.get('/:id/files/:itemKey', applications.downloadIncentiveAttachment);
  }
  router.get('/all', applications.listForms(type));
  router.get('/user', applications.listForms(type, true));
  router.get('/:id', applications.getForm(type));
  const owned = handler => async (req, res) => {
    try {
      const form = await db[spec.model].findOne({ where: { id: req.params.id, created_by: req.user.id } });
      if (!form) return res.status(404).json({ message: 'Application is unavailable.' });
      return handler(req, res);
    } catch { return res.status(500).json({ message: 'Application is unavailable. Please try again.' }); }
  };
  router.put('/:id', (req, res, next) => {
    if (req.body.status_id === undefined) return next();
    req.params.research_id = req.params.id;
    req.params.form_type_id = spec.formType;
    return applications.reviewForm(req, res);
  }, owned(legacy.update));
  router.delete('/:id', owned(legacy.delete));
  return router;
};
