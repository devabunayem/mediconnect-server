import { Router, type Request, type Response } from 'express';
import { Department } from '../models/department.model.js';
import { Slot } from '../models/slot.model.js';
import { User } from '../models/user.model.js';

export const doctorsRouter = Router();

/**
 * GET /api/v1/doctors
 * Compound query, multi-field filtering, sorting, and server-side pagination.
 */
doctorsRouter.get('/doctors', async (req: Request, res: Response) => {
  const {
    search,
    department,
    minFee,
    maxFee,
    location,
    featured,
    sort = 'rating',
    page = '1',
    limit = '9',
  } = req.query as Record<string, string | undefined>;

  const filter: Record<string, unknown> = {
    role: 'operator',
    verificationStatus: 'approved',
  };

  if (featured === 'true') {
    filter.isVerified = true;
  }

  if (department) {
    filter.department = { $regex: new RegExp(`^${department}$`, 'i') };
  }

  if (location) {
    filter.location = { $regex: new RegExp(location, 'i') };
  }

  if (minFee || maxFee) {
    const feeFilter: Record<string, number> = {};
    if (minFee && !Number.isNaN(Number(minFee))) feeFilter.$gte = Number(minFee);
    if (maxFee && !Number.isNaN(Number(maxFee))) feeFilter.$lte = Number(maxFee);
    if (Object.keys(feeFilter).length > 0) {
      filter.consultationFee = feeFilter;
    }
  }

  if (search) {
    const regex = new RegExp(search, 'i');
    filter.$or = [
      { name: regex },
      { department: regex },
      { qualifications: regex },
      { clinicAffiliation: regex },
      { location: regex },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(50, Math.max(1, Number(limit) || 9));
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
      .limit(limitNum),
    User.countDocuments(filter),
  ]);

  res.json({
    success: true,
    doctors,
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

  const slots = await Slot.find({
    doctorId: doctor._id,
    isBooked: false,
  }).sort({ date: 1, startTime: 1 });

  res.json({ success: true, doctor, slots });
});

doctorsRouter.get('/departments', async (_req: Request, res: Response) => {
  const departments = await Department.find({ isActive: true }).sort({ name: 1 });
  res.json({ success: true, departments });
});
