import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Router, type Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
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

const googleAuthSchema = z.object({
  credential: z.string().min(10, 'Google ID token is required'),
});

const googleClient = new OAuth2Client();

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

function getAllowedOrigins(): string[] {
  return env.clientUrl
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter((o) => o.startsWith('http://') || o.startsWith('https://'));
}

function resolveClientOrigin(candidate?: string): string {
  const allowed = getAllowedOrigins();
  const fallback = allowed[0] || 'http://localhost:3000';
  if (!candidate) return fallback;
  const clean = candidate.trim().replace(/\/$/, '');
  return allowed.includes(clean) ? clean : fallback;
}

function resolveServerOrigin(req: {
  headers: Record<string, unknown>;
  protocol: string;
  get: (name: string) => string | undefined;
}): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string'
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'https';
  const hostHeader = req.headers['x-forwarded-host'];
  const host =
    typeof hostHeader === 'string'
      ? hostHeader.split(',')[0].trim()
      : req.get('host') || 'localhost:5000';
  return `${proto}://${host}`;
}

authRouter.get('/google/start', (req, res: Response) => {
  if (!env.googleClientId || !env.googleClientSecret) {
    const clientBase = resolveClientOrigin(
      typeof req.query.origin === 'string' ? req.query.origin : undefined
    );
    res.redirect(302, `${clientBase}/login?google_error=not_configured`);
    return;
  }

  const clientBase = resolveClientOrigin(
    typeof req.query.origin === 'string' ? req.query.origin : undefined
  );
  const serverBase = resolveServerOrigin(req);
  const redirectUri = `${serverBase}/api/v1/auth/google/callback`;
  const state = Buffer.from(JSON.stringify({ origin: clientBase })).toString('base64url');

  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });

  res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

authRouter.get('/google/callback', async (req, res: Response) => {
  let clientBase = resolveClientOrigin();
  const stateParam = typeof req.query.state === 'string' ? req.query.state : '';
  if (stateParam) {
    try {
      const decoded = JSON.parse(Buffer.from(stateParam, 'base64url').toString('utf8')) as {
        origin?: string;
      };
      if (decoded.origin) {
        clientBase = resolveClientOrigin(decoded.origin);
      }
    } catch {
      // Keep default origin
    }
  }

  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (errorParam || !code) {
    res.redirect(
      302,
      `${clientBase}/login?google_error=${encodeURIComponent(errorParam || 'cancelled')}`
    );
    return;
  }

  if (!env.googleClientId || !env.googleClientSecret) {
    res.redirect(302, `${clientBase}/login?google_error=not_configured`);
    return;
  }

  try {
    const serverBase = resolveServerOrigin(req);
    const redirectUri = `${serverBase}/api/v1/auth/google/callback`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    const tokenJson = (await tokenRes.json()) as { id_token?: string; error?: string };
    if (!tokenRes.ok || !tokenJson.id_token) {
      res.redirect(302, `${clientBase}/login?google_error=token_exchange_failed`);
      return;
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: tokenJson.id_token,
      audience: env.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.email) {
      res.redirect(302, `${clientBase}/login?google_error=missing_email`);
      return;
    }

    const email = payload.email.toLowerCase();
    let user = await User.findOne({ email });
    if (user) {
      if (user.verificationStatus === 'suspended') {
        res.redirect(302, `${clientBase}/login?google_error=account_suspended`);
        return;
      }
      if (!user.profileImage && payload.picture) {
        user.profileImage = payload.picture;
        await user.save();
      }
    } else {
      const randomPassword = crypto.randomBytes(24).toString('hex');
      const passwordHash = await bcrypt.hash(randomPassword, 10);
      user = await User.create({
        name: payload.name || email.split('@')[0] || 'Patient',
        email,
        passwordHash,
        role: 'patient',
        profileImage: payload.picture || undefined,
        verificationStatus: 'approved',
        isVerified: true,
      });
    }

    const token = signToken(user);
    res.redirect(
      302,
      `${clientBase}/login?google_token=${encodeURIComponent(token)}&google_role=${encodeURIComponent(user.role)}`
    );
  } catch {
    res.redirect(302, `${clientBase}/login?google_error=oauth_failed`);
  }
});

authRouter.post('/google', async (req, res: Response) => {
  const parsed = googleAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Google credential is required',
    });
    return;
  }

  if (!env.googleClientId) {
    res.status(503).json({
      success: false,
      message: 'Google OAuth is not configured on the server',
    });
    return;
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: parsed.data.credential,
      audience: env.googleClientId,
    });
    payload = ticket.getPayload();
  } catch {
    res.status(401).json({
      success: false,
      message: 'Invalid or expired Google sign-in token',
    });
    return;
  }

  if (!payload?.email) {
    res.status(400).json({
      success: false,
      message: 'Google account email is missing',
    });
    return;
  }

  const email = payload.email.toLowerCase();
  let user = await User.findOne({ email });

  if (user) {
    if (user.verificationStatus === 'suspended') {
      res.status(403).json({ success: false, message: 'Account is suspended' });
      return;
    }
    if (!user.profileImage && payload.picture) {
      user.profileImage = payload.picture;
      await user.save();
    }
  } else {
    const randomPassword = crypto.randomBytes(24).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, 10);
    user = await User.create({
      name: payload.name || email.split('@')[0] || 'Patient',
      email,
      passwordHash,
      role: 'patient',
      profileImage: payload.picture || undefined,
      verificationStatus: 'approved',
      isVerified: true,
    });
  }

  const token = signToken(user);
  res.json({
    success: true,
    message: 'Signed in with Google',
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
  '/upload-avatar',
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const rawImage = typeof req.body?.image === 'string' ? req.body.image.trim() : '';
    if (!rawImage) {
      res.status(400).json({ success: false, message: 'Image data is required' });
      return;
    }

    if (!env.imgbbApiKey) {
      res.status(503).json({
        success: false,
        message: 'ImgBB API key is not configured on the server',
      });
      return;
    }

    const base64Payload = rawImage.includes('base64,')
      ? rawImage.split('base64,')[1] || ''
      : rawImage;

    if (!base64Payload) {
      res.status(400).json({ success: false, message: 'Invalid image payload' });
      return;
    }

    try {
      const form = new URLSearchParams();
      form.append('image', base64Payload);

      const response = await fetch(
        `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.imgbbApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        }
      );

      const json = (await response.json()) as {
        success?: boolean;
        data?: { url?: string; display_url?: string };
        error?: { message?: string };
      };

      const uploadedUrl = json.data?.display_url || json.data?.url;
      if (!response.ok || !json.success || !uploadedUrl) {
        res.status(502).json({
          success: false,
          message: json.error?.message || 'ImgBB upload failed',
        });
        return;
      }

      res.json({ success: true, url: uploadedUrl });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Failed to connect to ImgBB upload service',
      });
    }
  }
);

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
