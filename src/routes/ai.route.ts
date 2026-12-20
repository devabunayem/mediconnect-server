import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Department } from '../models/department.model.js';
import { User } from '../models/user.model.js';

export const aiRouter = Router();

const triageSchema = z.object({
  message: z.string().trim().min(2, 'Please describe your symptoms or question'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .max(8)
    .optional(),
});

interface ParsedTriage {
  department: string;
  urgency: 'Routine' | 'Soon' | 'Emergency';
  guidance: string;
  nextSteps: string[];
}

function parseJsonResponse(raw: string, allowedDepartments: string[]): ParsedTriage {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const slice =
    jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(slice) as Partial<ParsedTriage>;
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

/**
 * POST /api/v1/ai/triage
 * Powered by Groq LLM (OpenAI-compatible endpoint) + real MongoDB specialist matching.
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
    triage = parseJsonResponse(rawContent, allowedDepartments);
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
