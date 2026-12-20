import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  authenticate,
  type AuthenticatedRequest,
} from '../middlewares/auth.middleware.js';
import { ChatSession } from '../models/chat-session.model.js';
import { Department } from '../models/department.model.js';
import { Slot } from '../models/slot.model.js';
import { User } from '../models/user.model.js';
import type { JwtPayload } from '../types/user.types.js';
import { getDhakaNow, isSlotInPast } from '../utils/time.js';

export const aiRouter = Router();

const attachmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number().nonnegative(),
});

const triageSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a message'),
  sessionId: z.string().optional(),
  attachments: z.array(attachmentSchema).max(6).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .max(16)
    .optional(),
});

function getOptionalUserId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  try {
    const decoded = jwt.verify(authHeader.slice(7), env.jwtSecret) as JwtPayload;
    return decoded.userId || null;
  } catch {
    return null;
  }
}

function buildSessionTitle(message: string): string {
  const clean = message.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Consultation Chat';
  return clean.length > 52 ? `${clean.slice(0, 49)}...` : clean;
}

interface ParsedTriage {
  department: string;
  urgency: 'Routine' | 'Soon' | 'Emergency';
  guidance: string;
  nextSteps: string[];
}

interface ParsedChat {
  reply: string;
  suggestedDoctorIds: string[];
  department: string | null;
  urgency: 'None' | 'Routine' | 'Soon' | 'Emergency';
}

interface SlotSummary {
  openSlotsCount: number;
  availableModes: string[];
  nextSlot: {
    date: string;
    startTime: string;
    endTime: string;
    mode: string;
  } | null;
}

function extractJsonObject(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  return jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;
}

function parseTriageJsonResponse(raw: string, allowedDepartments: string[]): ParsedTriage {
  const parsed = JSON.parse(extractJsonObject(raw)) as Partial<ParsedTriage>;
  const matchedDept =
    allowedDepartments.find(
      (d) => d.toLowerCase() === String(parsed.department || '').trim().toLowerCase()
    ) ||
    allowedDepartments.find((d) => d.toLowerCase().includes('general')) ||
    'General Medicine';

  const urgency: ParsedTriage['urgency'] =
    parsed.urgency === 'Emergency' || parsed.urgency === 'Soon'
      ? parsed.urgency
      : 'Routine';

  return {
    department: matchedDept,
    urgency,
    guidance:
      typeof parsed.guidance === 'string' && parsed.guidance.trim()
        ? parsed.guidance.trim()
        : `Based on your message, consulting a verified ${matchedDept} specialist is recommended.`,
    nextSteps: Array.isArray(parsed.nextSteps)
      ? parsed.nextSteps.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
      : [],
  };
}

function parseChatJsonResponse(
  raw: string,
  validDoctorIds: Set<string>,
  allowedDepartments: string[]
): ParsedChat {
  const parsed = JSON.parse(extractJsonObject(raw)) as Partial<ParsedChat>;

  const reply =
    typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : 'I am here to help you with health guidance or finding the right verified doctor on MediConnect. Could you tell me a bit more?';

  const suggestedDoctorIds = Array.isArray(parsed.suggestedDoctorIds)
    ? Array.from(
        new Set(
          parsed.suggestedDoctorIds
            .map((id) => String(id).trim())
            .filter((id) => validDoctorIds.has(id))
        )
      ).slice(0, 3)
    : [];

  const rawDept = typeof parsed.department === 'string' ? parsed.department.trim() : '';
  const matchedDept = rawDept
    ? allowedDepartments.find((d) => d.toLowerCase() === rawDept.toLowerCase()) || null
    : null;

  const urgency: ParsedChat['urgency'] =
    parsed.urgency === 'Emergency' ||
    parsed.urgency === 'Soon' ||
    parsed.urgency === 'Routine'
      ? parsed.urgency
      : 'None';

  return {
    reply,
    suggestedDoctorIds,
    department: matchedDept,
    urgency,
  };
}

