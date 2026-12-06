const production = () => process.env.NODE_ENV === 'production';

function assertDate(value) {
  const date = new Date(value);
  if (typeof value !== 'string' || !Number.isFinite(date.getTime())) {
    throw Object.assign(new Error('A valid simulated ISO date is required'), { status: 400 });
  }
  return date;
}

async function currentTime(models) {
  if (production()) return new Date();
  const clock = await models.DevelopmentTestClock.findOne({ key: 'development' }).lean();
  return clock?.enabled && clock.now ? new Date(clock.now) : new Date();
}

async function readClock(models) {
  const now = await currentTime(models);
  if (production()) return { enabled: false, production: true, now: new Date().toISOString() };
  const clock = await models.DevelopmentTestClock.findOne({ key: 'development' }).lean();
  return { enabled: Boolean(clock?.enabled), production: false, now: now.toISOString() };
}

async function setClock(models, value, actor) {
  if (production()) throw Object.assign(new Error('Development test clock is disabled in production'), { status: 404 });
  const now = assertDate(value);
  await models.DevelopmentTestClock.findOneAndUpdate(
    { key: 'development' },
    { $set: { key: 'development', enabled: true, now, updatedBy: actor } },
    { upsert: true, new: true, runValidators: true }
  );
  return readClock(models);
}

async function resetClock(models, actor) {
  if (production()) throw Object.assign(new Error('Development test clock is disabled in production'), { status: 404 });
  await models.DevelopmentTestClock.findOneAndUpdate(
    { key: 'development' },
    { $set: { enabled: false, now: null, updatedBy: actor } },
    { upsert: true, new: true, runValidators: true }
  );
  return readClock(models);
}

module.exports = { currentTime, readClock, setClock, resetClock, production };
