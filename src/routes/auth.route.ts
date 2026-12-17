import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authenticate, type AuthenticatedRequest } from '../middlewares/auth.middleware.js';
import { User, type IUser } from '../models/user.model.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter'),
  role: z.enum(['patient', 'operator']).default('patient'),
  operatorType: z.enum(['doctor', 'clinic']).optional(),
  profileImage: z.string().url().optional().or(z.literal('')),
  department: z.string().optional(),
  clinicAffiliation: z.string().optional(),
  location: z.string().optional(),
  consultationFee: z.number().nonnegative().optional(),
  experienceYears: z.number().nonnegative().optional(),
  qualifications: z.string().optional(),
  licenseNumber: z.string().optional(),
  licenseDocumentUrl: z.string().url().optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

const profileUpdateSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z.string().optional(),
  bio: z.string().optional(),
  profileImage: z.string().url().optional().or(z.literal('')),
  department: z.string().optional(),
  clinicAffiliation: z.string().optional(),
  location: z.string().optional(),
  consultationFee: z.number().nonnegative().optional(),
  experienceYears: z.number().nonnegative().optional(),
  qualifications: z.string().optional(),
  licenseNumber: z.string().optional(),
  licenseDocumentUrl: z.string().url().optional().or(z.literal('')),
});

function signToken(user: IUser): string {
  return jwt.sign(
    {
      userId: String(user._id),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

function sanitizeUser(user: IUser) {
  const obj = user.toObject();
  const { passwordHash: _removed, ...safeUser } = obj;
  return safeUser;
}

authRouter.post('/register', async (req, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
      errors: parsed.error.issues,
    });
    return;
  }

  const data = parsed.data;
  const existing = await User.findOne({ email: data.email.toLowerCase() });
  if (existing) {
    res.status(409).json({ success: false, message: 'Email is already registered' });
    return;
  }

  const passwordHash = await bcrypt.hash(data.password, 10);
  const isOperator = data.role === 'operator';

  const user = await User.create({
    ...data,
    email: data.email.toLowerCase(),
    passwordHash,
    operatorType: isOperator ? data.operatorType || 'doctor' : undefined,
    verificationStatus: isOperator ? 'pending' : 'approved',
    isVerified: !isOperator,
  });

  const token = signToken(user);

  res.status(201).json({
    success: true,
    message: 'Registration successful',
    token,
    user: sanitizeUser(user),
  });
});

authRouter.post('/login', async (req, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  const { email, password } = parsed.data;
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    res.status(401).json({ success: false, message: 'Invalid email or password' });
    return;
  }

  if (user.verificationStatus === 'suspended') {
    res.status(403).json({ success: false, message: 'Account is suspended' });
    return;
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    res.status(401).json({ success: false, message: 'Invalid email or password' });
    return;
  }

  const token = signToken(user);

  res.json({
    success: true,
    message: 'Login successful',
    token,
    user: sanitizeUser(user),
  });
});

authRouter.get('/me', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const user = await User.findById(req.user?.userId).select('-passwordHash');
  if (!user) {
    res.status(404).json({ success: false, message: 'User not found' });
    return;
  }

  res.json({ success: true, user });
});

authRouter.patch('/profile', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  const user = await User.findByIdAndUpdate(
    req.user?.userId,
    { $set: parsed.data },
    { new: true, runValidators: true }
  ).select('-passwordHash');

  if (!user) {
    res.status(404).json({ success: false, message: 'User not found' });
    return;
  }

  res.json({ success: true, message: 'Profile updated', user });
});

authRouter.post(
  '/wishlist/:doctorId',
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const user = await User.findById(req.user?.userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const doctorId = String(req.params.doctorId);
    const exists = user.savedSpecialists.some((id) => String(id) === doctorId);

    if (exists) {
      user.savedSpecialists = user.savedSpecialists.filter((id) => String(id) !== doctorId);
    } else {
      user.savedSpecialists.push(doctorId as unknown as (typeof user.savedSpecialists)[number]);
    }

    await user.save();

    res.json({
      success: true,
      saved: !exists,
      savedSpecialists: user.savedSpecialists,
    });
  }
);