async function getLiveDoctorSlotMap(doctorIds: string[]): Promise<Map<string, SlotSummary>> {
  const { date: today } = getDhakaNow();
  const openSlots = await Slot.find({
    doctorId: { $in: doctorIds },
    isBooked: false,
    date: { $gte: today },
  })
    .sort({ date: 1, startTime: 1 })
    .select('doctorId date startTime endTime mode')
    .lean();

  const map = new Map<string, SlotSummary>();
  for (const slot of openSlots) {
    // Exclude slots whose startTime has already passed today in Asia/Dhaka time
    if (isSlotInPast(slot.date, slot.startTime)) continue;

    const key = String(slot.doctorId);
    const existing = map.get(key) || {
      openSlotsCount: 0,
      availableModes: [],
      nextSlot: null,
    };
    existing.openSlotsCount += 1;
    if (!existing.availableModes.includes(slot.mode)) {
      existing.availableModes.push(slot.mode);
    }
    if (!existing.nextSlot) {
      existing.nextSlot = {
        date: slot.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        mode: slot.mode,
      };
    }
    map.set(key, existing);
  }
  return map;
}

/**
 * POST /api/v1/ai/chat
 * Conversational RAG AI Chatbot grounded in live MediConnect MongoDB data
 * (departments, verified doctors, fees, ratings, clinics, and open slot availability).
 */
