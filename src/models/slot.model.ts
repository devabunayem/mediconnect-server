import mongoose, { Document, Schema, Types } from 'mongoose';

export type ConsultationMode = 'In-Person' | 'Online';

export interface ISlot extends Document {
  doctorId: Types.ObjectId;
  doctorName: string;
  clinicAffiliation?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  consultationFee: number;
  mode: ConsultationMode;
  isBooked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const slotSchema = new Schema<ISlot>(
  {
    doctorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorName: { type: String, required: true, trim: true },
    clinicAffiliation: { type: String, trim: true },
    date: { type: String, required: true, index: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    consultationFee: { type: Number, required: true, min: 0 },
    mode: {
      type: String,
      enum: ['In-Person', 'Online'],
      required: true,
    },
    isBooked: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

slotSchema.index({ doctorId: 1, date: 1, startTime: 1, endTime: 1 });

export const Slot = mongoose.model<ISlot>('Slot', slotSchema);
