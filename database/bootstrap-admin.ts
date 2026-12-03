import '../backend/node_modules/dotenv/config';
import * as argon2 from '../backend/node_modules/argon2';
import { PrismaClient } from '../backend/node_modules/.prisma/client';

const prisma = new PrismaClient();

/**
 * One-time protected server-side Super Admin bootstrap.
 * Requires BOOTSTRAP_ADMIN_USERNAME, BOOTSTRAP_ADMIN_PASSWORD (min 12 chars),
 * and BOOTSTRAP_ADMIN_NAME in environment variables.
 * Refuses to create a duplicate Super Admin if one already exists.
 */
async function bootstrapSuperAdmin() {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || null;

  if (!username || !password || !fullName) {
    throw new Error(
      'BOOTSTRAP_ADMIN_USERNAME, BOOTSTRAP_ADMIN_PASSWORD, and BOOTSTRAP_ADMIN_NAME must all be set.',
    );
  }
  if (password.length < 12) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters.');
  }

  const superAdminRole = await prisma.role.findUnique({
    where: { code: 'SUPER_ADMIN' },
  });
  if (!superAdminRole) {
    throw new Error(
      'SUPER_ADMIN role not found. Ensure database roles are initialized first.',
    );
  }

  const existingSuperAdmin = await prisma.userRole.findFirst({
    where: {
      roleId: superAdminRole.id,
      user: { deletedAt: null },
    },
  });
  if (existingSuperAdmin) {
    throw new Error(
      'Bootstrap aborted: a SUPER_ADMIN account already exists.',
    );
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        username,
        fullName,
        email,
        passwordHash,
        isActive: true,
        mustChangePassword: false,
      },
    });
    await tx.userRole.create({
      data: { userId: created.id, roleId: superAdminRole.id },
    });
    await tx.auditLog.create({
      data: {
        userId: created.id,
        action: 'SUPER_ADMIN_BOOTSTRAPPED',
        entityType: 'user',
        entityId: created.id,
        metadata: { username: created.username },
      },
    });
    return created;
  });

  console.log(`Initial SUPER_ADMIN created: ${user.username} (${user.id})`);
}

bootstrapSuperAdmin()
  .catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