aiRouter.post('/chat', async (req: Request, res: Response) => {
  const parsed = triageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  if (!env.groqApiKey) {
    res.status(503).json({
      success: false,
      message: 'AI Assistant is not configured on the server',
    });
    return;
  }

  const [departments, doctors] = await Promise.all([
    Department.find({ isActive: true }).select('name description').lean(),
    User.find({ role: 'operator', verificationStatus: 'approved' })
      .select('-passwordHash -savedSpecialists')
      .sort({ averageRating: -1, totalReviews: -1 })
      .lean(),
  ]);

  const allowedDepartments =
    departments.length > 0
      ? departments.map((d) => d.name)
      : ['Cardiology', 'Neurology', 'Pediatrics', 'Dermatology', 'Orthopedics', 'General Medicine'];

  const doctorIds = doctors.map((d) => String(d._id));
  const validDoctorIds = new Set(doctorIds);
  const slotMap = await getLiveDoctorSlotMap(doctorIds);

  const doctorDirectory = doctors.map((doc) => {
    const id = String(doc._id);
    const slotInfo = slotMap.get(id);
    const modes = slotInfo?.availableModes.length ? slotInfo.availableModes.join(' / ') : 'On request';
    const next = slotInfo?.nextSlot
      ? `${slotInfo.nextSlot.date} ${slotInfo.nextSlot.startTime} (${slotInfo.nextSlot.mode})`
      : 'No open slots right now';
    return `- id="${id}" | ${doc.name} | Dept: ${doc.department || 'General'} | Qualifications: ${doc.qualifications || 'Specialist'} | Exp: ${doc.experienceYears ?? 0} yrs | Clinic: ${doc.clinicAffiliation || 'MediConnect'} | City: ${doc.location || 'Dhaka'} | Fee: $${doc.consultationFee ?? 0} | Rating: ${doc.averageRating ?? 0}/5 (${doc.totalReviews ?? 0} reviews) | Open Slots: ${slotInfo?.openSlotsCount ?? 0} (${modes}) | Next: ${next}`;
  });

  const deptSummary = departments.length
    ? departments.map((d) => `- ${d.name}${d.description ? `: ${d.description}` : ''}`).join('\n')
    : allowedDepartments.map((name) => `- ${name}`).join('\n');

  const dhakaNow = getDhakaNow();
  const systemPrompt = `You are MediConnect AI, a warm, intelligent, conversational healthcare assistant built into the MediConnect telehealth platform (NOT a licensed doctor).

CURRENT DATE & TIME: ${dhakaNow.readable}
(CRITICAL: ONLY quote future slots from the live list below — never suggest any date/time that has already passed.)

ABOUT MEDICONNECT:
- Next-gen telehealth & specialist booking platform connecting patients with verified doctors & clinics in Bangladesh.
- Supports both Online Video and In-Person clinic consultations, real-time slot booking, instant Stripe Checkout payment, and downloadable PDF invoices.
- Emergency helpline in Bangladesh: 999.

LIVE DEPARTMENTS IN DATABASE:
${deptSummary}

LIVE VERIFIED DOCTORS IN DATABASE (STRICT GROUNDING — ONLY recommend doctors from this exact list using their exact id):
${doctorDirectory.length > 0 ? doctorDirectory.join('\n') : 'No verified doctors currently listed.'}

CONVERSATION RULES:
1. Talk naturally, warmly, and clearly — like a smart personal assistant in a real chat. Remember context from earlier messages.
2. ALWAYS reply in the exact same language/style the user uses:
   - Bengali script (বাংলা) -> respond in natural Bengali.
   - Banglish (Romanized Bengali, e.g., "amar matha betha", "kemon acho") -> respond in friendly Banglish.
   - English -> respond in clear English.
3. For casual greetings, small talk, "thanks", or general platform questions (like "how do I book?" or "how does payment work?"), respond naturally and set "suggestedDoctorIds": [] and "urgency": "None". Do NOT push doctor cards when not relevant.
4. When the user describes symptoms, asks for a specialist, compares doctors/fees/cities/availability, or asks who to see:
   - Give concise, empathetic, practical guidance (no definitive diagnosis!).
   - Recommend 1 to 3 best-matching doctors ONLY from the live list above via their exact "id" in "suggestedDoctorIds".
   - Do NOT dump a huge markdown list of full doctor profiles inside "reply" because the UI will automatically render rich interactive photo cards for every id in "suggestedDoctorIds". Just briefly mention why they fit!
   - When helpful, ask 1 short follow-up question (e.g., how long symptoms lasted, preferred Online vs In-Person, or budget/city).
5. SAFETY: If the user mentions red-flag emergency symptoms (severe chest pain, difficulty breathing, stroke signs, unconsciousness, severe bleeding), set "urgency": "Emergency" and clearly advise calling 999 / visiting the nearest ER immediately.

RESPONSE FORMAT:
Respond ONLY with a valid JSON object (no markdown code fences, no text outside the JSON):
{
  "reply": "Your natural conversational reply here",
  "suggestedDoctorIds": ["exact_id_from_list_or_empty"],
  "department": "One exact department name or null",
  "urgency": "None" | "Routine" | "Soon" | "Emergency"
}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...(parsed.data.history || []).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 700),
    })),
    { role: 'user', content: parsed.data.message },
  ];

  const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.groqApiKey}`,
    },
    body: JSON.stringify({
      model: env.groqModel,
      messages,
      temperature: 0.45,
      max_tokens: 700,
    }),
  });

  if (!groqRes.ok) {
    const errText = await groqRes.text().catch(() => '');
    res.status(502).json({
      success: false,
      message: 'AI service temporarily unavailable',
      detail: env.nodeEnv === 'development' ? errText.slice(0, 200) : undefined,
    });
    return;
  }

  const groqData = (await groqRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = groqData.choices?.[0]?.message?.content || '';

  let chat: ParsedChat;
  try {
    chat = parseChatJsonResponse(rawContent, validDoctorIds, allowedDepartments);
  } catch {
    chat = {
      reply:
        rawContent.trim() ||
        'I am here to help! Tell me your symptoms or which specialist you are looking for.',
      suggestedDoctorIds: [],
      department: null,
      urgency: 'None',
    };
  }

  const doctorById = new Map(doctors.map((d) => [String(d._id), d]));
  const matchedDoctors = chat.suggestedDoctorIds
    .map((id) => {
      const doc = doctorById.get(id);
      if (!doc) return null;
      const slotInfo = slotMap.get(id);
      return {
        ...doc,
        openSlotsCount: slotInfo?.openSlotsCount ?? 0,
        availableModes: slotInfo?.availableModes ?? [],
        nextSlot: slotInfo?.nextSlot ?? null,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);

  let sessionId: string | null = null;
  let sessionTitle: string | null = null;
  const userId = getOptionalUserId(req);

  if (userId && mongoose.isValidObjectId(userId)) {
    const now = Date.now();
    const userMsgEntry = {
      id: `u-${now}`,
      role: 'user' as const,
      text: parsed.data.message,
      attachments: parsed.data.attachments || [],
      department: null,
      urgency: 'None' as const,
      doctorIds: [],
      stopped: false,
      createdAt: new Date(now),
    };
    const assistantMsgEntry = {
      id: `a-${now + 1}`,
      role: 'assistant' as const,
      text: chat.reply,
      attachments: [],
      department: chat.department,
      urgency: chat.urgency,
      doctorIds: matchedDoctors.map((d) => new mongoose.Types.ObjectId(String(d._id))),
      stopped: false,
      createdAt: new Date(now + 1),
    };

    const existingSession =
      parsed.data.sessionId && mongoose.isValidObjectId(parsed.data.sessionId)
        ? await ChatSession.findOne({ _id: parsed.data.sessionId, userId })
        : null;

    if (existingSession) {
      existingSession.messages.push(userMsgEntry, assistantMsgEntry);
      await existingSession.save();
      sessionId = String(existingSession._id);
      sessionTitle = existingSession.title;
    } else {
      const created = await ChatSession.create({
        userId,
        title: buildSessionTitle(parsed.data.message),
        messages: [userMsgEntry, assistantMsgEntry],
      });
      sessionId = String(created._id);
      sessionTitle = created.title;
    }
  }

  res.json({
    success: true,
    sessionId,
    sessionTitle,
    reply: chat.reply,
    department: chat.department,
    urgency: chat.urgency,
    doctors: matchedDoctors,
    model: env.groqModel,
  });
});

/**
 * GET /api/v1/ai/sessions
 * Returns chat history list for the authenticated user.
 */
aiRouter.get('/sessions', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const sessions = await ChatSession.find({ userId })
    .sort({ updatedAt: -1 })
    .select('title updatedAt createdAt messages')
    .limit(50)
    .lean();

  res.json({
    success: true,
    sessions: sessions.map((s) => ({
      _id: String(s._id),
      title: s.title,
      messageCount: s.messages?.length ?? 0,
      updatedAt: s.updatedAt,
      createdAt: s.createdAt,
    })),
  });
});

