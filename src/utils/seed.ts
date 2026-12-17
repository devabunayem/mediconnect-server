import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { Department } from '../models/department.model.js';
import { User } from '../models/user.model.js';

const CORE_DEPARTMENTS = [
  {
    name: 'Cardiology',
    slug: 'cardiology',
    description: 'Heart, vascular, and cardiovascular specialist consultations.',
    icon: 'HeartPulse',
  },
  {
    name: 'Neurology',
    slug: 'neurology',
    description: 'Brain, spine, and nervous system disorder diagnostics and care.',
    icon: 'Brain',
  },
  {
    name: 'Pediatrics',
    slug: 'pediatrics',
    description: 'Comprehensive medical care for infants, children, and adolescents.',
    icon: 'Baby',
  },
  {
    name: 'Dermatology',
    slug: 'dermatology',
    description: 'Skin, hair, and nail conditions treated by board-certified specialists.',
    icon: 'Sparkles',
  },
  {
    name: 'Orthopedics',
    slug: 'orthopedics',
    description: 'Bone, joint, ligament, and musculoskeletal specialist care.',
    icon: 'Bone',
  },
  {
    name: 'General Medicine',
    slug: 'general-medicine',
    description: 'Primary care, preventive health checkups, and acute illness triage.',
    icon: 'Stethoscope',
  },
];

/**
 * Ensures the default Admin account and core medical departments exist in MongoDB.
 */
export async function seedInitialData(): Promise<void> {
  const existingAdmin = await User.findOne({ email: env.adminEmail.toLowerCase() });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(env.adminPassword, 10);
    await User.create({
      name: 'MediConnect Admin',
      email: env.adminEmail.toLowerCase(),
      passwordHash,
      role: 'admin',
      verificationStatus: 'approved',
      isVerified: true,
    });
    console.log(`Seeded admin account: ${env.adminEmail}`);
  }

  for (const dept of CORE_DEPARTMENTS) {
    await Department.updateOne(
      { slug: dept.slug },
      { $setOnInsert: dept },
      { upsert: true }
    );
  }
}
