import { Router, type Request, type Response } from 'express';
import { Department } from '../models/department.model.js';
import { Slot } from '../models/slot.model.js';
import { User } from '../models/user.model.js';
import { getDhakaNow, isSlotInPast } from '../utils/time.js';

export const doctorsRouter = Router();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * GET /api/v1/doctors
 * Compound query, multi-field filtering, slot-mode matching, sorting, and pagination.
 */
doctorsRouter.get('/doctors', async (req: Request, res: Response) => {
  const {
    search,
    department,
    departments,
    condition,
    minFee,
    maxFee,
    minRating,
    minExperience,
    mode,
    location,
    featured,
    sort = 'rating',
    page = '1',
    limit = '12',
  } = req.query as Record<string, string | undefined>;

  const filter: Record<string, unknown> = {
    role: 'operator',
    verificationStatus: 'approved',
  };

  if (featured === 'true') {
    filter.isVerified = true;
  }

  const deptList = (departments || department || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (deptList.length > 0) {
    filter.department = {
      $in: deptList.map((d) => new RegExp(`^${escapeRegex(d)}$`, 'i')),
    };
  }

  if (location) {
    filter.location = { $regex: new RegExp(escapeRegex(location.trim()), 'i') };
  }

  if (minFee || maxFee) {
    const feeFilter: Record<string, number> = {};
    if (minFee && !Number.isNaN(Number(minFee))) feeFilter.$gte = Number(minFee);
    if (maxFee && !Number.isNaN(Number(maxFee))) feeFilter.$lte = Number(maxFee);
    if (Object.keys(feeFilter).length > 0) {
      filter.consultationFee = feeFilter;
    }
  }

  if (minRating && !Number.isNaN(Number(minRating))) {
    filter.averageRating = { $gte: Number(minRating) };
  }

  if (minExperience && !Number.isNaN(Number(minExperience))) {
    filter.experienceYears = { $gte: Number(minExperience) };
  }

  if (mode) {
    const modes = mode
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m === 'Online' || m === 'In-Person');
    if (modes.length > 0) {
      const slotDoctorIds = await Slot.distinct('doctorId', {
        mode: { $in: modes },
        isBooked: false,
      });
      filter._id = { $in: slotDoctorIds };
    }
  }

  if (condition) {
    filter.conditions = { $regex: new RegExp(escapeRegex(condition.trim()), 'i') };
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [
      { name: regex },
      { department: regex },
      { qualifications: regex },
      { clinicAffiliation: regex },
      { location: regex },
      { bio: regex },
      { conditions: regex },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(50, Math.max(1, Number(limit) || 12));
  const skip = (pageNum - 1) * limitNum;

  let sortOption: Record<string, 1 | -1> = { averageRating: -1, totalReviews: -1 };
  if (sort === 'fee_asc') sortOption = { consultationFee: 1 };
  else if (sort === 'fee_desc') sortOption = { consultationFee: -1 };
  else if (sort === 'experience') sortOption = { experienceYears: -1 };

  const [doctors, total] = await Promise.all([
    User.find(filter)
      .select('-passwordHash -savedSpecialists')
      .sort(sortOption)
      .skip(skip)
      .limit(limitNum)
      .lean(),
    User.countDocuments(filter),
  ]);

  const doctorIds = doctors.map((doc) => doc._id);
  const { date: today } = getDhakaNow();
  const upcomingOpenSlots =
    doctorIds.length > 0
      ? await Slot.find({
          doctorId: { $in: doctorIds },
          isBooked: false,
          date: { $gte: today },
        })
          .sort({ date: 1, startTime: 1 })
          .select('doctorId date startTime mode')
          .lean()
      : [];

  const slotMap = new Map<
    string,
    { openSlotsCount: number; availableModes: string[]; nextSlotDate: string | null }
  >();
  for (const s of upcomingOpenSlots) {
    if (isSlotInPast(s.date, s.startTime)) continue;
    const key = String(s.doctorId);
    const entry = slotMap.get(key) || {
      openSlotsCount: 0,
      availableModes: [],
      nextSlotDate: null,
    };
    entry.openSlotsCount += 1;
    if (!entry.availableModes.includes(s.mode)) {
      entry.availableModes.push(s.mode);
    }
    if (!entry.nextSlotDate) {
      entry.nextSlotDate = s.date;
    }
    slotMap.set(key, entry);
  }

  const enrichedDoctors = doctors.map((doc) => {
    const slotInfo = slotMap.get(String(doc._id));
    return {
      ...doc,
      openSlotsCount: slotInfo?.openSlotsCount ?? 0,
      availableModes: slotInfo?.availableModes ?? [],
      nextSlotDate: slotInfo?.nextSlotDate ?? null,
    };
  });

  res.json({
    success: true,
    doctors: enrichedDoctors,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
  });
});

doctorsRouter.get('/doctors/:id', async (req: Request, res: Response) => {
  const doctor = await User.findOne({
    _id: req.params.id,
    role: 'operator',
  }).select('-passwordHash -savedSpecialists');

  if (!doctor) {
    res.status(404).json({ success: false, message: 'Specialist not found' });
    return;
  }

  const rawSlots = await Slot.find({
    doctorId: doctor._id,
  })
    .sort({ date: 1, startTime: 1 })
    .lean();

  // Auto-mark past slots as unavailable/booked so patients cannot book elapsed times
  const slots = rawSlots.map((slot) => {
    const expired = isSlotInPast(slot.date, slot.startTime);
    return {
      ...slot,
      isBooked: slot.isBooked || expired,
      isPast: expired,
    };
  });

  res.json({ success: true, doctor, slots });
});

doctorsRouter.get('/departments', async (_req: Request, res: Response) => {
  const departments = await Department.find({ isActive: true }).sort({ name: 1 });
  res.json({ success: true, departments });
});