/**
 * GET /api/v1/ai/sessions/:id
 * Returns one chat session belonging to the authenticated user, with hydrated doctor cards.
 */
aiRouter.get('/sessions/:id', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id || !mongoose.isValidObjectId(id)) {
    res.status(400).json({ success: false, message: 'Invalid session ID' });
    return;
  }

  const session = await ChatSession.findOne({ _id: id, userId: req.user!.userId }).lean();
  if (!session) {
    res.status(404).json({ success: false, message: 'Chat session not found' });
    return;
  }

  const allDoctorIds = Array.from(
    new Set(
      (session.messages || []).flatMap((m) =>
        (m.doctorIds || []).map((docId) => String(docId))
      )
    )
  );

  let doctorMap = new Map<string, Record<string, unknown>>();
  if (allDoctorIds.length > 0) {
    const [docs, slotMap] = await Promise.all([
      User.find({ _id: { $in: allDoctorIds } })
        .select('-passwordHash -savedSpecialists')
        .lean(),
      getLiveDoctorSlotMap(allDoctorIds),
    ]);
    doctorMap = new Map(
      docs.map((doc) => {
        const docId = String(doc._id);
        const slotInfo = slotMap.get(docId);
        return [
          docId,
          {
            ...doc,
            openSlotsCount: slotInfo?.openSlotsCount ?? 0,
            availableModes: slotInfo?.availableModes ?? [],
            nextSlot: slotInfo?.nextSlot ?? null,
          },
        ];
      })
    );
  }

  res.json({
    success: true,
    session: {
      _id: String(session._id),
      title: session.title,
      updatedAt: session.updatedAt,
      messages: (session.messages || []).map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        attachments: m.attachments || [],
        stopped: Boolean(m.stopped),
        department: m.department || null,
        urgency: m.urgency || 'None',
        doctors: (m.doctorIds || [])
          .map((docId) => doctorMap.get(String(docId)))
          .filter(Boolean),
      })),
    },
  });
});

