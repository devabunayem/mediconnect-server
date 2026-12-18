import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { Department } from '../models/department.model.js';
import { Slot } from '../models/slot.model.js';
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

const VERIFIED_SPECIALISTS = [
  {
    name: 'Dr. Ahmed Hasan',
    email: 'ahmed.hasan@mediconnect.com',
    department: 'Cardiology',
    clinicAffiliation: 'MediConnect Heart Institute',
    location: 'Dhaka, Bangladesh',
    consultationFee: 95,
    experienceYears: 14,
    qualifications: 'MBBS, MD (Cardiology) · Senior Cardiologist',
    licenseNumber: 'BMDC-A48210',
    bio: 'Senior clinical cardiologist specializing in preventive cardiac imaging, arrhythmia management, and rapid telehealth consultations.',
    profileImage: '/images/doctors/doctor-1.jpg',
    averageRating: 4.95,
    totalReviews: 248,
  },
  {
    name: 'Dr. Nusrat Rahman',
    email: 'nusrat.rahman@mediconnect.com',
    department: 'Neurology',
    clinicAffiliation: 'Apex Neuro Care Clinic',
    location: 'Dhaka, Bangladesh',
    consultationFee: 110,
    experienceYears: 11,
    qualifications: 'MBBS, FCPS, MD (Neurology) · Consultant Neurologist',
    licenseNumber: 'BMDC-A52914',
    bio: 'Consultant neurologist focused on migraine protocols, neurological diagnostics, and continuous neuro-rehabilitation care.',
    profileImage: '/images/doctors/doctor-2.jpg',
    averageRating: 4.92,
    totalReviews: 194,
  },
  {
    name: 'Dr. Tariqul Islam',
    email: 'tariqul.islam@mediconnect.com',
    department: 'Orthopedics',
    clinicAffiliation: 'Square Ortho Specialist Center',
    location: 'Chattogram, Bangladesh',
    consultationFee: 85,
    experienceYears: 13,
    qualifications: 'MBBS, MS (Orthopedics) · Orthopedic Surgeon',
    licenseNumber: 'BMDC-A44109',
    bio: 'Orthopedic and joint specialist managing mobility restoration, sports injury recovery, and spinal posture care.',
    profileImage: '/images/doctors/doctor-3.jpg',
    averageRating: 4.89,
    totalReviews: 176,
  },
  {
    name: 'Dr. Farhana Kabir',
    email: 'farhana.kabir@mediconnect.com',
    department: 'Pediatrics',
    clinicAffiliation: 'Rainbow Child Care Clinic',
    location: 'Dhaka, Bangladesh',
    consultationFee: 75,
    experienceYears: 9,
    qualifications: 'MBBS, DCH, FCPS (Pediatrics) · Senior Pediatrician',
    licenseNumber: 'BMDC-A61042',
    bio: 'Dedicated pediatrician guiding families through newborn wellness, childhood nutrition, immunization milestones, and acute triage.',
    profileImage: '/images/doctors/doctor-4.jpg',
    averageRating: 4.94,
    totalReviews: 215,
  },
  {
    name: 'Dr. Rafiqul Alam',
    email: 'rafiqul.alam@mediconnect.com',
    department: 'General Medicine',
    clinicAffiliation: 'Metro General Telehealth',
    location: 'Sylhet, Bangladesh',
    consultationFee: 60,
    experienceYears: 18,
    qualifications: 'MBBS, FCPS (Medicine), MACP · Chief Physician',
    licenseNumber: 'BMDC-A31904',
    bio: 'Chief internal physician handling chronic care coordination, metabolic screenings, and primary diagnostic evaluations.',
    profileImage: '/images/doctors/doctor-5.jpg',
    averageRating: 4.88,
    totalReviews: 312,
  },
  {
    name: 'Dr. Meher Afroze',
    email: 'meher.afroze@mediconnect.com',
    department: 'Dermatology',
    clinicAffiliation: 'Aura Skin & Laser Clinic',
    location: 'Dhaka, Bangladesh',
    consultationFee: 80,
    experienceYears: 10,
    qualifications: 'MBBS, DDV (Dermatology) · Skin Specialist',
    licenseNumber: 'BMDC-A57330',
    bio: 'Board-certified dermatologist treating inflammatory skin conditions, clinical acne protocols, and pediatric dermatology.',
    profileImage: '/images/doctors/doctor-6.jpg',
    averageRating: 4.91,
    totalReviews: 168,
  },
  {
    name: 'Dr. Kamrul Hasan',
    email: 'kamrul.hasan@mediconnect.com',
    department: 'Cardiology',
    clinicAffiliation: 'Crescent Vascular Center',
    location: 'Dhaka, Bangladesh',
    consultationFee: 105,
    experienceYears: 12,
    qualifications: 'MBBS, MD (Cardiology), FSCAI · Cardiologist',
    licenseNumber: 'BMDC-A49821',
    bio: 'Cardiovascular specialist focused on hypertension optimization, echocardiogram review, and preventive cardiac planning.',
    profileImage: '/images/doctors/doctor-7.jpg',
    averageRating: 4.86,
    totalReviews: 142,
  },
  {
    name: 'Dr. Sadia Karim',
    email: 'sadia.karim@mediconnect.com',
    department: 'Pediatrics',
    clinicAffiliation: 'Beacon Family Clinic',
    location: 'Rajshahi, Bangladesh',
    consultationFee: 70,
    experienceYears: 8,
    qualifications: 'MBBS, MD (Pediatrics) · Child Care Specialist',
    licenseNumber: 'BMDC-A63815',
    bio: 'Pediatric and adolescent physician specializing in respiratory wellness, allergies, and healthy child development.',
    profileImage: '/images/doctors/doctor-8.jpg',
    averageRating: 4.85,
    totalReviews: 129,
  },
];

