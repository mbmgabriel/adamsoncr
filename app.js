const createError = require('http-errors');
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const bodyParser = require('body-parser');
const cors = require('cors');
const helmet = require("helmet");
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');
const logger = require('morgan');
require('dotenv').config()
const routes = require('./app/routes/routes');
//const routes = require('./app/routes/routes');
const { swaggerDocument } = require('./docs/swagger');
const app = express();
// Trust only explicitly configured proxy IPs/CIDRs, never arbitrary forwarded headers.
if (process.env.TRUSTED_PROXY_CIDRS) {
  const proxies = process.env.TRUSTED_PROXY_CIDRS.split(',').map(value => value.trim()).filter(Boolean);
  if (!proxies.length || proxies.some(value => /^(true|false|\d+)$/i.test(value))) throw new Error('TRUSTED_PROXY_CIDRS must contain proxy IPs or CIDRs');
  app.set('trust proxy', proxies);
}

app.set('views', path.join(__dirname, 'app/views'));
app.set('view engine', 'pug');

const isProduction = process.env.NODE_ENV === 'production';
const invitationPath = req => String(req.originalUrl || req.url || '').split('?')[0];
const isInvitationRequest = req => /^\/api\/v1\/(admin\/urb-invitations(?:\/|$)|user\/(?:urb-invitations\/validate|register\/urb)(?:\/|$))/.test(invitationPath(req));
app.use((req, res, next) => {
  if (isInvitationRequest(req)) res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
});
app.use(logger(isProduction ? 'combined' : 'dev', { skip: isInvitationRequest }));
logger.token('invitation-path', invitationPath);
app.use(logger(':method :invitation-path :status :response-time ms', { skip: req => !isInvitationRequest(req) }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(bodyParser.json());

app.use(helmet());
app.use(helmet.crossOriginResourcePolicy({ policy: "cross-origin" }));
if (isProduction && !process.env.FRONTEND_URL) {
  throw new Error('FRONTEND_URL must be set to the public frontend origin in production');
}
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3002' }));

app.use(bodyParser.urlencoded({
  extended: true,
  limit: '500mb',
  parameterLimit: 100000,
}));



app.use('/api/v1', routes);

const swaggerSpec = swaggerJsdoc({
  definition: swaggerDocument,
  apis: ['./app/routes/*/*.js', './_v2/routes/*.js', './app/schemas/*/*.js'],
});

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  swaggerOptions: {
    docExpansion: "none",
    persistAuthorization: true
  }
}));

app.get('docs.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});

app.use('/', express.static('storage'))

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404));
});

// error handler
app.use(function (err, req, res, next) {
  // set locals, only providing error in development
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  // render the error page
  res.status(err.status || 500);
  res.json({ error: isInvitationRequest(req) ? { message: err.status && err.status < 500 ? 'Invalid invitation request.' : 'The invitation operation could not be completed.' } : isProduction ? { message: err.status && err.status < 500 ? err.message : 'Internal server error' } : err });
});

// app.use(express.static(path.join(__dirname, '/storage')));
module.exports = app;
