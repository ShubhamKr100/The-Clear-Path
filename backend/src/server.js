require('dotenv').config();

const app = require('./app');
const { connectDatabase } = require('./config/database');
const { createModels } = require('./models');
const { startEscalationWorker } = require('./services/escalation');
const { currentTime } = require('./services/clock');

const port = process.env.PORT || 5000;

async function startServer() {
  try {
    const database = await connectDatabase();
    if (database.configured) {
      console.log('MongoDB connected.');
    } else {
      console.log('MongoDB is not configured. Copy .env.example to .env to enable it.');
    }

    app.listen(port, () => {
      if (database.configured) {
        const models = createModels();
        startEscalationWorker(models, 30000, () => currentTime(models));
      }
      console.log(`The Clear Path API listening on http://localhost:${port}`);
    });
  } catch (error) {
    console.error('Unable to connect to MongoDB:', error.message);
    process.exit(1);
  }
}

startServer();
