const mongoose = require('mongoose');

const ROLES = ['contractor', 'level1', 'level2', 'level3', 'admin'];
const CATEGORIES = ['Payment delay', 'RFI or inspection delay', 'Drawing approval delay', 'Land or site hindrance', 'Utility shifting', 'Extension of time', 'Other'];
const ref = (name, required = false) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required });

// A prefix is used only by isolated integration tests, never by application startup.
function createModels(connection = mongoose, prefix = '') {
  const event = new mongoose.Schema({ key: String, actor: ref('User'), action: String, previous: mongoose.Schema.Types.Mixed, next: mongoose.Schema.Types.Mixed, at: Date, internal: { type: Boolean, default: false }, recipients: [ref('User')], delivered: { type: Boolean, default: false } }, { _id: false });
  const definitions = {
    Company: { name: { type: String, required: true, trim: true } },
    User: {
      name: { type: String, required: true, trim: true },
      email: { type: String, required: true, lowercase: true, trim: true, unique: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
      passwordHash: { type: String, required: true, select: false },
      role: { type: String, enum: ROLES, required: true },
      company: ref('Company'), packages: [ref('Package')], active: { type: Boolean, default: true }
    },
    Session: { tokenHash: { type: String, required: true, unique: true, select: false }, user: ref('User', true), expiresAt: { type: Date, required: true, index: { expires: 0 } } },
    Package: { code: { type: String, required: true, unique: true }, name: { type: String, required: true }, companies: [ref('Company')] },
    RoutingRule: { package: ref('Package', true), category: { type: String, enum: CATEGORIES, required: true }, level1: ref('User', true), level2: ref('User', true), level3: ref('User', true) },
    Holiday: { date: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}-\d{2}$/ }, name: { type: String, required: true } },
    Grievance: {
      number: { type: String, required: true, unique: true }, contractor: ref('User', true), company: ref('Company', true), package: ref('Package', true),
      category: { type: String, enum: CATEGORIES, required: true }, otherCategory: { type: String, maxlength: 240, trim: true }, subject: { type: String, required: true, maxlength: 240 }, description: { type: String, required: true },
      amount: { type: Number, min: 0 }, relatedReference: String, submittedAt: { type: Date, required: true },
      status: { type: String, enum: ['Submitted', 'Acknowledged', 'Under Review', 'Awaiting Contractor', 'Resolved', 'Closed', 'Reopened'], default: 'Submitted' },
      level: { type: Number, enum: [1, 2, 3], default: 1 }, assignedOfficer: ref('User', true),
      routingSnapshot: { level1: ref('User', true), level2: ref('User', true), level3: ref('User', true) },
      originalDeadline: Date, currentDeadline: Date, acknowledgementDeadline: Date,
      escalationReason: String,
      closureDeadline: Date,
      events: { type: [event], select: false, default: [] },
      internalNotes: { type: [{ actor: ref('User', true), text: String, at: Date }], select: false, default: [] },
      slaHistory: [{ action: String, at: Date, effectiveAt: Date, level: Number, nextLevel: Number, previousOfficer: ref('User'), nextOfficer: ref('User'), previousDeadline: Date, nextDeadline: Date, reason: String, workingDays: Number }],
      linkedGrievance: ref('Grievance'),
      messages: [{ actor: ref('User', true), text: String, at: Date }],
      history: [{ actor: ref('User', true), action: String, previous: String, next: String, at: Date }],
      pauseStartedAt: Date, pauses: [{ startedAt: Date, endedAt: Date, workingDays: Number }],
      resolvedAt: Date, closedAt: Date, satisfactionRating: { value: { type: Number, min: 1, max: 5 }, comment: { type: String, maxlength: 1000 }, submittedAt: Date, actor: ref('User') }, breached: { type: Boolean, default: false }, version: { type: Number, default: 0 }
    },
    Attachment: { grievance: ref('Grievance', true), uploadedBy: ref('User', true), name: String, mime: String, size: Number, data: { type: Buffer, select: false }, internal: { type: Boolean, default: false }, events: { type: [event], select: false, default: [] } },
    AuditLog: { eventKey: { type: String, unique: true, sparse: true }, internal: { type: Boolean, default: false }, actor: ref('User'), action: { type: String, required: true }, entity: { type: String, required: true }, entityId: mongoose.Schema.Types.ObjectId, previous: mongoose.Schema.Types.Mixed, next: mongoose.Schema.Types.Mixed, at: { type: Date, default: Date.now } },
    NotificationOutbox: { recipient: ref('User', true), grievance: ref('Grievance'), channel: { type: String, enum: ['email', 'in-app'], required: true }, message: { type: String, required: true }, eventKey: { type: String, required: true, unique: true }, readAt: Date },
    GrievanceCounter: { key: { type: String, required: true, unique: true }, value: { type: Number, required: true, min: 0 } },
    DevelopmentTestClock: { key: { type: String, default: 'development', unique: true }, enabled: { type: Boolean, default: false }, now: Date, updatedBy: ref('User') }
  };
  const models = {};
  for (const [name, definition] of Object.entries(definitions)) {
    const schema = new mongoose.Schema(definition, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
    if (name === 'User') schema.pre('validate', function () {
      if (this.role === 'contractor' && !this.company) this.invalidate('company', 'Contractors require a company');
    });
    if (name === 'RoutingRule') schema.index({ package: 1, category: 1 }, { unique: true });
    models[name] = connection.models[name] || connection.model(name, schema, prefix ? prefix + name.toLowerCase() : undefined);
  }
  return models;
}

module.exports = { createModels, ROLES, CATEGORIES };
