import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IChatAttachment {
  id: string;
  name: string;
  size: number;
}

export interface IChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: IChatAttachment[];
  department?: string | null;
  urgency?: 'None' | 'Routine' | 'Soon' | 'Emergency';
  doctorIds?: Types.ObjectId[];
  stopped?: boolean;
  createdAt: Date;
}

export interface IChatSession extends Document {
  userId: Types.ObjectId;
  title: string;
  messages: IChatMessageItem[];
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<IChatAttachment>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    size: { type: Number, default: 0 },
  },
  { _id: false }
);

const messageSchema = new Schema<IChatMessageItem>(
  {
    id: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    text: { type: String, required: true },
    attachments: { type: [attachmentSchema], default: [] },
    department: { type: String, default: null },
    urgency: {
      type: String,
      enum: ['None', 'Routine', 'Soon', 'Emergency'],
      default: 'None',
    },
    doctorIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    stopped: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const chatSessionSchema = new Schema<IChatSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true }
);

chatSessionSchema.index({ userId: 1, updatedAt: -1 });

export const ChatSession = mongoose.model<IChatSession>('ChatSession', chatSessionSchema);
