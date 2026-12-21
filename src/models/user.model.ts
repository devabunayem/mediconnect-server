import mongoose, { Document, Schema, Types } from 'mongoose';
import type { OperatorType, UserRole } from '../types/user.types.js';

export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  operatorType?: OperatorType;
  profileImage?: string;
  phone?: string;
  bio?: string;
  // Operator (Doctor / Clinic) fields
  department?: string;
  clinicAffiliation?: string;
  location?: string;
  consultationFee?: number;
  experienceYears?: number;
  qualifications?: string;
  conditions?: string[];
  licenseNumber?: string;
  licenseDocumentUrl?: string;
  verificationStatus: VerificationStatus;
  isVerified: boolean;
  averageRating: number;
  totalReviews: number;
  // Patient wishlist
  savedSpecialists: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['patient', 'operator', 'admin'],
      default: 'patient',
      required: true,
    },
    operatorType: {
      type: String,
      enum: ['doctor', 'clinic'],
    },
    profileImage: { type: String, trim: true },
    phone: { type: String, trim: true },
    bio: { type: String, trim: true },
    department: { type: String, trim: true, index: true },
    clinicAffiliation: { type: String, trim: true },
    location: { type: String, trim: true, index: true },
    consultationFee: { type: Number, min: 0, index: true },
    experienceYears: { type: Number, min: 0 },
    qualifications: { type: String, trim: true },
    conditions: [{ type: String, trim: true, lowercase: true }],
    licenseNumber: { type: String, trim: true },
    licenseDocumentUrl: { type: String, trim: true },
    verificationStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      default: 'approved',
    },
    isVerified: { type: Boolean, default: false },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    totalReviews: { type: Number, default: 0, min: 0 },
    savedSpecialists: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true }
);

export const User = mongoose.model<IUser>('User', userSchema);
