import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const SEED_USERNAMES = [
  'admin01',
  'reception01',
  'reception02',
  'doctor01',
  'doctor02',
  'labadmin01',
  'pharmacy01',
  'inventory01',
  'accountant01',
];

async function createAuditLog(tx: any, userId: string) {
  // Find the last hash for chaining
  const lastLog = await tx.auditLog.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { entryHash: true },
  });
  const prevHash = lastLog?.entryHash || '0'.repeat(64);
  const entry = `seed-reset:${userId}:${Date.now()}`;
  const { createHash } = await import('crypto');
  const entryHash = createHash('sha256').update(prevHash + entry).digest('hex');
  
  await tx.auditLog.create({
    data: {
      userId,
      action: 'AUTH_PASSWORD_RESET_BY_ADMIN',
      entityType: 'user',
      entityId: userId,
      metadata: { resetBy: 'script', reason: 'seed_password_mismatch_or_lockout' },
      prevHash,
      entryHash,
    },
  });
}

async function main() {
  const newPassword = process.env.NEW_PASSWORD;
  const confirm = process.argv.includes('--confirm');

  if (!newPassword) {
    console.error('ERROR: NEW_PASSWORD environment variable is required');
    process.exit(1);
  }

  console.log('=== Password Reset Script (DRY RUN) ===');
  console.log(`Target users: ${SEED_USERNAMES.join(', ')}`);
  console.log(`New password length: ${newPassword.length} chars`);
  console.log(`Mode: ${confirm ? 'LIVE (--confirm provided)' : 'DRY RUN (add --confirm to execute)'}`);
  console.log('');

  const users = await prisma.user.findMany({
    where: { username: { in: SEED_USERNAMES } },
    select: {
      id: true,
      username: true,
      passwordHash: true,
      isActive: true,
      deletedAt: true,
      failedLoginAttempts: true,
      lockedUntil: true,
      mustChangePassword: true,
      userRoles: { select: { role: { select: { code: true } } } },
    },
  });

  console.log('Users found:');
  for (const u of users) {
    const roles = u.userRoles.map((ur: any) => ur.role.code).join(', ');
    console.log(
      `  ${u.username}: roles=[${roles}], active=${u.isActive}, deleted=${!!u.deletedAt}, ` +
      `failedAttempts=${u.failedLoginAttempts}, lockedUntil=${u.lockedUntil?.toISOString() || 'none'}, ` +
      `mustChangePassword=${u.mustChangePassword}`
    );
  }
  console.log('');

  if (!confirm) {
    console.log('DRY RUN COMPLETE. No changes made.');
    console.log('To execute, run with --confirm and NEW_PASSWORD env var.');
    await prisma.$disconnect();
    return;
  }

  console.log('=== EXECUTING PASSWORD RESET ===');

  const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  const now = new Date();

  for (const u of users) {
    console.log(`\nProcessing ${u.username}...`);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: u.id },
        data: {
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          mustChangePassword: true,
          deletedAt: null,
          isActive: true,
        },
      });

      await tx.session.updateMany({
        where: { userId: u.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await createAuditLog(tx, u.id);
    });

    console.log(`  ✓ ${u.username}: password reset, locks cleared, sessions revoked, mustChangePassword=true, restored if deleted`);
  }

  console.log('\n=== ALL USERS RESET ===');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('FATAL ERROR:', e);
  process.exit(1);
});