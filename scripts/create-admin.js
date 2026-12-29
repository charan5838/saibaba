'use strict';

/**
 * Secure Admin Account Creation Script (Neon PostgreSQL)
 * Usage: node scripts/create-admin.js
 */

const readline = require('node:readline');
const { initDatabase, withTransaction, closeDb } = require('../src/db');
const { hashPassword, validateMobile, validateEmail, validateText } = require('../src/security');
const { logAudit } = require('../src/audit');

function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, (ans) => resolve(ans)));
}

function askHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);
    let value = '';

    if (!stdin.isTTY) {
      const rl = readline.createInterface({ input: stdin, output: stdout });
      rl.question('', (ans) => {
        rl.close();
        resolve(ans);
      });
      return;
    }

    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const onData = (ch) => {
      if (ch === '\n' || ch === '\r' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u0003') {
        stdout.write('\nCancelled.\n');
        process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1);
          stdout.write('\b \b');
        }
      } else {
        value += ch;
        stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const db = await initDatabase();
  const existingAdmins = await db.all(`SELECT id, display_name, mobile FROM users WHERE role = 'admin'`);

  console.log('');
  console.log('=== Saibaba Wholesale App — Secure Admin Setup (PostgreSQL) ===');
  if (existingAdmins.length > 0) {
    console.log(`Existing admin account(s) found: ${existingAdmins.map((a) => `${a.display_name} (${a.mobile})`).join(', ')}`);
  }

  let rawName = process.env.ADMIN_NAME || '';
  let rawMobile = process.env.ADMIN_MOBILE || '';
  let rawEmail = process.env.ADMIN_EMAIL || '';
  let rawPassword = process.env.ADMIN_PASSWORD || '';

  if (!rawName || !rawMobile || !rawPassword) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!rawName) rawName = await ask(rl, 'Admin / Owner Full Name: ');
      if (!rawMobile) rawMobile = await ask(rl, 'Admin 10-digit Mobile Number (login ID): ');
      if (!rawEmail && process.env.ADMIN_EMAIL === undefined) {
        rawEmail = await ask(rl, 'Admin Email (optional, press Enter to skip): ');
      }
    } finally {
      rl.close();
    }
    if (!rawPassword) {
      rawPassword = await askHidden('Choose Strong Password (min 8 chars): ');
      const confirm = await askHidden('Confirm Password: ');
      if (rawPassword !== confirm) {
        throw new Error('Passwords do not match.');
      }
    }
  }

  const name = validateText(rawName, 'Admin name', { min: 2, max: 100 });
  const mobile = validateMobile(rawMobile, 'Mobile number');
  const email = validateEmail(rawEmail, { required: false });
  const passwordHash = hashPassword(rawPassword);

  const dupMobile = await db.get('SELECT id, role FROM users WHERE mobile = $1', [mobile]);
  if (dupMobile) {
    throw new Error(`An account with mobile ${mobile} already exists (role: ${dupMobile.role}).`);
  }
  if (email) {
    const dupEmail = await db.get('SELECT id FROM users WHERE email = $1', [email]);
    if (dupEmail) {
      throw new Error(`An account with email ${email} already exists.`);
    }
  }

  const adminId = await withTransaction(async (tx) => {
    const row = await tx.get(
      `INSERT INTO users (mobile, email, password_hash, role, display_name, is_active)
       VALUES ($1, $2, $3, 'admin', $4, TRUE)
       RETURNING id`,
      [mobile, email, passwordHash, name]
    );
    await logAudit({
      actorUserId: row.id,
      actorRole: 'admin',
      actorName: name,
      action: 'admin.created_cli',
      entityType: 'user',
      entityId: row.id,
      summary: `Created admin account via local CLI script: ${name} (${mobile})`,
      ipAddress: 'local-cli',
    }, tx);
    return row.id;
  });

  console.log('');
  console.log(`SUCCESS! Admin account created (ID #${adminId}).`);
  console.log(`  Name:   ${name}`);
  console.log(`  Mobile: ${mobile}`);
  if (email) console.log(`  Email:  ${email}`);
  console.log('You can now start the server (`node server.js`) and log in securely.');
  console.log('');
  await closeDb();
}

main().catch(async (err) => {
  console.error('\nERROR:', err.message);
  await closeDb();
  process.exit(1);
});