/**
 * DELETE /api/v1/ai/sessions/:id
 * Deletes a chat session owned by the authenticated user.
 */
aiRouter.delete('/sessions/:id', authenticate, async (req: AuthenticatedRequest, res: Response) => {
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id || !mongoose.isValidObjectId(id)) {
    res.status(400).json({ success: false, message: 'Invalid session ID' });
    return;
  }

  const deleted = await ChatSession.findOneAndDelete({
    _id: id,
    userId: req.user!.userId,
  });

  if (!deleted) {
    res.status(404).json({ success: false, message: 'Chat session not found' });
    return;
  }

  res.json({ success: true, message: 'Chat deleted' });
});

/**
 * POST /api/v1/ai/triage
 * Legacy structured triage endpoint (kept for backward compatibility).
 */
aiRouter.post('/triage', async (req: Request, res: Response) => {
  const parsed = triageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
    });
    return;
  }

  if (!env.groqApiKey) {
    res.status(503).json({
      success: false,
      message: 'AI Assistant is not configured on the server',
    });
    return;
  }

  const departments = await Department.find({ isActive: true }).select('name').lean();
  const allowedDepartments =
    departments.length > 0
      ? departments.map((d) => d.name)
      : [
          'Cardiology',
          'Neurology',
          'Pediatrics',
          'Dermatology',
          'Orthopedics',
          'General Medicine',
        ];

  const systemPrompt = `You are MediConnect AI, a cautious medical triage assistant (NOT a doctor).
Analyze the patient's symptoms and respond ONLY with a valid JSON object (no markdown, no extra text) using this exact shape:
{
  "department": "One exact department from: ${allowedDepartments.join(', ')}",
  "urgency": "Routine" | "Soon" | "Emergency",
  "guidance": "2-3 concise empathetic sentences explaining what may be relevant and why that department fits. Do NOT diagnose definitively. If red-flag symptoms (severe chest pain, breathing trouble, stroke signs, uncontrolled bleeding), set urgency to Emergency and advise calling 999 immediately.",
  "nextSteps": ["Short actionable step 1", "Short actionable step 2", "Short actionable step 3"]
}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...(parsed.data.history || []).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 500),
    })),
    { role: 'user', content: parsed.data.message },
  ];

  const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.groqApiKey}`,
    },
    body: JSON.stringify({
      model: env.groqModel,
      messages,
      temperature: 0.25,
      max_tokens: 450,
    }),
  });

  if (!groqRes.ok) {
    const errText = await groqRes.text().catch(() => '');
    res.status(502).json({
      success: false,
      message: 'AI service temporarily unavailable',
      detail: env.nodeEnv === 'development' ? errText.slice(0, 200) : undefined,
    });
    return;
  }

  const groqData = (await groqRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = groqData.choices?.[0]?.message?.content || '';

  let triage: ParsedTriage;
  try {
    triage = parseTriageJsonResponse(rawContent, allowedDepartments);
  } catch {
    triage = {
      department: 'General Medicine',
      urgency: 'Routine',
      guidance:
        rawContent.trim() ||
        'Based on your symptoms, consulting a verified General Medicine specialist is recommended.',
      nextSteps: [
        'Note when your symptoms started and any triggers',
        'Keep a list of current medications ready for your doctor',
        'Seek emergency care (999) if symptoms worsen suddenly',
      ],
    };
  }

  const doctors = await User.find({
    role: 'operator',
    verificationStatus: 'approved',
    department: { $regex: new RegExp(`^${triage.department}$`, 'i') },
  })
    .select('-passwordHash -savedSpecialists')
    .sort({ averageRating: -1, totalReviews: -1 })
    .limit(3)
    .lean();

  res.json({
    success: true,
    ...triage,
    doctors,
    model: env.groqModel,
  });
});
