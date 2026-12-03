import { Request, Response } from 'express';
import VolunteerForm from '../models/VolunteerForm';
import User from '../models/User';
import { getOrFetchEntry, sendCachedEntry, invalidateCache } from '../utils/cache';

function normalizeBatches(input: any): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(input.map((b: any) => String(b || '').trim()).filter(Boolean))
  );
}

function resolveBatch(batch?: string, regNo?: string): string {
  const clean = batch ? String(batch).trim() : '';
  if (clean) return clean;
  const regMatch = regNo ? String(regNo).trim().match(/^(\d{2})/) : null;
  return regMatch ? `20${regMatch[1]}` : '';
}

export const getVolunteerForms = async (req: Request, res: Response) => {
  try {
    const userRole = (req as any).user?.role;
    const userId = (req as any).user?.userId;
    const isAdmin = userRole === 'SUPER_ADMIN' || userRole === 'PROGRAM_OFFICER';

    if (isAdmin) {
      const entry = await getOrFetchEntry('volunteerForms:admin', 60_000, async () => {
        return VolunteerForm.find().sort({ createdAt: -1 }).lean();
      });
      return sendCachedEntry(req, res, entry, 'no-cache');
    }

    const entry = await getOrFetchEntry('volunteerForms:public', 60_000, async () => {
      return VolunteerForm.find({ isActive: true }).sort({ createdAt: -1 }).lean();
    });

    let userBatch = '';
    if (userId) {
      const u = await User.findById(userId).select('batch registrationNumber').lean();
      userBatch = resolveBatch(u?.batch, u?.registrationNumber);
    }

    const filtered = (entry.value as any[]).filter((f: any) => {
      const targets = Array.isArray(f.targetBatches) ? f.targetBatches.filter(Boolean) : [];
      if (targets.length === 0) return true; // Visible to all batches
      return Boolean(userBatch && targets.includes(userBatch));
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(filtered);
  } catch (error) {
    console.error('Error fetching volunteer forms:', error);
    res.status(500).json({ message: 'Error fetching volunteer forms' });
  }
};

export const createVolunteerForm = async (req: Request, res: Response) => {
  try {
    const {
      title,
      titleBold,
      titleItalic,
      titleUnderline,
      titleColor,
      description,
      descriptionBold,
      descriptionItalic,
      descriptionUnderline,
      descriptionColor,
      googleFormUrl,
      deadline,
      isActive,
      targetBatches
    } = req.body;

    if (!title || !googleFormUrl) {
      return res.status(400).json({ message: 'Title and Google Form URL are required' });
    }

    const form = new VolunteerForm({
      title,
      titleBold: Boolean(titleBold),
      titleItalic: Boolean(titleItalic),
      titleUnderline: Boolean(titleUnderline),
      titleColor: titleColor || '#111827',
      description: description || '',
      descriptionBold: Boolean(descriptionBold),
      descriptionItalic: Boolean(descriptionItalic),
      descriptionUnderline: Boolean(descriptionUnderline),
      descriptionColor: descriptionColor || '#4b5563',
      googleFormUrl,
      deadline: deadline ? new Date(deadline) : undefined,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      targetBatches: normalizeBatches(targetBatches)
    });

    await form.save();
    invalidateCache('volunteerForms:');
    res.status(201).json(form);
  } catch (error) {
    console.error('Error creating volunteer form:', error);
    res.status(500).json({ message: 'Error creating volunteer form' });
  }
};

export const updateVolunteerForm = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updateData = { ...req.body };
    if (updateData.deadline) {
      updateData.deadline = new Date(updateData.deadline);
    }
    if (updateData.targetBatches !== undefined) {
      updateData.targetBatches = normalizeBatches(updateData.targetBatches);
    }

    const updated = await VolunteerForm.findByIdAndUpdate(id, updateData, { new: true });
    if (!updated) {
      return res.status(404).json({ message: 'Volunteer form not found' });
    }
    invalidateCache('volunteerForms:');
    res.status(200).json(updated);
  } catch (error) {
    console.error('Error updating volunteer form:', error);
    res.status(500).json({ message: 'Error updating volunteer form' });
  }
};

export const deleteVolunteerForm = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = await VolunteerForm.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ message: 'Volunteer form not found' });
    }
    invalidateCache('volunteerForms:');
    res.status(200).json({ message: 'Volunteer form deleted successfully' });
  } catch (error) {
    console.error('Error deleting volunteer form:', error);
    res.status(500).json({ message: 'Error deleting volunteer form' });
  }
};
