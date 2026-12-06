const express = require('express');
const cors = require('cors');
const { getDatabaseState } = require('./config/database');
const { createModels } = require('./models');
const authRoutes = require('./routes/auth');
const grievanceRoutes = require('./routes/grievances');

function createApp(models = createModels()) {
const app = express();

app.use(cors());
app.use(express.json({ limit: '1500kb' }));

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    service: 'The Clear Path API',
    status: 'ok',
    database: getDatabaseState(),
    timestamp: new Date().toISOString()
  });
});

app.use('/api', authRoutes(models));
app.use('/api', grievanceRoutes(models));
app.use('/api', require('./routes/activity')(models));
app.use('/api', require('./routes/dashboard')(models));
app.use('/api', require('./routes/clock')(models));
app.use('/api', require('./routes/management')(models));
app.use('/api/admin/holidays', require('./routes/holidays')(models));
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const duplicate = error.code === 11000;
  const status = duplicate ? 409 : ['ValidationError', 'CastError', 'StrictModeError'].includes(error.name) ? 400 : error.status || 500;
  const conflictField = duplicate ? Object.keys(error.keyPattern || error.keyValue || {})[0] : null;
  const conflictMessage = { email: 'An account with this email already exists.', code: 'A package with this code already exists.', eventKey: 'This notification has already been recorded.', number: 'The grievance reference conflicted; please retry.' }[conflictField] || 'This record conflicts with existing data.';
  res.status(status).json({ message: duplicate ? conflictMessage : status === 400 ? error.message : status === 500 ? 'Internal server error' : error.message });
});
return app;
}

module.exports = createApp();
module.exports.createApp = createApp;