function offsetDateISO(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Ensures the default Admin account, core medical departments,
 * and initial verified specialist roster exist in MongoDB.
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

  const specialistHash = await bcrypt.hash('Doctor@1234', 10);
  for (let i = 0; i < VERIFIED_SPECIALISTS.length; i++) {
    const spec = VERIFIED_SPECIALISTS[i];
    let doctor = await User.findOne({ email: spec.email.toLowerCase() });

    if (!doctor) {
      doctor = await User.create({
        ...spec,
        email: spec.email.toLowerCase(),
        passwordHash: specialistHash,
        role: 'operator',
        operatorType: 'doctor',
        verificationStatus: 'approved',
        isVerified: true,
      });
    } else if (!doctor.profileImage) {
      doctor.profileImage = spec.profileImage;
      await doctor.save();
    }

    const existingSlots = await Slot.find({ doctorId: doctor._id }).select('date startTime');
    if (existingSlots.length < 10) {
      const existingKeys = new Set(existingSlots.map((s) => `${s.date}|${s.startTime}`));
      const scheduleWindows = [
        { startTime: '09:30', endTime: '10:00', mode: 'Online' as const },
        { startTime: '11:00', endTime: '11:30', mode: 'In-Person' as const },
        { startTime: '14:00', endTime: '14:30', mode: 'Online' as const },
        { startTime: '16:00', endTime: '16:30', mode: 'In-Person' as const },
        { startTime: '18:30', endTime: '19:00', mode: 'Online' as const },
      ];
      const docsToInsert = [];
      for (let day = 1; day <= 5; day++) {
        const dateStr = offsetDateISO(day);
        for (let slotIdx = 0; slotIdx < scheduleWindows.length; slotIdx++) {
          const w = scheduleWindows[slotIdx];
          if (existingKeys.has(`${dateStr}|${w.startTime}`)) continue;
          const preBooked =
            (day === 1 && slotIdx === 1) ||
            (day === 2 && slotIdx === 2) ||
            (day === 3 && slotIdx === 0);
          docsToInsert.push({
            doctorId: doctor._id,
            doctorName: doctor.name,
            clinicAffiliation: doctor.clinicAffiliation,
            date: dateStr,
            startTime: w.startTime,
            endTime: w.endTime,
            consultationFee: spec.consultationFee,
            mode: w.mode,
            isBooked: preBooked,
          });
        }
      }
      if (docsToInsert.length > 0) {
        await Slot.insertMany(docsToInsert);
      }
    }
  }
}
