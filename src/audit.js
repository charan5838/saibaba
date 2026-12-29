'use strict';

const { getDb } = require('./db');

async function logAudit({
  actorUserId = null,
  actorRole = null,
  actorName = null,
  action,
  entityType = null,
  entityId = null,
  summary,
  details = null,
  ipAddress = null,
}, db = getDb()) {
  try {
    await db.run(
      `INSERT INTO audit_logs (
        actor_user_id, actor_role, actor_name, action, entity_type, entity_id, summary, details_json, ip_address
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        actorUserId,
        actorRole,
        actorName,
        action,
        entityType,
        entityId,
        summary,
        details ? JSON.stringify(details) : null,
        ipAddress,
      ]
    );
  } catch (err) {
    console.error('[Audit Log Error]', err);
  }
}

module.exports = { logAudit };
