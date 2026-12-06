const mongoose = require('mongoose');

async function connectDatabase() {
  const { MONGODB_URI } = process.env;

  if (!MONGODB_URI) {
    return { configured: false, state: 'not-configured' };
  }

  await mongoose.connect(MONGODB_URI);
  return { configured: true, state: 'connected' };
}

function getDatabaseState() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  return states[mongoose.connection.readyState] || 'unknown';
}

module.exports = { connectDatabase, getDatabaseState };
